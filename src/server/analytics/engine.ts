/**
 * OTO analytics engine. Pure functions over stored shipments, so every number can be unit tested.
 *
 * Cohort rule: a screen's period selects the shipments CREATED inside it (shipment creation,
 * else order date). Delivery, failure and return figures are those of that cohort, so a company
 * is judged on the shipments it received in the period. "Now" figures (waiting, stuck) use every
 * open shipment.
 */
import { DateTime } from 'luxon';
import {
  DEFAULT_RATING_WEIGHTS, RATING_COMPONENTS, gradeOf, type AreaCompany, type AreaRow, type CompanyRating, type CompanyRef, type DailyPoint, type GroupScore,
  type Insight, type Metrics, type RatingComponent, type RatingWeights, type ShipmentLite, type Stage, type StoreScore, type Targets,
} from '../../shared/analytics.js';
import { carrierAlias, type DeliveryCompany, type ShipmentRecord } from '../../shared/carrier.js';
import { normalizeCode } from '../lib/util.js';
import { dayStores } from '../carrier/analysis.js';

export const H = 3_600_000;
const r1 = (n: number) => Math.round(n * 10) / 10;
export const pct = (n: number, d: number): number | null => (d > 0 ? r1((n / d) * 100) : null);
export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return r1(s[lo] + (s[hi] - s[lo]) * (pos - lo));
}
export const mean = (xs: number[]) => (xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const clamp = (n: number) => Math.max(0, Math.min(100, n));

export interface BranchMeta {
  name: string;
  region: string;
  supervisor: string;
}

export interface Ctx {
  tz: string;
  now: number;
  fromMs: number;
  toMs: number;
  companies: DeliveryCompany[];
  branches: Map<string, BranchMeta>;
  targets: Targets;
  /** Pickup target of a company (its SLA or the default). */
  slaOf: (companyId: number | null) => number;
  awaiting: Set<string>;
  canceled: Set<string>;
  cutoff: string;
}

/* ------------------------------------------------------------------ classification */

const TRANSIT = new Set(['pickedUp', 'arrivedOriginTerminal', 'arrivedTerminal', 'departedTerminal', 'inTransit', 'shipmentInProgress', 'arrivedDestinationTerminal', 'arrivedDestination', 'heldForPickup']);
const HOLD = new Set(['undeliveredAttempt', 'shipmentOnHold', 'pickupAttempted', 'pickupAttemted']);

export function stageOf(s: ShipmentRecord, ctx: Pick<Ctx, 'awaiting' | 'canceled'>): Stage {
  if (s.deliveredAt || s.status === 'delivered') return 'delivered';
  if (s.returnedAt || s.status === 'returned') return 'returned';
  if (s.canceledAt || ctx.canceled.has(s.status)) return 'canceled';
  if (s.rtoAt || s.status === 'returnProcessing') return 'returning';
  if (s.status === 'outForDelivery') return 'outForDelivery';
  if (HOLD.has(s.status) && s.pickedAt) return 'onHold';
  if (ctx.awaiting.has(s.status) && !s.pickedAt) return 'awaitingPickup';
  if (TRANSIT.has(s.status) || s.pickedAt) return 'inTransit';
  return 'other';
}

const OPEN: Stage[] = ['awaitingPickup', 'inTransit', 'outForDelivery', 'onHold', 'returning'];
export const isOpen = (st: Stage) => OPEN.includes(st);

/** Company of each OTO delivery name (by alias). */
export function companyIndex(companies: DeliveryCompany[]): (s: ShipmentRecord) => DeliveryCompany | null {
  const byAlias = new Map<string, DeliveryCompany>();
  for (const c of companies) for (const a of c.aliases) byAlias.set(a, c);
  const cache = new Map<string, DeliveryCompany | null>();
  return (s) => {
    const raw = s.carrier;
    if (!cache.has(raw)) cache.set(raw, byAlias.get(carrierAlias(raw)) ?? null);
    return cache.get(raw)!;
  };
}

export const refOf = (c: DeliveryCompany): CompanyRef => ({ id: c.id, name: c.name, nameAr: c.nameAr, color: c.color });
export const startOf = (s: ShipmentRecord) => s.shipmentAt ?? s.orderAt;

/* ------------------------------------------------------------------ metrics */

export function metrics(list: ShipmentRecord[], ctx: Ctx, companyOf: (s: ShipmentRecord) => DeliveryCompany | null): Metrics {
  const pick: number[] = [];
  const del: number[] = [];
  const lastMile: number[] = [];
  let canceled = 0, picked = 0, waiting = 0, eligible = 0, onTime = 0, delivered = 0, delOnTime = 0, attempted = 0, firstOk = 0;
  let failed = 0, withFail = 0, rto = 0, returned = 0, reverse = 0, open = 0, stuck = 0, ofd = 0, amount = 0;
  for (const s of list) {
    const st = stageOf(s, ctx);
    if (st === 'canceled') {
      canceled++;
      continue;
    }
    amount += s.amount;
    const sla = ctx.slaOf(companyOf(s)?.id ?? null) * H;
    if (s.shipmentAt) {
      if (s.pickedAt) {
        picked++;
        const h = (s.pickedAt - s.shipmentAt) / H;
        pick.push(h);
        eligible++;
        if (h * H <= sla) onTime++;
      } else {
        waiting += st === 'awaitingPickup' ? 1 : 0;
        if (ctx.now - s.shipmentAt > sla) eligible++;
      }
    }
    if (s.deliveredAt) {
      delivered++;
      if (s.shipmentAt) {
        const h = (s.deliveredAt - s.shipmentAt) / H;
        del.push(h);
        if (h <= ctx.targets.deliveryHours) delOnTime++;
      }
      if (s.pickedAt) lastMile.push((s.deliveredAt - s.pickedAt) / H);
    }
    const att = s.deliveryAttempts ?? 0;
    failed += att;
    if (att > 0) withFail++;
    if (s.deliveredAt || att > 0 || s.outForDeliveryAt) {
      attempted++;
      if (s.deliveredAt && att === 0) firstOk++;
    }
    if (s.rtoAt) rto++;
    if (s.returnedAt) returned++;
    if (s.reverseAt) reverse++;
    if (isOpen(st)) {
      open++;
      if (st === 'outForDelivery') ofd++;
      if (s.statusAt && ctx.now - s.statusAt > ctx.targets.stuckHours * H) stuck++;
    }
  }
  const n = list.length - canceled;
  return {
    shipments: n,
    canceled,
    picked,
    waitingPickup: waiting,
    pickupEligible: eligible,
    pickedOnTime: onTime,
    pickupAvgH: mean(pick),
    pickupMedianH: quantile(pick, 0.5),
    pickupP90H: quantile(pick, 0.9),
    delivered,
    deliveredOnTime: delOnTime,
    deliveryAvgH: mean(del),
    deliveryMedianH: quantile(del, 0.5),
    deliveryP90H: quantile(del, 0.9),
    lastMileMedianH: quantile(lastMile, 0.5),
    attempted,
    firstAttemptOk: firstOk,
    failedAttempts: failed,
    shipmentsWithFailures: withFail,
    rto,
    returned,
    reverse,
    open,
    stuck,
    outForDelivery: ofd,
    amount: Math.round(amount),
    pickupOnTimePct: pct(onTime, eligible),
    deliveryOnTimePct: pct(delOnTime, del.length),
    firstAttemptPct: pct(firstOk, delivered),
    successPct: pct(delivered, delivered + rto),
    rtoPct: pct(rto, picked || n),
    reversePct: pct(reverse, delivered),
    stuckPct: pct(stuck, n),
  };
}

/* ------------------------------------------------------------------ rating */

/** 100 at half the target or faster, 0 at twice the target or slower. */
export function speedScore(hours: number | null, target: number): number | null {
  if (hours === null) return null;
  return Math.round(clamp(100 - (Math.max(0, hours - target / 2) / (target * 1.5)) * 100));
}

export function rate(m: Metrics, pickupTarget: number, targets: Targets, weights: RatingWeights = DEFAULT_RATING_WEIGHTS): { score: number | null; components: RatingComponent[] } {
  const v: Record<string, [number | null, '%' | 'h', number | null]> = {
    pickupOnTime: [m.pickupOnTimePct, '%', m.pickupOnTimePct],
    pickupSpeed: [m.pickupMedianH, 'h', speedScore(m.pickupMedianH, pickupTarget)],
    deliveryOnTime: [m.deliveryOnTimePct, '%', m.deliveryOnTimePct],
    deliverySpeed: [m.deliveryMedianH, 'h', speedScore(m.deliveryMedianH, targets.deliveryHours)],
    firstAttempt: [m.firstAttemptPct, '%', m.firstAttemptPct],
    success: [m.successPct, '%', m.successPct],
    returns: [m.rtoPct, '%', m.rtoPct === null ? null : clamp(100 - 5 * m.rtoPct)],
    stuck: [m.stuckPct, '%', m.stuckPct === null ? null : clamp(100 - 5 * m.stuckPct)],
  };
  const components: RatingComponent[] = RATING_COMPONENTS.map((c) => {
    const [value, unit, score] = v[c.id];
    return { id: c.id, value, unit, score: score === null ? null : Math.round(score), weight: weights[c.id] ?? 0 };
  });
  const used = components.filter((c) => c.score !== null && c.weight > 0);
  const w = used.reduce((a, c) => a + c.weight, 0);
  const score = w > 0 ? Math.round(used.reduce((a, c) => a + c.score! * c.weight, 0) / w) : null;
  return { score, components };
}

export function companyRating(
  company: DeliveryCompany,
  m: Metrics,
  ctx: Ctx,
  weights: RatingWeights,
  weekly: { week: string; score: number | null }[] = [],
): CompanyRating {
  const { score, components } = rate(m, ctx.slaOf(company.id), ctx.targets, weights);
  const insufficient = m.shipments < ctx.targets.minVolume;
  const ranked = components.filter((c) => c.score !== null && c.weight > 0).sort((a, b) => b.score! - a.score!);
  return {
    company: refOf(company),
    score: insufficient ? null : score,
    grade: insufficient ? '—' : gradeOf(score),
    stars: insufficient || score === null ? 0 : Math.round((score / 20) * 2) / 2,
    rank: null,
    insufficient,
    volume: m.shipments,
    components,
    weekly,
    strengths: ranked.filter((c) => c.score! >= 85).slice(0, 3).map((c) => c.id),
    weaknesses: ranked.filter((c) => c.score! < 70).reverse().slice(0, 3).map((c) => c.id),
  };
}

export function rankRatings(list: CompanyRating[]): CompanyRating[] {
  const sorted = [...list].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.volume - a.volume);
  let r = 0;
  for (const x of sorted) x.rank = x.score === null ? null : ++r;
  return sorted;
}

/* ------------------------------------------------------------------ rows & groups */

export function lite(s: ShipmentRecord, ctx: Ctx, companyOf: (s: ShipmentRecord) => DeliveryCompany | null): ShipmentLite {
  const c = companyOf(s);
  const b = ctx.branches.get(normalizeCode(s.branchCode));
  const st = stageOf(s, ctx);
  return {
    orderId: s.orderId,
    shipmentNumber: s.shipmentNumber,
    trackingUrl: s.trackingUrl,
    companyId: c?.id ?? null,
    company: c?.name ?? s.carrier,
    branchCode: s.branchCode,
    branchName: b?.name || s.branchName,
    region: b?.region ?? '',
    supervisor: b?.supervisor ?? '',
    city: s.city,
    status: s.status,
    stage: st,
    statusAt: s.statusAt,
    shipmentAt: s.shipmentAt,
    pickedAt: s.pickedAt,
    deliveredAt: s.deliveredAt,
    hoursSinceUpdate: s.statusAt && isOpen(st) ? r1((ctx.now - s.statusAt) / H) : null,
    ageHours: s.shipmentAt && isOpen(st) ? r1((ctx.now - s.shipmentAt) / H) : null,
    attempts: s.deliveryAttempts ?? 0,
    failReason: s.failReason ?? '',
    failText: s.failText ?? '',
    amount: s.amount,
  };
}

export function daily(list: ShipmentRecord[], ctx: Ctx): DailyPoint[] {
  const days = new Map<string, DailyPoint>();
  const day = (t: number) => DateTime.fromMillis(t, { zone: ctx.tz }).toFormat('yyyy-MM-dd');
  for (let d = DateTime.fromMillis(ctx.fromMs, { zone: ctx.tz }).startOf('day'); d.toMillis() <= ctx.toMs; d = d.plus({ days: 1 })) {
    const k = d.toFormat('yyyy-MM-dd');
    days.set(k, { date: k, created: 0, picked: 0, delivered: 0, failed: 0, rto: 0 });
  }
  const bump = (t: number | null | undefined, key: keyof Omit<DailyPoint, 'date'>) => {
    if (!t || t < ctx.fromMs || t > ctx.toMs) return;
    const p = days.get(day(t));
    if (p) p[key]++;
  };
  for (const s of list) {
    if (s.canceledAt) continue;
    bump(s.shipmentAt, 'created');
    bump(s.pickedAt, 'picked');
    bump(s.deliveredAt, 'delivered');
    bump(s.rtoAt, 'rto');
    if ((s.deliveryAttempts ?? 0) > 0) bump(s.statusAt, 'failed');
  }
  return [...days.values()];
}

/**
 * Store scorecards. Store score (0–100) = preparation speed 35% (median hours from assignment
 * to shipment, against the preparation target) + availability 25% (100 − 5 × "not available"
 * %) + hand-over 30% (share of ready shipments handed to the driver on visit days) + backlog
 * 10% (100 − 10 × shipments over the pickup target now).
 */
export function storeScores(cohort: ShipmentRecord[], openNow: ShipmentRecord[], ctx: Ctx, companyOf: (s: ShipmentRecord) => DeliveryCompany | null): StoreScore[] {
  const map = new Map<string, StoreScore & { prep: number[] }>();
  const get = (code: string, fallback: string) => {
    const k = normalizeCode(code);
    let x = map.get(k);
    if (!x) {
      const b = ctx.branches.get(k);
      x = {
        code, name: b?.name || fallback || code, region: b?.region ?? '', supervisor: b?.supervisor ?? '', orders: 0, shipments: 0, prepAvgH: null, prepMedianH: null,
        notAvailable: 0, notAvailablePct: null, ready: 0, leftBehind: 0, handoverPct: null, partialDays: 0, missedDays: 0, waitingNow: 0, overdueNow: 0,
        reverse: 0, rto: 0, score: null, grade: '—', rank: null, prep: [],
      };
      map.set(k, x);
    }
    return x;
  };
  for (const s of cohort) {
    if (!s.branchCode) continue;
    const x = get(s.branchCode, s.branchName);
    x.orders++;
    if (s.notAvailable) x.notAvailable++;
    if (s.canceledAt) continue;
    if (s.shipmentAt) x.shipments++;
    if (s.assignedAt && s.shipmentAt && s.shipmentAt >= s.assignedAt) x.prep.push((s.shipmentAt - s.assignedAt) / H);
    if (s.reverseAt) x.reverse++;
    if (s.rtoAt) x.rto++;
  }
  for (const s of openNow) {
    if (!s.branchCode || stageOf(s, ctx) !== 'awaitingPickup' || !s.shipmentAt) continue;
    const x = get(s.branchCode, s.branchName);
    x.waitingNow++;
    if (ctx.now - s.shipmentAt > ctx.slaOf(companyOf(s)?.id ?? null) * H) x.overdueNow++;
  }
  // Visits: for every day of the period and every company, did the driver take everything ready?
  const byCompany = new Map<number, ShipmentRecord[]>();
  for (const s of cohort) {
    const c = companyOf(s);
    if (!c || !s.shipmentAt) continue;
    (byCompany.get(c.id) ?? byCompany.set(c.id, []).get(c.id)!).push(s);
  }
  const [ch, cm] = ctx.cutoff.split(':').map(Number);
  for (let d = DateTime.fromMillis(ctx.fromMs, { zone: ctx.tz }).startOf('day'); d.toMillis() <= ctx.toMs && d.toMillis() < ctx.now; d = d.plus({ days: 1 })) {
    const start = d.toMillis();
    const end = Math.min(d.plus({ days: 1 }).toMillis(), ctx.now);
    for (const list of byCompany.values()) {
      for (const [code, v] of dayStores(list, start, end, d.set({ hour: ch, minute: cm }).toMillis())) {
        const x = get(code, '');
        x.ready += v.ready.length;
        x.leftBehind += v.left.length;
        if (v.visit === 'partial') x.partialDays++;
        if (v.visit === 'missed') x.missedDays++;
      }
    }
  }
  const out: StoreScore[] = [];
  for (const x of map.values()) {
    const { prep, ...rest } = x;
    rest.prepAvgH = mean(prep);
    rest.prepMedianH = quantile(prep, 0.5);
    rest.notAvailablePct = pct(x.notAvailable, x.orders);
    rest.handoverPct = x.ready ? pct(x.ready - x.leftBehind, x.ready) : null;
    const parts: [number | null, number][] = [
      [speedScore(rest.prepMedianH, ctx.targets.prepHours), 35],
      [rest.notAvailablePct === null ? null : clamp(100 - 5 * rest.notAvailablePct), 25],
      [rest.handoverPct, 30],
      [clamp(100 - 10 * x.overdueNow), 10],
    ];
    const used = parts.filter(([v]) => v !== null) as [number, number][];
    const w = used.reduce((a, [, wt]) => a + wt, 0);
    rest.score = x.orders >= 3 && w ? Math.round(used.reduce((a, [v, wt]) => a + v * wt, 0) / w) : null;
    rest.grade = gradeOf(rest.score);
    out.push(rest);
  }
  const ranked = out.filter((s) => s.score !== null).sort((a, b) => b.score! - a.score! || b.shipments - a.shipments);
  ranked.forEach((s, i) => (s.rank = i + 1));
  return out.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
}

export function groupScores(stores: StoreScore[], key: 'supervisor' | 'region'): GroupScore[] {
  const groups = new Map<string, StoreScore[]>();
  for (const s of stores) {
    const k = s[key] || '—';
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
  }
  const wavg = (list: StoreScore[], f: (s: StoreScore) => number | null) => {
    const xs = list.filter((s) => f(s) !== null);
    const w = xs.reduce((a, s) => a + Math.max(1, s.shipments), 0);
    return w ? r1(xs.reduce((a, s) => a + f(s)! * Math.max(1, s.shipments), 0) / w) : null;
  };
  return [...groups.entries()]
    .map(([name, list]) => {
      const score = wavg(list, (s) => s.score);
      const ready = list.reduce((a, s) => a + s.ready, 0);
      const left = list.reduce((a, s) => a + s.leftBehind, 0);
      const orders = list.reduce((a, s) => a + s.orders, 0);
      return {
        name,
        stores: list.length,
        orders,
        shipments: list.reduce((a, s) => a + s.shipments, 0),
        prepMedianH: wavg(list, (s) => s.prepMedianH),
        notAvailablePct: pct(list.reduce((a, s) => a + s.notAvailable, 0), orders),
        handoverPct: ready ? pct(ready - left, ready) : null,
        partialDays: list.reduce((a, s) => a + s.partialDays, 0),
        missedDays: list.reduce((a, s) => a + s.missedDays, 0),
        waitingNow: list.reduce((a, s) => a + s.waitingNow, 0),
        overdueNow: list.reduce((a, s) => a + s.overdueNow, 0),
        score: score === null ? null : Math.round(score),
        grade: gradeOf(score),
        worstStores: list
          .filter((s) => s.score !== null)
          .sort((a, b) => a.score! - b.score!)
          .slice(0, 3)
          .map((s) => ({ code: s.code, name: s.name, score: s.score })),
      };
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

/**
 * Best company per area. Area score = on-time delivery 50% + delivery success 30% +
 * first-attempt delivery 20%; companies with fewer than `min` shipments in the area are shown
 * but never recommended.
 */
export function areaRows(cohort: ShipmentRecord[], areaOf: (s: ShipmentRecord) => string, ctx: Ctx, companyOf: (s: ShipmentRecord) => DeliveryCompany | null, min = 10, limit = 40): AreaRow[] {
  const areas = new Map<string, Map<number, ShipmentRecord[]>>();
  for (const s of cohort) {
    if (s.canceledAt) continue;
    const a = areaOf(s).trim();
    const c = companyOf(s);
    if (!a || !c) continue;
    const m = areas.get(a) ?? areas.set(a, new Map()).get(a)!;
    (m.get(c.id) ?? m.set(c.id, []).get(c.id)!).push(s);
  }
  const rows: AreaRow[] = [];
  for (const [area, byC] of areas) {
    const companies: AreaCompany[] = [];
    for (const [companyId, list] of byC) {
      const m = metrics(list, ctx, companyOf);
      const parts: [number | null, number][] = [[m.deliveryOnTimePct, 50], [m.successPct, 30], [m.firstAttemptPct, 20]];
      const used = parts.filter(([v]) => v !== null) as [number, number][];
      const w = used.reduce((a, [, wt]) => a + wt, 0);
      companies.push({
        companyId,
        count: m.shipments,
        deliveryMedianH: m.deliveryMedianH,
        onTimePct: m.deliveryOnTimePct,
        successPct: m.successPct,
        firstAttemptPct: m.firstAttemptPct,
        score: w ? Math.round(used.reduce((a, [v, wt]) => a + v * wt, 0) / w) : null,
      });
    }
    companies.sort((a, b) => b.count - a.count);
    const eligible = companies.filter((c) => c.count >= min && c.score !== null).sort((a, b) => b.score! - a.score!);
    rows.push({ area, total: companies.reduce((a, c) => a + c.count, 0), companies, best: eligible.length > 1 || (eligible.length === 1 && companies.length === 1) ? eligible[0].companyId : eligible[0]?.companyId ?? null });
  }
  return rows.sort((a, b) => b.total - a.total).slice(0, limit);
}

/* ------------------------------------------------------------------ insights */

const fmtH = (h: number | null, ar = false) => (h === null ? '—' : h >= 48 ? `${r1(h / 24)} ${ar ? 'يوم' : 'd'}` : `${r1(h)} ${ar ? 'ساعة' : 'h'}`);

export function overviewInsights(rows: { company: CompanyRef; metrics: Metrics; rating: CompanyRating }[], totals: Metrics, stores: StoreScore[]): Insight[] {
  const out: Insight[] = [];
  // Best / weakest only among companies that carry a real share of the volume.
  const floor = Math.max(1, totals.shipments * 0.03);
  const rated = rows.filter((r) => r.rating.score !== null && r.metrics.shipments >= floor).sort((a, b) => b.rating.score! - a.rating.score!);
  if (rated.length > 1) {
    const best = rated[0];
    const worst = rated.at(-1)!;
    out.push({ level: 'good', screen: 'ratings', en: `Best delivery company: ${best.company.name} (${best.rating.score}/100, grade ${best.rating.grade}).`, ar: `أفضل شركة شحن: ${best.company.nameAr || best.company.name} (${best.rating.score}/100، تقدير ${best.rating.grade}).` });
    if (worst.rating.score! < 70) out.push({ level: 'bad', screen: 'ratings', en: `${worst.company.name} needs attention: ${worst.rating.score}/100 (grade ${worst.rating.grade}).`, ar: `${worst.company.nameAr || worst.company.name} تحتاج متابعة: ${worst.rating.score}/100 (تقدير ${worst.rating.grade}).` });
  }
  if (totals.stuck > 0) out.push({ level: 'bad', screen: 'stuck', en: `${totals.stuck} open shipments have had no update for too long.`, ar: `${totals.stuck} شحنة مفتوحة بدون تحديث لفترة طويلة.` });
  if (totals.rtoPct !== null && totals.rtoPct >= 3) out.push({ level: 'warn', screen: 'returns', en: `${totals.rtoPct}% of collected shipments are returning to origin (${totals.rto}).`, ar: `${totals.rtoPct}% من الشحنات المستلمة في طريق الإرجاع للمصدر (${totals.rto}).` });
  if (totals.firstAttemptPct !== null) out.push({ level: totals.firstAttemptPct >= 85 ? 'good' : 'warn', screen: 'returns', en: `${totals.firstAttemptPct}% of deliveries succeeded on the first attempt; ${totals.failedAttempts} failed attempts in total.`, ar: `${totals.firstAttemptPct}% من التسليمات نجحت من أول محاولة؛ ${totals.failedAttempts} محاولة فاشلة إجمالاً.` });
  if (totals.deliveryMedianH !== null) out.push({ level: 'info', screen: 'delivery', en: `Half of the shipments reach the customer within ${fmtH(totals.deliveryMedianH)} of creation (90% within ${fmtH(totals.deliveryP90H)}).`, ar: `نصف الشحنات تصل للعميل خلال ${fmtH(totals.deliveryMedianH, true)} من الإنشاء (90% خلال ${fmtH(totals.deliveryP90H, true)}).` });
  const weak = stores.filter((s) => s.score !== null && s.score < 60);
  if (weak.length) out.push({ level: 'warn', screen: 'stores', en: `${weak.length} stores score below 60: ${weak.slice(0, 4).map((s) => `${s.code} ${s.name}`).join(', ')}.`, ar: `${weak.length} فرع أقل من 60: ${weak.slice(0, 4).map((s) => `${s.code} ${s.name}`).join('، ')}.` });
  const partial = stores.reduce((a, s) => a + s.leftBehind, 0);
  if (partial) out.push({ level: 'warn', screen: 'stores', en: `${partial} ready shipments were not handed to the driver on the day he came.`, ar: `${partial} شحنة جاهزة لم تُسلَّم للمندوب في يوم حضوره.` });
  return out;
}

/* ------------------------------------------------------------------ pickups, warehouse, returns */

/** Pickup analysis of a set of pickup locations (stores or warehouses). */
export function locationPickup(
  code: string,
  name: string,
  kind: 'store' | 'warehouse',
  cohort: ShipmentRecord[],
  openNow: ShipmentRecord[],
  ctx: Ctx,
  companyOf: (s: ShipmentRecord) => DeliveryCompany | null,
  visits?: { partialDays: number; missedDays: number; leftBehind: number },
): import('../../shared/analytics.js').LocationPickup {
  const ship = cohort.filter((s) => s.shipmentAt && !s.canceledAt);
  const m = metrics(ship, ctx, companyOf);
  let waiting = 0;
  let overdue = 0;
  for (const s of openNow) {
    if (!s.shipmentAt || stageOf(s, ctx) !== 'awaitingPickup') continue;
    waiting++;
    if (ctx.now - s.shipmentAt > ctx.slaOf(companyOf(s)?.id ?? null) * H) overdue++;
  }
  return {
    code, name, kind, shipments: m.shipments, picked: m.picked, pickupOnTimePct: m.pickupOnTimePct, pickupMedianH: m.pickupMedianH,
    waitingNow: waiting, overdueNow: overdue, partialDays: visits?.partialDays ?? 0, missedDays: visits?.missedDays ?? 0, leftBehind: visits?.leftBehind ?? 0,
  };
}

/** Partial / missed visit days and left-behind shipments per pickup location (code) over the period. */
export function visitsByLocation(cohort: ShipmentRecord[], ctx: Ctx, companyOf: (s: ShipmentRecord) => DeliveryCompany | null) {
  const out = new Map<string, { partialDays: number; missedDays: number; leftBehind: number; ready: number }>();
  const byCompany = new Map<number, ShipmentRecord[]>();
  for (const s of cohort) {
    const c = companyOf(s);
    if (!c || !s.shipmentAt) continue;
    (byCompany.get(c.id) ?? byCompany.set(c.id, []).get(c.id)!).push(s);
  }
  const [ch, cm] = ctx.cutoff.split(':').map(Number);
  for (let d = DateTime.fromMillis(ctx.fromMs, { zone: ctx.tz }).startOf('day'); d.toMillis() <= ctx.toMs && d.toMillis() < ctx.now; d = d.plus({ days: 1 })) {
    const start = d.toMillis();
    const end = Math.min(d.plus({ days: 1 }).toMillis(), ctx.now);
    for (const list of byCompany.values()) {
      for (const [code, v] of dayStores(list, start, end, d.set({ hour: ch, minute: cm }).toMillis())) {
        const x = out.get(code) ?? { partialDays: 0, missedDays: 0, leftBehind: 0, ready: 0 };
        x.ready += v.ready.length;
        x.leftBehind += v.left.length;
        if (v.visit === 'partial') x.partialDays++;
        if (v.visit === 'missed') x.missedDays++;
        out.set(code, x);
      }
    }
  }
  return out;
}

export function sumVisits(codes: string[], visits: Map<string, { partialDays: number; missedDays: number; leftBehind: number }>) {
  const t = { partialDays: 0, missedDays: 0, leftBehind: 0 };
  for (const c of codes) {
    const v = visits.get(normalizeCode(c));
    if (!v) continue;
    t.partialDays += v.partialDays;
    t.missedDays += v.missedDays;
    t.leftBehind += v.leftBehind;
  }
  return t;
}

export interface ReturnStats {
  created: number;
  picked: number;
  attempts: number;
  pickupSuccessPct: number | null;
  pickupMedianH: number | null;
  backMedianH: number | null;
  confirmMedianH: number | null;
  confirmed: number;
  open: number;
  canceled: number;
}

/** Customer returns: the driver collects the item from the customer and brings it back to the store / warehouse. */
export function returnStats(list: ShipmentRecord[]): ReturnStats {
  const rev = list.filter((s) => s.reverseAt);
  const pick: number[] = [];
  const back: number[] = [];
  const conf: number[] = [];
  let picked = 0, attempts = 0, confirmed = 0, open = 0, canceled = 0, triedPicked = 0;
  for (const s of rev) {
    attempts += s.revAttempts ?? 0;
    if (s.revCanceled && !s.revPickedAt) {
      canceled++;
      continue;
    }
    if (s.revPickedAt) {
      picked++;
      pick.push((s.revPickedAt - s.reverseAt!) / H);
      if ((s.revAttempts ?? 0) === 0) triedPicked++;
      if (s.revReturnedAt) back.push((s.revReturnedAt - s.revPickedAt) / H);
    }
    if (s.revConfirmedAt) {
      confirmed++;
      if (s.revReturnedAt) conf.push((s.revConfirmedAt - s.revReturnedAt) / H);
    } else open++;
  }
  return {
    created: rev.length,
    picked,
    attempts,
    pickupSuccessPct: pct(triedPicked, picked + (attempts > 0 ? rev.filter((s) => !s.revPickedAt && (s.revAttempts ?? 0) > 0).length : 0)),
    pickupMedianH: quantile(pick, 0.5),
    backMedianH: quantile(back, 0.5),
    confirmMedianH: quantile(conf, 0.5),
    confirmed,
    open,
    canceled,
  };
}
