import { DateTime } from 'luxon';
import type { OtoClient, OtoHistoryItem, OtoOrder } from '../oto/client.js';
import type { ShipmentRecord } from '../../shared/carrier.js';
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
  now?: DateTime;
  onProgress?: (msg: string) => void;
}

export interface ExtractResult {
  orders: number;
  shipments: number;
  events: number;
  historyRequests: number;
  durationMs: number;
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
 * Daily extraction: every order modified in the last `days` days plus every order still
 * waiting for a driver, with the full status history of each.
 */
export async function extractCarrierData(client: OtoClient, shipments: ShipmentRepo, companies: CompanyRepo, opts: ExtractOptions): Promise<ExtractResult> {
  const started = Date.now();
  const now = (opts.now ?? DateTime.now()).setZone(opts.historyTimezone);
  const fetched = new Map<string, OtoOrder>();
  for (let i = Math.max(1, opts.days) - 1; i >= 0; i--) {
    const day = now.minus({ days: i }).toFormat('yyyy-MM-dd');
    opts.onProgress?.(`Orders modified on ${day}`);
    for (const o of await client.allOrders({ modifiedDate: day })) fetched.set(String(o.orderId), o);
  }
  for (const status of opts.rules.awaiting) {
    opts.onProgress?.(`Orders in ${status}`);
    for (const o of await client.allOrders({ status })) fetched.set(String(o.orderId), o);
  }

  const ids = [...fetched.keys()];
  let events = 0;
  let historyRequests = 0;
  let stored = 0;
  const seenCarriers = new Set<string>();
  for (const batch of chunk(ids, Math.max(1, Math.min(100, opts.batchSize)))) {
    historyRequests++;
    opts.onProgress?.(`History ${historyRequests}/${Math.ceil(ids.length / Math.max(1, Math.min(100, opts.batchSize)))}`);
    const items = await client.orderHistory(batch);
    const byId = new Map(items.map((i) => [String(i.orderId), i]));
    for (const id of batch) {
      const o = fetched.get(id)!;
      const item = byId.get(id);
      const rec = buildShipment(o, item, opts.historyTimezone, opts.rules);
      shipments.upsert(rec, !!item);
      stored++;
      if (item) events += shipments.insertEvents(historyEvents(item, opts.historyTimezone));
      if (rec.carrier && !seenCarriers.has(rec.carrier)) {
        seenCarriers.add(rec.carrier);
        companies.forCarrier(rec.carrier);
      }
    }
  }
  return { orders: fetched.size, shipments: stored, events, historyRequests, durationMs: Date.now() - started };
}
