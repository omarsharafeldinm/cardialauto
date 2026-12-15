import { DateTime } from 'luxon';
import type { OtoClient, OtoOrder } from '../oto/client.js';
import type { OrderStore } from './store.js';
import { parseOtoDate } from '../lib/time.js';
import { chunk } from '../lib/util.js';
import { parseHistoryDescription, type LocationResolver } from './locationResolver.js';

export interface ReconcileOptions {
  /** Time zone OTO uses for its timestamps (UTC for the live API). */
  historyTimezone: string;
  lookbackDays: number;
  historyBatchSize: number;
  resolver: LocationResolver;
  /** Statuses whose orders are re-checked every pass even if old (open at-branch orders). */
  openStatuses: string[];
  /** Backfill: scan every day in the look-back window and refetch all histories. */
  full?: boolean;
  now?: DateTime;
}

export interface ReconcileResult {
  ordersFetched: number;
  ordersChanged: number;
  historyRequested: number;
  eventsInserted: number;
  durationMs: number;
}

/**
 * Pull recently modified orders from OTO, store their current state and fetch the status history
 * of every order that changed, so the event log is complete even if webhooks were missed.
 *
 * Behaviour of the live API this relies on (checked against a real account):
 *  - GET /orders?modifiedDate=yyyy-MM-dd returns the orders modified on that day (OTO time zone).
 *  - minDate/maxDate filter by creation date and maxDate is exclusive.
 *  - An empty page still contains one placeholder order without an orderId.
 *  - /orderHistory descriptions name the branch an order was assigned to or rejected by.
 */
export async function reconcile(client: OtoClient, store: OrderStore, opts: ReconcileOptions): Promise<ReconcileResult> {
  const started = Date.now();
  const now = (opts.now ?? DateTime.now()).setZone(opts.historyTimezone);

  const days: string[] = [];
  const back = opts.full ? Math.max(0, opts.lookbackDays) : now.hour < 2 ? 1 : 0;
  for (let i = back; i >= 0; i--) days.push(now.minus({ days: i }).toFormat('yyyy-MM-dd'));

  const fetched = new Map<string, OtoOrder>();
  for (const day of days) for (const o of await client.allOrders({ modifiedDate: day })) fetched.set(String(o.orderId), o);
  for (const status of opts.openStatuses) for (const o of await client.allOrders({ status })) fetched.set(String(o.orderId), o);

  const changedIds: string[] = [];
  for (const [orderId, o] of fetched) {
    const code = String(o.pickupLocationCode ?? '').trim();
    const modified = parseOtoDate(o.modifiedDate, opts.historyTimezone);
    const { changed } = store.upsertOrder({
      orderId,
      otoId: o.id !== undefined ? String(o.id) : '',
      status: String(o.status ?? ''),
      code,
      name: String(o.pickupLocation ?? ''),
      orderDate: o.orderDate ? String(o.orderDate) : null,
      modifiedDate: o.modifiedDate ? String(o.modifiedDate) : null,
    });
    if (changed || opts.full) {
      changedIds.push(orderId);
      if (code) store.recordLocation(orderId, code, modified?.toMillis() ?? Date.now());
    }
  }

  let eventsInserted = 0;
  for (const ids of chunk(changedIds, Math.max(1, Math.min(100, opts.historyBatchSize)))) {
    const items = await client.orderHistory(ids);
    for (const item of items) {
      const orderId = String(item.orderId ?? '').trim();
      if (!orderId) continue;
      for (const h of item.history ?? []) {
        const at = parseOtoDate(h.date, opts.historyTimezone);
        if (!at || !h.status) continue;
        const parsed = parseHistoryDescription(h.description);
        const code = parsed ? opts.resolver.resolve(parsed.name) : null;
        if (parsed?.kind === 'assigned' && code) store.recordLocation(orderId, code, at.toMillis());
        if (
          store.insertEvent({
            orderId,
            status: h.status,
            branchCode: code,
            eventAt: at.toMillis(),
            source: 'history',
            description: h.description ?? '',
          })
        )
          eventsInserted++;
      }
    }
    // Make sure the current status is represented even if history was unavailable.
    for (const id of ids) {
      const o = fetched.get(id);
      if (!o?.status) continue;
      const last = store.lastEvent(id);
      if (last?.status === o.status) continue;
      const at = parseOtoDate(o.modifiedDate, opts.historyTimezone)?.toMillis() ?? Date.now();
      if (store.insertEvent({ orderId: id, status: String(o.status), branchCode: null, eventAt: Math.max(at, last?.event_at ?? 0), source: 'poll' }))
        eventsInserted++;
    }
  }

  return {
    ordersFetched: fetched.size,
    ordersChanged: changedIds.length,
    historyRequested: changedIds.length,
    eventsInserted,
    durationMs: Date.now() - started,
  };
}
