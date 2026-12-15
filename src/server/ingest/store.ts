import type { DB } from '../db/database.js';
import { sha256 } from '../lib/crypto.js';

export interface StoredEvent {
  orderId: string;
  status: string;
  branchCode: string | null;
  eventAt: number;
  source: 'webhook' | 'history' | 'poll' | 'manual';
  description?: string;
  raw?: unknown;
}

export interface ResolvedEvent {
  orderId: string;
  status: string;
  branchCode: string | null;
  eventAt: number;
  source: string;
}

/** Persistence for orders, the status event log, and each order's branch-location timeline. */
export class OrderStore {
  constructor(private db: DB) {}

  insertEvent(e: StoredEvent): boolean {
    const second = Math.floor(e.eventAt / 1000);
    const key = sha256(`${e.orderId}|${e.status}|${second}|${e.source === 'webhook' ? e.branchCode ?? '' : ''}`);
    const info = this.db
      .prepare(
        'INSERT OR IGNORE INTO order_events (order_id, status, branch_code, event_at, source, description, dedupe_key, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(e.orderId, e.status, e.branchCode, e.eventAt, e.source, e.description ?? '', key, e.raw ? JSON.stringify(e.raw) : null);
    return info.changes > 0;
  }

  recordLocation(orderId: string, code: string, seenAt: number): void {
    if (!code) return;
    const last = this.db
      .prepare('SELECT code FROM order_locations WHERE order_id = ? AND seen_at <= ? ORDER BY seen_at DESC LIMIT 1')
      .get(orderId, seenAt) as { code: string } | undefined;
    if (last?.code === code) return;
    this.db.prepare('INSERT OR IGNORE INTO order_locations (order_id, code, seen_at) VALUES (?, ?, ?)').run(orderId, code, seenAt);
  }

  currentOrder(orderId: string) {
    return this.db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId) as
      | { order_id: string; status: string; pickup_location_code: string; modified_date: string | null }
      | undefined;
  }

  upsertOrder(o: {
    orderId: string;
    otoId?: string;
    status: string;
    code: string;
    name?: string;
    orderDate?: string | null;
    modifiedDate?: string | null;
    raw?: unknown;
  }): { changed: boolean; previous?: { status: string; code: string } } {
    const prev = this.currentOrder(o.orderId);
    this.db
      .prepare(
        `INSERT INTO orders (order_id, oto_id, status, pickup_location_code, pickup_location_name, order_date, modified_date, raw_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(order_id) DO UPDATE SET
           oto_id = CASE WHEN excluded.oto_id != '' THEN excluded.oto_id ELSE orders.oto_id END,
           status = excluded.status,
           pickup_location_code = CASE WHEN excluded.pickup_location_code != '' THEN excluded.pickup_location_code ELSE orders.pickup_location_code END,
           pickup_location_name = CASE WHEN excluded.pickup_location_name != '' THEN excluded.pickup_location_name ELSE orders.pickup_location_name END,
           order_date = COALESCE(excluded.order_date, orders.order_date),
           modified_date = COALESCE(excluded.modified_date, orders.modified_date),
           raw_json = COALESCE(excluded.raw_json, orders.raw_json),
           updated_at = excluded.updated_at`,
      )
      .run(
        o.orderId,
        o.otoId ?? '',
        o.status,
        o.code ?? '',
        o.name ?? '',
        o.orderDate ?? null,
        o.modifiedDate ?? null,
        o.raw ? JSON.stringify(o.raw) : null,
      );
    const changed = !prev || prev.status !== o.status || (o.code && prev.pickup_location_code !== o.code) || prev.modified_date !== (o.modifiedDate ?? prev.modified_date);
    return { changed: !!changed, previous: prev ? { status: prev.status, code: prev.pickup_location_code } : undefined };
  }

  lastEvent(orderId: string): { status: string; event_at: number } | undefined {
    return this.db
      .prepare('SELECT status, event_at FROM order_events WHERE order_id = ? ORDER BY event_at DESC, id DESC LIMIT 1')
      .get(orderId) as { status: string; event_at: number } | undefined;
  }

  /**
   * Events for every order that had activity up to `untilMs`, with each event's branch resolved:
   * the code stored on the event (webhooks), else the order's location at that moment, else the
   * order's earliest known location, else its current code.
   */
  resolvedEvents(fromMs: number, untilMs: number): ResolvedEvent[] {
    const rows = this.db
      .prepare(
        `SELECT e.order_id, e.status, e.branch_code, e.event_at, e.source,
           (SELECT l.code FROM order_locations l WHERE l.order_id = e.order_id AND l.seen_at <= e.event_at ORDER BY l.seen_at DESC LIMIT 1) AS loc_at,
           (SELECT l.code FROM order_locations l WHERE l.order_id = e.order_id ORDER BY l.seen_at ASC LIMIT 1) AS loc_first,
           o.pickup_location_code AS cur_code
         FROM order_events e
         LEFT JOIN orders o ON o.order_id = e.order_id
         WHERE e.order_id IN (SELECT DISTINCT order_id FROM order_events WHERE event_at >= ? AND event_at <= ?)
           AND e.event_at <= ?
         ORDER BY e.order_id, e.event_at, e.id`,
      )
      .all(fromMs, untilMs, untilMs) as Array<{
      order_id: string;
      status: string;
      branch_code: string | null;
      event_at: number;
      source: string;
      loc_at: string | null;
      loc_first: string | null;
      cur_code: string | null;
    }>;
    return rows.map((r) => ({
      orderId: r.order_id,
      status: r.status,
      eventAt: r.event_at,
      source: r.source,
      branchCode: r.branch_code || r.loc_at || r.loc_first || r.cur_code || null,
    }));
  }

  /** Orders whose latest event before `untilMs` may still leave them sitting at a branch. */
  openOrderIds(statuses: string[], sinceMs: number): string[] {
    if (!statuses.length) return [];
    const ph = statuses.map(() => '?').join(',');
    return (
      this.db
        .prepare(
          `SELECT order_id FROM order_events e WHERE e.id = (SELECT id FROM order_events x WHERE x.order_id = e.order_id ORDER BY event_at DESC, id DESC LIMIT 1)
           AND e.status IN (${ph}) AND e.event_at >= ?`,
        )
        .all(...statuses, sinceMs) as { order_id: string }[]
    ).map((r) => r.order_id);
  }

  stats(): { orders: number; events: number; lastEventAt: number | null } {
    const o = this.db.prepare('SELECT COUNT(*) c FROM orders').get() as { c: number };
    const e = this.db.prepare('SELECT COUNT(*) c, MAX(event_at) m FROM order_events').get() as { c: number; m: number | null };
    return { orders: o.c, events: e.c, lastEventAt: e.m };
  }

  /** Orders and events counted for a branch — used by the drill-down view. */
  branchActivity(code: string, fromMs: number, untilMs: number) {
    return this.resolvedEvents(fromMs, untilMs).filter((e) => e.branchCode === code);
  }

  prune(olderThanMs: number): void {
    this.db.prepare('DELETE FROM order_events WHERE event_at < ?').run(olderThanMs);
    this.db.prepare('DELETE FROM order_locations WHERE seen_at < ?').run(olderThanMs);
    this.db.prepare('DELETE FROM orders WHERE order_id NOT IN (SELECT DISTINCT order_id FROM order_events)').run();
  }
}
