import { chunk } from '../lib/util.js';
import type { DB } from '../db/database.js';
import type { Extras } from './extract.js';
import { carrierAlias, carrierDisplayName, normalizeDesign, type Audience, type CarrierDesign, type CarrierProfile, type DeliveryCompany, type ShipmentRecord } from '../../shared/carrier.js';
import { HttpError } from '../services/users.js';
import { EMAIL, splitEmails } from '../services/settings.js';

interface CompanyRow {
  id: number;
  key: string;
  name: string;
  name_ar: string;
  aliases: string;
  color: string;
  emails: string;
  cc: string;
  sla_hours: number | null;
  active: number;
  send_email: number;
  created_at: string;
}

// Same validated, colour-blind-safe order as the analytics charts.
const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const json = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

function slug(s: string): string {
  return (
    String(s)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'carrier'
  );
}

/** Delivery companies: auto-created from OTO delivery names, then edited by the admin. */
export class CompanyRepo {
  constructor(private db: DB) {}

  private map(r: CompanyRow): DeliveryCompany {
    return {
      id: r.id,
      key: r.key,
      name: r.name,
      nameAr: r.name_ar,
      aliases: json<string[]>(r.aliases, []),
      color: r.color,
      emails: json<string[]>(r.emails, []),
      cc: json<string[]>(r.cc, []),
      slaHours: r.sla_hours,
      active: !!r.active,
      sendEmail: !!r.send_email,
      createdAt: r.created_at,
    };
  }

  list(): DeliveryCompany[] {
    const rows = this.db.prepare('SELECT * FROM delivery_companies ORDER BY active DESC, name COLLATE NOCASE').all() as CompanyRow[];
    const companies = rows.map((r) => this.map(r));
    const counts = this.db
      .prepare(
        `SELECT carrier_alias a, COUNT(*) n, SUM(CASE WHEN shipment_at IS NOT NULL AND picked_at IS NULL AND canceled_at IS NULL THEN 1 ELSE 0 END) w
         FROM shipments GROUP BY carrier_alias`,
      )
      .all() as { a: string; n: number; w: number }[];
    for (const c of companies) {
      const mine = counts.filter((x) => c.aliases.includes(x.a));
      c.shipments = mine.reduce((s, x) => s + x.n, 0);
      c.awaiting = mine.reduce((s, x) => s + (x.w ?? 0), 0);
    }
    return companies;
  }

  get(id: number): DeliveryCompany | null {
    const r = this.db.prepare('SELECT * FROM delivery_companies WHERE id = ?').get(id) as CompanyRow | undefined;
    return r ? this.map(r) : null;
  }

  /** The company an OTO delivery name belongs to; created on first sight. */
  forCarrier(raw: string): DeliveryCompany | null {
    const alias = carrierAlias(raw);
    if (!alias) return null;
    const found = this.list().find((c) => c.aliases.includes(alias));
    if (found) return found;
    const name = carrierDisplayName(raw) || raw;
    let key = slug(name);
    for (let i = 2; this.db.prepare('SELECT 1 FROM delivery_companies WHERE key = ?').get(key); i++) key = `${slug(name)}-${i}`;
    const n = (this.db.prepare('SELECT COUNT(*) c FROM delivery_companies').get() as { c: number }).c;
    const info = this.db
      .prepare('INSERT INTO delivery_companies (key, name, aliases, color) VALUES (?, ?, ?, ?)')
      .run(key, name, JSON.stringify([alias]), PALETTE[n % PALETTE.length]);
    return this.get(Number(info.lastInsertRowid));
  }

  create(input: Partial<DeliveryCompany>): DeliveryCompany {
    const name = String(input.name ?? '').trim();
    if (!name) throw new HttpError(400, 'Company name is required');
    let key = slug(name);
    for (let i = 2; this.db.prepare('SELECT 1 FROM delivery_companies WHERE key = ?').get(key); i++) key = `${slug(name)}-${i}`;
    const info = this.db.prepare('INSERT INTO delivery_companies (key, name, aliases) VALUES (?, ?, ?)').run(key, name, JSON.stringify([carrierAlias(name)]));
    return this.update(Number(info.lastInsertRowid), input);
  }

  update(id: number, input: Partial<DeliveryCompany>): DeliveryCompany {
    const cur = this.get(id);
    if (!cur) throw new HttpError(404, 'Delivery company not found');
    const emails = input.emails !== undefined ? splitEmails(input.emails) : cur.emails;
    const cc = input.cc !== undefined ? splitEmails(input.cc) : cur.cc;
    const bad = [...emails, ...cc].filter((e) => !EMAIL.test(e));
    if (bad.length) throw new HttpError(400, `Not an e-mail address: ${bad.join(', ')}`);
    const aliases = input.aliases !== undefined ? [...new Set((input.aliases as string[]).map(carrierAlias).filter(Boolean))] : cur.aliases;
    // An OTO delivery name can only belong to one company.
    for (const other of this.list()) {
      if (other.id === id) continue;
      const clash = other.aliases.filter((a) => aliases.includes(a));
      if (clash.length) throw new HttpError(400, `"${clash[0]}" already belongs to ${other.name}. Remove it there first, or merge the companies.`);
    }
    const sla = input.slaHours === undefined ? cur.slaHours : input.slaHours === null || (input.slaHours as unknown) === '' ? null : Number(input.slaHours);
    if (sla !== null && (!Number.isFinite(sla) || sla <= 0 || sla > 24 * 30)) throw new HttpError(400, 'Pickup target must be between 1 and 720 hours');
    const color = input.color && /^#[0-9a-fA-F]{6}$/.test(input.color) ? input.color : cur.color;
    this.db
      .prepare('UPDATE delivery_companies SET name = ?, name_ar = ?, aliases = ?, color = ?, emails = ?, cc = ?, sla_hours = ?, active = ?, send_email = ? WHERE id = ?')
      .run(
        String(input.name ?? cur.name).trim() || cur.name,
        String(input.nameAr ?? cur.nameAr).trim(),
        JSON.stringify(aliases),
        color,
        JSON.stringify(emails),
        JSON.stringify(cc),
        sla,
        (input.active ?? cur.active) ? 1 : 0,
        (input.sendEmail ?? cur.sendEmail) ? 1 : 0,
        id,
      );
    return this.get(id)!;
  }

  /** Move every alias of `fromId` into `intoId` and delete `fromId`. */
  merge(fromId: number, intoId: number): DeliveryCompany {
    if (fromId === intoId) throw new HttpError(400, 'Choose two different companies');
    const from = this.get(fromId);
    const into = this.get(intoId);
    if (!from || !into) throw new HttpError(404, 'Delivery company not found');
    this.db.transaction(() => {
      this.db.prepare('UPDATE delivery_companies SET aliases = ? WHERE id = ?').run(JSON.stringify([...new Set([...into.aliases, ...from.aliases])]), intoId);
      this.db.prepare('DELETE FROM delivery_companies WHERE id = ?').run(fromId);
    })();
    return this.get(intoId)!;
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM delivery_companies WHERE id = ?').run(id);
  }

  /** Distinct OTO delivery names seen in stored shipments (for the alias picker). */
  seenCarriers(): { raw: string; alias: string; count: number }[] {
    return this.db
      .prepare("SELECT carrier raw, carrier_alias alias, COUNT(*) count FROM shipments WHERE carrier_alias != '' GROUP BY carrier_alias ORDER BY count DESC")
      .all() as { raw: string; alias: string; count: number }[];
  }
}

interface ShipmentRow {
  wh_assigned_at: number | null;
  splits: number;
  wh_holds: number;
  not_available_wh: number;
  transfer_at: number | null;
  rev_picked_at: number | null;
  rev_attempts: number;
  rev_returned_at: number | null;
  rev_confirmed_at: number | null;
  rev_canceled: number;
  click_collect: number;
  ready_collect_at: number | null;
  modified_at: number | null;
  delivery_attempts: number;
  fail_reason: string;
  fail_text: string;
  rto_at: number | null;
  returned_at: number | null;
  reverse_at: number | null;
  not_available: number;
  holds: number;
  order_id: string;
  oto_id: string;
  carrier: string;
  carrier_alias: string;
  dc_code: string;
  service_type: string;
  shipment_number: string;
  tracking_url: string;
  status: string;
  status_at: number | null;
  branch_code: string;
  branch_name: string;
  order_at: number | null;
  assigned_at: number | null;
  shipment_at: number | null;
  picked_at: number | null;
  picked_inferred: number;
  out_for_delivery_at: number | null;
  delivered_at: number | null;
  canceled_at: number | null;
  pickup_attempts: number;
  amount: number;
  payment_method: string;
  city: string;
  packages: number;
}

export interface ShipmentEvent {
  orderId: string;
  at: number;
  status: string;
  description: string;
  dc: string;
  city: string;
}

export class ShipmentRepo {
  constructor(private db: DB) {}

  private map(r: ShipmentRow): ShipmentRecord {
    return {
      orderId: r.order_id,
      otoId: r.oto_id,
      carrier: r.carrier,
      dcCode: r.dc_code,
      serviceType: r.service_type,
      shipmentNumber: r.shipment_number,
      trackingUrl: r.tracking_url,
      status: r.status,
      statusAt: r.status_at,
      branchCode: r.branch_code,
      branchName: r.branch_name,
      orderAt: r.order_at,
      assignedAt: r.assigned_at,
      shipmentAt: r.shipment_at,
      pickedAt: r.picked_at,
      pickedInferred: !!r.picked_inferred,
      outForDeliveryAt: r.out_for_delivery_at,
      deliveredAt: r.delivered_at,
      canceledAt: r.canceled_at,
      pickupAttempts: r.pickup_attempts,
      amount: r.amount,
      paymentMethod: r.payment_method,
      city: r.city,
      packages: r.packages,
      modifiedAt: r.modified_at,
      deliveryAttempts: r.delivery_attempts,
      failReason: r.fail_reason,
      failText: r.fail_text,
      rtoAt: r.rto_at,
      returnedAt: r.returned_at,
      reverseAt: r.reverse_at,
      notAvailable: r.not_available,
      holds: r.holds,
      whAssignedAt: r.wh_assigned_at,
      splits: r.splits,
      whHolds: r.wh_holds,
      notAvailableWh: r.not_available_wh,
      transferAt: r.transfer_at,
      revPickedAt: r.rev_picked_at,
      revAttempts: r.rev_attempts,
      revReturnedAt: r.rev_returned_at,
      revConfirmedAt: r.rev_confirmed_at,
      revCanceled: !!r.rev_canceled,
      clickCollect: !!r.click_collect,
      readyCollectAt: r.ready_collect_at,
    };
  }

  one(orderId: string): ShipmentRecord | null {
    const r = this.db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(orderId) as ShipmentRow | undefined;
    return r ? this.map(r) : null;
  }

  /** What the extraction needs to decide whether an order's history must be fetched again. */
  syncInfo(ids: string[]): Map<string, { modifiedAt: number | null; status: string; hasHistory: boolean }> {
    const out = new Map<string, { modifiedAt: number | null; status: string; hasHistory: boolean }>();
    for (const part of chunk(ids, 500)) {
      const rows = this.db
        .prepare(`SELECT order_id, modified_at, status, has_history FROM shipments WHERE order_id IN (${part.map(() => '?').join(',')})`)
        .all(...part) as { order_id: string; modified_at: number | null; status: string; has_history: number }[];
      for (const r of rows) out.set(r.order_id, { modifiedAt: r.modified_at, status: r.status, hasHistory: !!r.has_history });
    }
    return out;
  }

  /** Stored history of many orders at once, sorted by time. */
  eventsFor(ids: string[]): Map<string, { at: number; status: string; description: string }[]> {
    const out = new Map<string, { at: number; status: string; description: string }[]>();
    for (const part of chunk(ids, 500)) {
      const rows = this.db
        .prepare(`SELECT order_id, at, status, description FROM shipment_events WHERE order_id IN (${part.map(() => '?').join(',')}) ORDER BY at`)
        .all(...part) as { order_id: string; at: number; status: string; description: string }[];
      for (const r of rows) {
        const list = out.get(r.order_id) ?? [];
        list.push({ at: r.at, status: r.status, description: r.description });
        out.set(r.order_id, list);
      }
    }
    return out;
  }

  setExtras(orderId: string, e: Extras): void {
    this.db
      .prepare(
        `UPDATE shipments SET delivery_attempts = ?, fail_reason = ?, fail_text = ?, rto_at = ?, returned_at = ?, reverse_at = ?, not_available = ?, holds = ?,
         wh_assigned_at = ?, splits = ?, wh_holds = ?, not_available_wh = ?, transfer_at = ?, rev_picked_at = ?, rev_attempts = ?, rev_returned_at = ?, rev_confirmed_at = ?, rev_canceled = ?, click_collect = ?, ready_collect_at = ? WHERE order_id = ?`,
      )
      .run(e.deliveryAttempts, e.failReason, e.failText, e.rtoAt, e.returnedAt, e.reverseAt, e.notAvailable, e.holds,
        e.whAssignedAt, e.splits, e.whHolds, e.notAvailableWh, e.transferAt, e.revPickedAt, e.revAttempts, e.revReturnedAt, e.revConfirmedAt, e.revCanceled ? 1 : 0, e.clickCollect ? 1 : 0, e.readyCollectAt, orderId);
  }

  historyIds(): string[] {
    return (this.db.prepare('SELECT order_id FROM shipments WHERE has_history = 1').all() as { order_id: string }[]).map((r) => r.order_id);
  }

  /** Every stored shipment whose shipment or order time is inside [fromMs, toMs], or that is still open. */
  range(fromMs: number, toMs: number): ShipmentRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM shipments WHERE (COALESCE(shipment_at, order_at) BETWEEN ? AND ?)
           OR (delivered_at BETWEEN ? AND ?) OR (picked_at BETWEEN ? AND ?)
           OR (canceled_at IS NULL AND delivered_at IS NULL AND returned_at IS NULL AND COALESCE(shipment_at, order_at) >= ?)`,
      )
      .all(fromMs, toMs, fromMs, toMs, fromMs, toMs, fromMs - 45 * 86_400_000) as ShipmentRow[];
    return rows.map((r) => this.map(r));
  }

  /**
   * Store the latest view of an order. A record built without history never overwrites the
   * timestamps that an earlier history fetch found.
   */
  upsert(s: ShipmentRecord, hasHistory: boolean): void {
    const params = [
      s.orderId, s.otoId, s.carrier, carrierAlias(s.carrier), s.dcCode, s.serviceType, s.shipmentNumber, s.trackingUrl, s.status, s.statusAt,
      s.branchCode, s.branchName, s.orderAt, s.assignedAt, s.shipmentAt, s.pickedAt, s.pickedInferred ? 1 : 0, s.outForDeliveryAt, s.deliveredAt,
      s.canceledAt, s.pickupAttempts, s.amount, s.paymentMethod, s.city, s.packages, hasHistory ? 1 : 0, Date.now(),
      s.modifiedAt ?? null, s.deliveryAttempts ?? 0, s.failReason ?? '', s.failText ?? '', s.rtoAt ?? null, s.returnedAt ?? null, s.reverseAt ?? null,
      s.notAvailable ?? 0, s.holds ?? 0,
      s.whAssignedAt ?? null, s.splits ?? 0, s.whHolds ?? 0, s.notAvailableWh ?? 0, s.transferAt ?? null, s.revPickedAt ?? null, s.revAttempts ?? 0, s.revReturnedAt ?? null, s.revConfirmedAt ?? null, s.revCanceled ? 1 : 0, s.clickCollect ? 1 : 0, s.readyCollectAt ?? null,
    ];
    const extra = (col: string) => (hasHistory ? `excluded.${col}` : `shipments.${col}`);
    const keep = (col: string) => (hasHistory ? `excluded.${col}` : `CASE WHEN shipments.has_history = 1 THEN COALESCE(shipments.${col}, excluded.${col}) ELSE excluded.${col} END`);
    this.db
      .prepare(
        `INSERT INTO shipments (order_id, oto_id, carrier, carrier_alias, dc_code, service_type, shipment_number, tracking_url, status, status_at,
           branch_code, branch_name, order_at, assigned_at, shipment_at, picked_at, picked_inferred, out_for_delivery_at, delivered_at,
           canceled_at, pickup_attempts, amount, payment_method, city, packages, has_history, updated_at,
           modified_at, delivery_attempts, fail_reason, fail_text, rto_at, returned_at, reverse_at, not_available, holds,
           wh_assigned_at, splits, wh_holds, not_available_wh, transfer_at, rev_picked_at, rev_attempts, rev_returned_at, rev_confirmed_at, rev_canceled, click_collect, ready_collect_at)
         VALUES (${params.map(() => '?').join(',')})
         ON CONFLICT(order_id) DO UPDATE SET
           oto_id = excluded.oto_id, carrier = excluded.carrier, carrier_alias = excluded.carrier_alias,
           dc_code = CASE WHEN excluded.dc_code != '' THEN excluded.dc_code ELSE shipments.dc_code END,
           service_type = excluded.service_type, shipment_number = excluded.shipment_number, tracking_url = excluded.tracking_url,
           status = excluded.status, status_at = COALESCE(excluded.status_at, shipments.status_at),
           branch_code = excluded.branch_code, branch_name = excluded.branch_name, order_at = COALESCE(excluded.order_at, shipments.order_at),
           assigned_at = ${keep('assigned_at')}, shipment_at = ${keep('shipment_at')}, picked_at = ${keep('picked_at')},
           picked_inferred = ${hasHistory ? 'excluded.picked_inferred' : 'CASE WHEN shipments.has_history = 1 AND shipments.picked_at IS NOT NULL THEN shipments.picked_inferred ELSE excluded.picked_inferred END'},
           out_for_delivery_at = ${keep('out_for_delivery_at')}, delivered_at = ${keep('delivered_at')},
           canceled_at = excluded.canceled_at,
           pickup_attempts = ${hasHistory ? 'excluded.pickup_attempts' : 'shipments.pickup_attempts'},
           amount = excluded.amount, payment_method = excluded.payment_method, city = excluded.city, packages = excluded.packages,
           has_history = MAX(shipments.has_history, excluded.has_history), updated_at = excluded.updated_at,
           modified_at = ${extra('modified_at')}, delivery_attempts = ${extra('delivery_attempts')}, fail_reason = ${extra('fail_reason')},
           fail_text = ${extra('fail_text')}, rto_at = ${extra('rto_at')}, returned_at = ${extra('returned_at')}, reverse_at = ${extra('reverse_at')},
           not_available = ${extra('not_available')}, holds = ${extra('holds')},
           wh_assigned_at = ${extra('wh_assigned_at')}, splits = ${extra('splits')}, wh_holds = ${extra('wh_holds')}, not_available_wh = ${extra('not_available_wh')}, transfer_at = ${extra('transfer_at')}, rev_picked_at = ${extra('rev_picked_at')}, rev_attempts = ${extra('rev_attempts')}, rev_returned_at = ${extra('rev_returned_at')}, rev_confirmed_at = ${extra('rev_confirmed_at')}, rev_canceled = ${extra('rev_canceled')}, click_collect = ${extra('click_collect')}, ready_collect_at = ${extra('ready_collect_at')}`,
      )
      .run(...params);
  }

  insertEvents(events: ShipmentEvent[]): number {
    const stmt = this.db.prepare('INSERT OR IGNORE INTO shipment_events (order_id, at, status, description, dc, city) VALUES (?, ?, ?, ?, ?, ?)');
    let n = 0;
    this.db.transaction(() => {
      for (const e of events) n += stmt.run(e.orderId, e.at, e.status, e.description.slice(0, 500), e.dc, e.city).changes;
    })();
    return n;
  }

  /** Every shipment of the given OTO delivery-name aliases that matters for [fromMs, now]. */
  forAliases(aliases: string[], fromMs: number): ShipmentRecord[] {
    if (!aliases.length) return [];
    const ph = aliases.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT * FROM shipments WHERE carrier_alias IN (${ph}) AND shipment_at IS NOT NULL
           AND (shipment_at >= ? OR picked_at IS NULL OR picked_at >= ? OR delivered_at >= ?)`,
      )
      .all(...aliases, fromMs, fromMs, fromMs) as ShipmentRow[];
    return rows.map((r) => this.map(r));
  }

  /** All stored orders of these aliases touched since `fromMs` (for the "All orders" sheet). */
  ordersFor(aliases: string[], fromMs: number): ShipmentRecord[] {
    if (!aliases.length) return [];
    const ph = aliases.map(() => '?').join(',');
    return (
      this.db
        .prepare(`SELECT * FROM shipments WHERE carrier_alias IN (${ph}) AND (COALESCE(status_at, 0) >= ? OR COALESCE(shipment_at, 0) >= ? OR picked_at IS NULL) ORDER BY shipment_at DESC`)
        .all(...aliases, fromMs, fromMs) as ShipmentRow[]
    ).map((r) => this.map(r));
  }

  events(orderIds: string[]): ShipmentEvent[] {
    const out: ShipmentEvent[] = [];
    for (let i = 0; i < orderIds.length; i += 500) {
      const ids = orderIds.slice(i, i + 500);
      out.push(
        ...(this.db
          .prepare(`SELECT order_id orderId, at, status, description, dc, city FROM shipment_events WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY order_id, at, id`)
          .all(...ids) as ShipmentEvent[]),
      );
    }
    return out;
  }

  stats(): { shipments: number; events: number; awaiting: number; lastUpdate: number | null } {
    const s = this.db
      .prepare('SELECT COUNT(*) n, MAX(updated_at) m, SUM(CASE WHEN shipment_at IS NOT NULL AND picked_at IS NULL AND canceled_at IS NULL THEN 1 ELSE 0 END) w FROM shipments')
      .get() as { n: number; m: number | null; w: number | null };
    const e = this.db.prepare('SELECT COUNT(*) n FROM shipment_events').get() as { n: number };
    return { shipments: s.n, events: e.n, awaiting: s.w ?? 0, lastUpdate: s.m };
  }

  prune(olderThanMs: number): void {
    this.db.prepare('DELETE FROM shipments WHERE updated_at < ? AND (picked_at IS NOT NULL OR canceled_at IS NOT NULL OR shipment_at IS NULL)').run(olderThanMs);
    this.db.prepare('DELETE FROM shipment_events WHERE order_id NOT IN (SELECT order_id FROM shipments)').run();
  }
}

interface ProfileRow {
  id: number;
  name: string;
  audience: string;
  company_ids: string;
  design: string;
  emails: string;
  daily: number;
  per_company: number;
  subject: string;
  created_at: string;
  last_sent_at: string | null;
}

/** Saved Excel-builder layouts, each with its own recipients and daily sending. */
export class ProfileRepo {
  constructor(private db: DB) {}

  private map(r: ProfileRow): CarrierProfile {
    const audience: Audience = r.audience === 'external' ? 'external' : 'internal';
    return {
      id: r.id,
      name: r.name,
      audience,
      companyIds: json<number[]>(r.company_ids, []),
      design: normalizeDesign(json<Partial<CarrierDesign>>(r.design, {}), audience),
      emails: json<string[]>(r.emails, []),
      daily: !!r.daily,
      perCompany: !!r.per_company,
      subject: r.subject,
      createdAt: r.created_at,
      lastSentAt: r.last_sent_at,
    };
  }

  list(): CarrierProfile[] {
    return (this.db.prepare('SELECT * FROM carrier_profiles ORDER BY name COLLATE NOCASE').all() as ProfileRow[]).map((r) => this.map(r));
  }

  get(id: number): CarrierProfile | null {
    const r = this.db.prepare('SELECT * FROM carrier_profiles WHERE id = ?').get(id) as ProfileRow | undefined;
    return r ? this.map(r) : null;
  }

  save(input: Partial<CarrierProfile>, id?: number): CarrierProfile {
    const cur = id ? this.get(id) : null;
    if (id && !cur) throw new HttpError(404, 'Saved layout not found');
    const name = String(input.name ?? cur?.name ?? '').trim();
    if (!name) throw new HttpError(400, 'Give the layout a name');
    const audience: Audience = (input.audience ?? cur?.audience) === 'external' ? 'external' : 'internal';
    const emails = input.emails !== undefined ? splitEmails(input.emails) : (cur?.emails ?? []);
    const bad = emails.filter((e) => !EMAIL.test(e));
    if (bad.length) throw new HttpError(400, `Not an e-mail address: ${bad.join(', ')}`);
    const daily = input.daily ?? cur?.daily ?? true;
    if (daily && !emails.length) throw new HttpError(400, 'Add at least one e-mail address to send this layout daily');
    const design = normalizeDesign({ ...(cur?.design ?? {}), ...(input.design ?? {}) }, audience);
    const companyIds = (input.companyIds ?? cur?.companyIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const values = [name, audience, JSON.stringify(companyIds), JSON.stringify(design), JSON.stringify(emails), daily ? 1 : 0, (input.perCompany ?? cur?.perCompany) ? 1 : 0, String(input.subject ?? cur?.subject ?? '').slice(0, 200)];
    if (cur) {
      this.db.prepare('UPDATE carrier_profiles SET name = ?, audience = ?, company_ids = ?, design = ?, emails = ?, daily = ?, per_company = ?, subject = ? WHERE id = ?').run(...values, cur.id);
      return this.get(cur.id)!;
    }
    const info = this.db.prepare('INSERT INTO carrier_profiles (name, audience, company_ids, design, emails, daily, per_company, subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...values);
    return this.get(Number(info.lastInsertRowid))!;
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM carrier_profiles WHERE id = ?').run(id);
  }

  markSent(id: number): void {
    this.db.prepare("UPDATE carrier_profiles SET last_sent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(id);
  }
}
