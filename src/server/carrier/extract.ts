import { DateTime } from 'luxon';
import type { OtoClient, OtoHistoryItem, OtoOrder } from '../oto/client.js';
import { carrierAlias, failReasonOf, type ExtractCompanyCount, type ShipmentRecord } from '../../shared/carrier.js';
import { parseOtoDate } from '../lib/time.js';
import { chunk } from '../lib/util.js';
import type { CompanyRepo, ShipmentEvent, ShipmentRepo } from './repo.js';

export interface StatusRules {
  awaiting: string[];
  collected: string[];
  canceled: string[];
}

export interface ExtractOptions {
  historyTimezone: string;
  /** Days of modified orders to pull (1 = today only, 2 = today and yesterday…). */
  days: number;
  batchSize: number;
  rules: StatusRules;
  /** Statuses of orders that are still open (not delivered / cancelled / returned); all are fetched. */
  openStatuses?: string[];
  /** History requests sent at the same time. */
  concurrency?: number;
  /** Re-fetch the history of every order, even unchanged ones. */
  full?: boolean;
  now?: DateTime;
  onProgress?: (msg: string) => void;
}

export interface ExtractResult {
  orders: number;
  shipments: number;
  events: number;
  historyRequests: number;
  durationMs: number;
  /** Orders whose OTO modified date had not changed: their stored history was kept. */
  skipped?: number;
  openOrders?: number;
  perCompany?: ExtractCompanyCount[];
}

export interface Extras {
  deliveryAttempts: number;
  failReason: string;
  failText: string;
  rtoAt: number | null;
  returnedAt: number | null;
  reverseAt: number | null;
  notAvailable: number;
  holds: number;
  whAssignedAt: number | null;
  splits: number;
  whHolds: number;
  notAvailableWh: number;
  transferAt: number | null;
  revPickedAt: number | null;
  revAttempts: number;
  revReturnedAt: number | null;
  revConfirmedAt: number | null;
  revCanceled: boolean;
  clickCollect: boolean;
  readyCollectAt: number | null;
}

const RTO = new Set(['returnProcessing', 'returned']);
const REVERSE = /^(newReturn|returnShipmentProcessing|reverse)/;

/** Delivery-side facts from a status history (sorted by time). Pure; also used to backfill stored rows. */
export function deriveExtras(history: { at: number; status: string; description?: string }[]): Extras {
  const fails = history.filter((h) => h.status === 'undeliveredAttempt');
  const first = (st: string) => history.find((h) => h.status === st)?.at ?? null;
  const last = fails.at(-1);
  return {
    deliveryAttempts: fails.length,
    failReason: last ? failReasonOf(last.description ?? '') : '',
    failText: (last?.description ?? '').slice(0, 300),
    rtoAt: history.find((h) => RTO.has(h.status))?.at ?? null,
    returnedAt: history.find((h) => h.status === 'returned')?.at ?? null,
    reverseAt: history.find((h) => REVERSE.test(h.status))?.at ?? null,
    notAvailable: history.filter((h) => h.status === 'notAvailableBR').length,
    holds: history.filter((h) => h.status === 'shipmentOnHold').length,
    whAssignedAt: first('assignedToWarehouse'),
    splits: history.filter((h) => /\bsplit\b/i.test(h.description ?? '') && h.status !== 'assignedToWarehouse').length,
    whHolds: history.filter((h) => h.status === 'shipmentOnHoldWarehouse').length,
    notAvailableWh: history.filter((h) => h.status === 'notAvailableWH').length,
    transferAt: first('interDepotTransfer'),
    revPickedAt: first('reversePickedUp'),
    revAttempts: history.filter((h) => h.status === 'reversePickupAttempted').length,
    revReturnedAt: first('reverseReturned'),
    revConfirmedAt: history.find((h) => h.status === 'reverseConfirmReturn' || h.status === 'confirmedReturn')?.at ?? null,
    revCanceled: history.some((h) => h.status === 'canceledReturn' || h.status === 'reverseShipmentCanceled'),
    clickCollect: history.some((h) => h.status === 'pickupFromStore' || h.status === 'readyForCollection'),
    readyCollectAt: first('readyForCollection'),
  };
}

const CREATION = new Set(['searchingDriver', 'shipmentCreated']);

type HistoryEntry = OtoHistoryItem['history'][number] & { currentLocation?: { currentCity?: string } };

/**
 * One shipment record from an OTO order plus (when available) its status history. Pure, so the
 * timing rules can be unit tested:
 *  - shipment created  = first searchingDriver/shipmentCreated event of the final delivery company
 *                         (a shipment re-created with another carrier restarts the clock);
 *  - collected (picked) = first collected-status event after the shipment was created; it is
 *                         "inferred" when no pickedUp event exists and a later transit status is used;
 *  - store assigned     = last branchAssigned before the shipment, to measure store preparation.
 */
export function buildShipment(o: OtoOrder, item: OtoHistoryItem | undefined, tz: string, rules: StatusRules): ShipmentRecord {
  const ms = (v: unknown) => parseOtoDate(v, tz)?.toMillis() ?? null;
  const collected = new Set(rules.collected);
  const canceled = new Set(rules.canceled);
  const status = String(o.status ?? item?.status ?? '');
  const history = [...((item?.history ?? []) as HistoryEntry[])]
    .map((h) => ({ ...h, at: ms(h.date) }))
    .filter((h): h is HistoryEntry & { at: number } => h.at !== null && !!h.status)
    .sort((a, b) => a.at - b.at);

  const lastDc = [...history].reverse().find((h) => h.deliveryCompany)?.deliveryCompany ?? '';
  const created = history.filter((h) => CREATION.has(h.status) && (!lastDc || !h.deliveryCompany || h.deliveryCompany === lastDc));
  // Restart after a cancellation: the last creation that follows the last cancel.
  const lastCancel = [...history].reverse().find((h) => canceled.has(h.status));
  const afterCancel = lastCancel ? created.filter((h) => h.at >= lastCancel.at) : created;
  let shipmentAt: number | null = (afterCancel[0] ?? created[0])?.at ?? null;
  if (shipmentAt === null && history.length === 0) shipmentAt = ms(o.shipmentCreationDate);
  if (shipmentAt === null && (o.shipmentNumber || o.shipmentCreationDate) && !history.some((h) => CREATION.has(h.status))) shipmentAt = ms(o.shipmentCreationDate);

  let pickedAt: number | null = null;
  let pickedInferred = false;
  if (shipmentAt !== null) {
    const after = history.filter((h) => h.at >= shipmentAt!);
    const real = after.find((h) => h.status === 'pickedUp');
    const any = after.find((h) => collected.has(h.status));
    if (real && (!any || real.at <= any.at + 60_000)) pickedAt = real.at;
    else if (any) {
      pickedAt = any.at;
      pickedInferred = any.status !== 'pickedUp';
    } else if (collected.has(status)) {
      // The order is already past pickup but the history does not show when.
      pickedAt = ms(o.modifiedDate) ?? ms(o.deliveryDate);
      pickedInferred = true;
    }
  }
  const assigned = history.filter((h) => h.status === 'branchAssigned' && (shipmentAt === null || h.at <= shipmentAt));
  const firstOf = (s: string) => history.find((h) => h.status === s && (shipmentAt === null || h.at >= shipmentAt))?.at ?? null;
  const isCanceled = canceled.has(status);
  const city = String(o.destinationCity ?? item?.destinationCity ?? '');

  return {
    orderId: String(o.orderId),
    otoId: o.id !== undefined && o.id !== null ? String(o.id) : String(item?.otoId ?? ''),
    carrier: String(o.deliveryName ?? '').trim(),
    dcCode: String(lastDc),
    serviceType: String(o.deliveryCompanyServiceType ?? ''),
    shipmentNumber: String(o.shipmentNumber ?? item?.shipmentId ?? ''),
    trackingUrl: String(o.trackingURL ?? item?.trackingURL ?? ''),
    status,
    statusAt: history.at(-1)?.at ?? ms(o.modifiedDate),
    branchCode: String(o.pickupLocationCode ?? '').trim(),
    branchName: String(o.pickupLocation ?? item?.branchName ?? '').trim(),
    orderAt: ms(o.orderDate) ?? history[0]?.at ?? null,
    assignedAt: assigned.at(-1)?.at ?? null,
    shipmentAt,
    pickedAt,
    pickedInferred,
    outForDeliveryAt: firstOf('outForDelivery'),
    deliveredAt: firstOf('delivered') ?? (status === 'delivered' ? ms(o.deliveryDate) : null),
    canceledAt: isCanceled ? (lastCancel?.at ?? ms(o.modifiedDate) ?? Date.now()) : null,
    pickupAttempts: history.filter((h) => /^pickupAtte/.test(h.status)).length,
    amount: Number(o.grandTotal ?? o.amount ?? item?.amount ?? 0) || 0,
    paymentMethod: String(o.paymentMethod ?? item?.payment_method ?? ''),
    city,
    packages: Number(o.packageCount ?? item?.packageCount ?? 1) || 1,
    modifiedAt: ms(o.modifiedDate),
    ...deriveExtras(history),
  };
}

export function historyEvents(item: OtoHistoryItem, tz: string): ShipmentEvent[] {
  const orderId = String(item.orderId ?? '').trim();
  if (!orderId) return [];
  return ((item.history ?? []) as HistoryEntry[])
    .map((h) => ({
      orderId,
      at: parseOtoDate(h.date, tz)?.toMillis() ?? NaN,
      status: String(h.status ?? ''),
      description: String(h.description ?? ''),
      dc: String(h.deliveryCompany ?? ''),
      city: String(h.currentLocation?.currentCity ?? ''),
    }))
    .filter((e) => Number.isFinite(e.at) && e.status);
}

/**
 * Extraction: every order modified in the last `days` days plus every order that is still open
 * (waiting for a driver, in transit, out for delivery…), with the status history of each.
 * Orders whose OTO modified date did not change since the last extraction keep their stored
 * history, so only new or changed orders cost a (slow) history request. History requests run
 * a few at a time.
 */
export async function extractCarrierData(client: OtoClient, shipments: ShipmentRepo, companies: CompanyRepo, opts: ExtractOptions): Promise<ExtractResult> {
  const started = Date.now();
  const now = (opts.now ?? DateTime.now()).setZone(opts.historyTimezone);
  const fetched = new Map<string, OtoOrder>();
  const open = new Set([...opts.rules.awaiting, ...(opts.openStatuses ?? [])]);
  // Order lists: every day and every open status, a few lists (and pages) at a time.
  const queries: { modifiedDate?: string; status?: string }[] = [
    ...Array.from({ length: Math.max(1, opts.days) }, (_, i) => ({ modifiedDate: now.minus({ days: i }).toFormat('yyyy-MM-dd') })),
    ...[...open].map((status) => ({ status })),
  ];
  const par = Math.max(1, Math.min(8, opts.concurrency ?? 4));
  let done = 0;
  let q = 0;
  const lister = async () => {
    while (q < queries.length) {
      const query = queries[q++];
      const list = await client.allOrders(query, 500, 2);
      for (const o of list) fetched.set(String(o.orderId), o);
      done++;
      opts.onProgress?.(`Order lists ${done}/${queries.length} (${fetched.size} orders)`);
    }
  };
  opts.onProgress?.(`Order lists 0/${queries.length}`);
  await Promise.all(Array.from({ length: Math.min(par, queries.length) }, lister));

  const ms = (v: unknown) => parseOtoDate(v, opts.historyTimezone)?.toMillis() ?? null;
  const known = shipments.syncInfo([...fetched.keys()]);
  const ids: string[] = [];
  let skipped = 0;
  for (const [id, o] of fetched) {
    const k = known.get(id);
    const mod = ms(o.modifiedDate);
    if (!opts.full && k && k.hasHistory && mod !== null && k.modifiedAt === mod && k.status === String(o.status ?? '')) skipped++;
    else ids.push(id);
  }

  // Order counts per delivery company (by OTO delivery name, grouped into companies).
  const awaiting = new Set(opts.rules.awaiting);
  const counts = new Map<string, ExtractCompanyCount>();
  const nameOf = new Map<string, string>();
  const refreshedIds = new Set(ids);
  for (const [id, o] of fetched) {
    const raw = String(o.deliveryName ?? '').trim();
    if (!raw) continue;
    if (!nameOf.has(raw)) nameOf.set(raw, companies.forCarrier(raw)?.name ?? raw);
    const company = nameOf.get(raw)!;
    const c = counts.get(company) ?? { company, orders: 0, open: 0, awaiting: 0, refreshed: 0 };
    c.orders++;
    if (open.has(String(o.status))) c.open++;
    if (awaiting.has(String(o.status))) c.awaiting++;
    if (refreshedIds.has(id)) c.refreshed++;
    counts.set(company, c);
  }

  const size = Math.max(1, Math.min(100, opts.batchSize));
  const batches = chunk(ids, size);
  let events = 0;
  let historyRequests = 0;
  let stored = 0;
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      historyRequests++;
      opts.onProgress?.(`History ${historyRequests}/${batches.length} (${skipped} unchanged orders skipped)`);
      const items = await client.orderHistory(batch);
      const byId = new Map(items.map((i) => [String(i.orderId), i]));
      for (const id of batch) {
        const o = fetched.get(id)!;
        const item = byId.get(id);
        const rec = buildShipment(o, item, opts.historyTimezone, opts.rules);
        shipments.upsert(rec, !!item);
        stored++;
        if (item) events += shipments.insertEvents(historyEvents(item, opts.historyTimezone));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, opts.concurrency ?? 4)) }, worker));
  const perCompany = [...counts.values()].sort((a, b) => b.orders - a.orders);
  return {
    orders: fetched.size,
    shipments: stored,
    events,
    historyRequests,
    durationMs: Date.now() - started,
    skipped,
    openOrders: [...fetched.values()].filter((o) => open.has(String(o.status))).length,
    perCompany,
  };
}

/** Alias of an OTO delivery name, re-exported for callers that only import the extractor. */
export { carrierAlias };
