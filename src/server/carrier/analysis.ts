import { DateTime } from 'luxon';
import type {
  Bucket, CarrierAnalysis, CarrierKpis, CarrierOverview, Insight, ShipmentLine, ShipmentRecord, StoreAnalysis, TrendPoint, VisitStatus,
} from '../../shared/carrier.js';
import { normalizeCode } from '../lib/util.js';

export interface BranchInfo {
  name: string;
  region: string;
  supervisor: string;
}

export interface AnalysisInput {
  company: { id: number; key: string; name: string; nameAr: string; color: string };
  slaHours: number;
  shipments: ShipmentRecord[];
  branches: Map<string, BranchInfo>;
  /** The day analysed, yyyy-MM-dd in `timezone`. */
  reportDate: string;
  /** "Now" for the awaiting-pickup snapshot (normally the report time). */
  asOf: DateTime;
  timezone: string;
  /** Shipments created after this time of day are expected the next day ("HH:mm"). */
  cutoff: string;
  trendDays: number;
}

const H = 3_600_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const hours = (from: number, to: number) => round1((to - from) / H);
const mean = (xs: number[]) => (xs.length ? round1(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return round1(s[lo] + (s[hi] - s[lo]) * (pos - lo));
}
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** Was the shipment waiting for the driver at `t`? */
export function awaitingAt(s: ShipmentRecord, t: number): boolean {
  if (s.shipmentAt === null || s.shipmentAt > t) return false;
  if (s.pickedAt !== null && s.pickedAt <= t) return false;
  if (s.canceledAt !== null && s.canceledAt <= t) return false;
  return true;
}

interface DayStore {
  key: string;
  ready: ShipmentRecord[];
  collected: ShipmentRecord[];
  left: ShipmentRecord[];
  visit: VisitStatus;
  firstVisit: number | null;
  lastVisit: number | null;
}

/**
 * Pickup visits per store on one day.
 *  - When the driver collected something, the store should have handed over every shipment
 *    created before the driver's last pickup that day. Any of those still not collected was
 *    left behind: a partial collection (usually the shipment was not prepared by the store).
 *  - When nothing was collected, every shipment created before the cut-off time and not yet
 *    collected was ready: a missed pickup (the driver did not come).
 */
export function dayStores(shipments: ShipmentRecord[], dayStart: number, dayEnd: number, cutoffMs: number): Map<string, DayStore> {
  const byStore = new Map<string, ShipmentRecord[]>();
  for (const s of shipments) {
    if (s.shipmentAt === null) continue;
    const k = normalizeCode(s.branchCode) || '—';
    if (!byStore.has(k)) byStore.set(k, []);
    byStore.get(k)!.push(s);
  }
  const out = new Map<string, DayStore>();
  for (const [key, list] of byStore) {
    const collected = list.filter((s) => s.pickedAt !== null && s.pickedAt >= dayStart && s.pickedAt < dayEnd);
    const notBefore = (s: ShipmentRecord) => !(s.pickedAt !== null && s.pickedAt < dayStart);
    let ready: ShipmentRecord[];
    let firstVisit: number | null = null;
    let lastVisit: number | null = null;
    if (collected.length) {
      firstVisit = Math.min(...collected.map((s) => s.pickedAt!));
      lastVisit = Math.max(...collected.map((s) => s.pickedAt!));
      // A time taken from a later hub scan is not when the driver was at the store, so for
      // carriers without "pickedUp" events the cut-off time bounds what had to be ready.
      const real = collected.filter((s) => !s.pickedInferred).map((s) => s.pickedAt!);
      const bound = real.length ? Math.max(...real) : Math.min(lastVisit, cutoffMs);
      ready = list.filter(
        (s) => (s.shipmentAt! <= bound || collected.includes(s)) && notBefore(s) && !(s.canceledAt !== null && s.canceledAt <= lastVisit!),
      );
    } else {
      ready = list.filter((s) => s.shipmentAt! < cutoffMs && notBefore(s) && !(s.canceledAt !== null && s.canceledAt < dayEnd));
    }
    const left = ready.filter((s) => s.pickedAt === null || s.pickedAt >= dayEnd);
    const visit: VisitStatus = collected.length ? (left.length ? 'partial' : 'full') : ready.length ? 'missed' : 'none';
    if (visit === 'none' && !collected.length) continue;
    out.set(key, { key, ready, collected, left, visit, firstVisit, lastVisit });
  }
  return out;
}

const AGING: Array<[number, number, string, string]> = [
  [0, 6, '< 6h', 'أقل من 6 ساعات'],
  [6, 12, '6–12h', '6–12 ساعة'],
  [12, 24, '12–24h', '12–24 ساعة'],
  [24, 48, '1–2 days', 'يوم – يومان'],
  [48, 72, '2–3 days', '2–3 أيام'],
  [72, 168, '3–7 days', '3–7 أيام'],
  [168, Infinity, '> 7 days', 'أكثر من 7 أيام'],
];
const PICKUP: Array<[number, number, string, string]> = [
  [0, 6, '< 6h', 'أقل من 6 ساعات'],
  [6, 12, '6–12h', '6–12 ساعة'],
  [12, 24, '12–24h', '12–24 ساعة'],
  [24, 48, '24–48h', '24–48 ساعة'],
  [48, Infinity, '> 48h', 'أكثر من 48 ساعة'],
];
function buckets(values: number[], defs: Array<[number, number, string, string]>): Bucket[] {
  return defs.map(([lo, hi, label, labelAr]) => ({ label, labelAr, count: values.filter((v) => v >= lo && v < hi).length }));
}

export function gradeFor(score: number | null): string {
  if (score === null) return '—';
  return score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'E';
}

export function analyzeCarrier(input: AnalysisInput): CarrierAnalysis {
  const tz = input.timezone;
  const day = DateTime.fromISO(input.reportDate, { zone: tz }).startOf('day');
  const D0 = day.toMillis();
  const D1 = day.plus({ days: 1 }).toMillis();
  const [ch, cm] = input.cutoff.split(':').map(Number);
  const cutoffOf = (d: DateTime) => d.set({ hour: ch || 0, minute: cm || 0 }).toMillis();
  const now = input.asOf.toMillis();
  const sla = input.slaHours;
  const ships = input.shipments.filter((s) => s.shipmentAt !== null);
  const info = (code: string, fallback: string): BranchInfo => input.branches.get(normalizeCode(code)) ?? { name: fallback || code || '—', region: '', supervisor: '' };
  const fmt = (ms: number | null) => (ms === null ? null : DateTime.fromMillis(ms, { zone: tz }).toFormat('yyyy-MM-dd HH:mm'));

  const line = (s: ShipmentRecord): ShipmentLine => {
    const b = info(s.branchCode, s.branchName);
    const pickupHours = s.pickedAt !== null && s.shipmentAt !== null ? hours(s.shipmentAt, s.pickedAt) : null;
    const ageHours = s.shipmentAt !== null && awaitingAt(s, now) ? hours(s.shipmentAt, now) : null;
    return {
      orderId: s.orderId,
      shipmentNumber: s.shipmentNumber,
      branchCode: s.branchCode,
      branchName: b.name,
      region: b.region,
      status: s.status,
      orderAt: fmt(s.orderAt),
      shipmentAt: fmt(s.shipmentAt),
      pickedAt: fmt(s.pickedAt),
      deliveredAt: fmt(s.deliveredAt),
      ageHours,
      pickupHours,
      prepHours: s.assignedAt !== null && s.shipmentAt !== null && s.shipmentAt >= s.assignedAt ? hours(s.assignedAt, s.shipmentAt) : null,
      overdue: (ageHours ?? pickupHours ?? 0) > sla,
      inferred: s.pickedInferred,
      trackingUrl: s.trackingUrl,
      amount: s.amount,
      city: s.city,
    };
  };

  /* awaiting pickup right now */
  const awaitingShips = ships.filter((s) => awaitingAt(s, now));
  const awaiting = awaitingShips.map(line).sort((a, b) => (b.ageHours ?? 0) - (a.ageHours ?? 0));
  const ages = awaiting.map((a) => a.ageHours ?? 0);

  /* the analysed day */
  const stores = dayStores(ships, D0, D1, cutoffOf(day));
  const collectedShips = ships.filter((s) => s.pickedAt !== null && s.pickedAt >= D0 && s.pickedAt < D1);
  const collected = collectedShips.map(line).sort((a, b) => (a.pickedAt ?? '').localeCompare(b.pickedAt ?? ''));
  const pickupHrs = collected.map((c) => c.pickupHours).filter((h): h is number => h !== null && h >= 0);
  const createdDay = ships.filter((s) => s.shipmentAt! >= D0 && s.shipmentAt! < D1);
  const prepHrs = createdDay.map(line).map((l) => l.prepHours).filter((h): h is number => h !== null);
  const deliveredDay = ships.filter((s) => s.deliveredAt !== null && s.deliveredAt >= D0 && s.deliveredAt < D1);
  const deliveryHrs = deliveredDay.filter((s) => s.pickedAt !== null && s.deliveredAt! >= s.pickedAt).map((s) => hours(s.pickedAt!, s.deliveredAt!));

  /* store table: every store with something waiting now or activity on the day */
  const storeKeys = new Set<string>([...stores.keys(), ...awaitingShips.map((s) => normalizeCode(s.branchCode) || '—')]);
  const storeRows: StoreAnalysis[] = [...storeKeys].map((key) => {
    const d = stores.get(key);
    const sample = d?.ready[0] ?? d?.collected[0] ?? awaitingShips.find((s) => (normalizeCode(s.branchCode) || '—') === key)!;
    const b = info(sample.branchCode, sample.branchName);
    const waiting = awaitingShips.filter((s) => (normalizeCode(s.branchCode) || '—') === key);
    const waitHrs = waiting.map((s) => hours(s.shipmentAt!, now));
    const pk = (d?.collected ?? []).map((s) => hours(s.shipmentAt!, s.pickedAt!)).filter((h) => h >= 0);
    return {
      code: sample.branchCode,
      name: b.name,
      region: b.region,
      supervisor: b.supervisor,
      awaitingNow: waiting.length,
      overdueNow: waitHrs.filter((h) => h > sla).length,
      oldestHours: waitHrs.length ? Math.max(...waitHrs) : null,
      ready: d?.ready.length ?? 0,
      collected: d?.collected.length ?? 0,
      leftBehind: d?.left.length ?? 0,
      leftBehindIds: (d?.left ?? []).map((s) => s.orderId),
      visit: d?.visit ?? 'none',
      firstVisitAt: fmt(d?.firstVisit ?? null),
      lastVisitAt: fmt(d?.lastVisit ?? null),
      avgPickupHours: mean(pk),
    };
  });
  const order: Record<VisitStatus, number> = { partial: 0, missed: 1, full: 2, none: 3 };
  storeRows.sort((a, b) => order[a.visit] - order[b.visit] || b.leftBehind - a.leftBehind || b.awaitingNow - a.awaitingNow || a.code.localeCompare(b.code));

  const readyDay = [...stores.values()].reduce((s, d) => s + d.ready.length, 0);
  const leftDay = [...stores.values()].reduce((s, d) => s + d.left.length, 0);
  const collectionRate = pct(readyDay - leftDay, readyDay);
  const onTimePct = pct(pickupHrs.filter((h) => h <= sla).length, pickupHrs.length);
  const overdueNow = ages.filter((a) => a > sla).length;

  /* trend + baseline */
  const trend: TrendPoint[] = [];
  const baseRates: number[] = [];
  const basePickup: number[] = [];
  const baseCollected: number[] = [];
  for (let i = Math.max(1, input.trendDays) - 1; i >= 0; i--) {
    const d = day.minus({ days: i });
    const a = d.toMillis();
    const b = d.plus({ days: 1 }).toMillis();
    const col = ships.filter((s) => s.pickedAt !== null && s.pickedAt >= a && s.pickedAt < b);
    const ph = col.map((s) => hours(s.shipmentAt!, s.pickedAt!)).filter((h) => h >= 0);
    trend.push({
      date: d.toFormat('yyyy-MM-dd'),
      created: ships.filter((s) => s.shipmentAt! >= a && s.shipmentAt! < b).length,
      collected: col.length,
      avgPickupHours: mean(ph),
      awaitingEnd: ships.filter((s) => awaitingAt(s, Math.min(b, now))).length,
    });
    if (i > 0) {
      const ds = dayStores(ships, a, b, cutoffOf(d));
      const r = [...ds.values()].reduce((s, x) => s + x.ready.length, 0);
      const l = [...ds.values()].reduce((s, x) => s + x.left.length, 0);
      if (r) baseRates.push(((r - l) / r) * 100);
      basePickup.push(...ph);
      baseCollected.push(col.length);
    }
  }

  /* score: on-time pickups 40%, collection rate 40%, share of the backlog within target 20% */
  const parts: Array<[number | null, number]> = [
    [onTimePct, 0.4],
    [collectionRate, 0.4],
    [awaiting.length ? 100 - (overdueNow / awaiting.length) * 100 : null, 0.2],
  ];
  const used = parts.filter(([v]) => v !== null) as Array<[number, number]>;
  const score = used.length ? Math.round(used.reduce((s, [v, w]) => s + v * w, 0) / used.reduce((s, [, w]) => s + w, 0)) : null;

  const kpis: CarrierKpis = {
    awaitingNow: awaiting.length,
    overdueNow,
    oldestHours: ages.length ? Math.max(...ages) : null,
    avgAgeHours: mean(ages),
    createdDay: createdDay.length,
    collectedDay: collected.length,
    readyDay,
    collectionRate,
    avgPickupHours: mean(pickupHrs),
    medianPickupHours: quantile(pickupHrs, 0.5),
    p90PickupHours: quantile(pickupHrs, 0.9),
    onTimePct,
    avgPrepHours: mean(prepHrs),
    deliveredDay: deliveredDay.length,
    avgDeliveryHours: mean(deliveryHrs),
    storesAwaiting: new Set(awaitingShips.map((s) => normalizeCode(s.branchCode))).size,
    storesFull: [...stores.values()].filter((d) => d.visit === 'full').length,
    storesPartial: [...stores.values()].filter((d) => d.visit === 'partial').length,
    storesMissed: [...stores.values()].filter((d) => d.visit === 'missed').length,
    leftBehind: leftDay,
    score,
    grade: gradeFor(score),
  };
  const baseline = {
    avgPickupHours: mean(basePickup),
    collectionRate: baseRates.length ? round1(baseRates.reduce((s, x) => s + x, 0) / baseRates.length) : null,
    collectedPerDay: baseCollected.length ? round1(baseCollected.reduce((s, x) => s + x, 0) / baseCollected.length) : null,
  };

  return {
    company: { ...input.company, slaHours: sla },
    reportDate: input.reportDate,
    generatedAt: input.asOf.toISO()!,
    periodFrom: day.toISO()!,
    periodTo: day.plus({ days: 1 }).toISO()!,
    timezone: tz,
    kpis,
    baseline,
    aging: buckets(ages, AGING),
    pickupBuckets: buckets(pickupHrs, PICKUP),
    stores: storeRows,
    trend,
    awaiting,
    collected,
    insights: buildInsights(kpis, baseline, storeRows, awaiting, collected, sla, input.trendDays),
  };
}

const fmtH = (h: number | null) => (h === null ? '—' : h >= 48 ? `${round1(h / 24)}d` : `${round1(h)}h`);
const fmtHAr = (h: number | null) => (h === null ? '—' : h >= 48 ? `${round1(h / 24)} يوم` : `${round1(h)} ساعة`);

function buildInsights(
  k: CarrierKpis,
  base: CarrierAnalysis['baseline'],
  stores: StoreAnalysis[],
  awaiting: ShipmentLine[],
  collected: ShipmentLine[],
  sla: number,
  trendDays: number,
): Insight[] {
  const out: Insight[] = [];
  const list = (rows: StoreAnalysis[], n = 5) =>
    rows
      .slice(0, n)
      .map((s) => `${s.code} ${s.name} (${s.leftBehind})`)
      .join('، ') + (rows.length > n ? ` …+${rows.length - n}` : '');

  if (k.awaitingNow === 0) out.push({ tone: 'good', en: 'No shipment is waiting for pickup.', ar: 'لا توجد شحنات بانتظار الاستلام.' });
  else
    out.push({
      tone: k.overdueNow ? 'bad' : 'info',
      en: `${k.awaitingNow} shipments are waiting for pickup at ${k.storesAwaiting} stores; ${k.overdueNow} exceed the ${sla}h target.`,
      ar: `${k.awaitingNow} شحنة بانتظار الاستلام في ${k.storesAwaiting} فرع، منها ${k.overdueNow} تجاوزت المستهدف (${sla} ساعة).`,
    });
  if (awaiting[0] && (awaiting[0].ageHours ?? 0) > sla) {
    const a = awaiting[0];
    out.push({
      tone: 'bad',
      en: `Oldest waiting shipment: order ${a.orderId} at ${a.branchCode} ${a.branchName}, waiting ${fmtH(a.ageHours)}.`,
      ar: `أقدم شحنة منتظرة: الطلب ${a.orderId} في ${a.branchCode} ${a.branchName}، منذ ${fmtHAr(a.ageHours)}.`,
    });
  }
  const partial = stores.filter((s) => s.visit === 'partial');
  if (partial.length) {
    const left = partial.reduce((s, x) => s + x.leftBehind, 0);
    out.push({
      tone: 'warn',
      audience: 'internal',
      en: `Partial collection at ${partial.length} stores: the driver came but ${left} shipments were not handed over (not prepared by the store staff): ${list(partial)}.`,
      ar: `استلام جزئي في ${partial.length} فرع: حضر المندوب ولم تُسلَّم ${left} شحنة (لم تُجهّز من موظفي الفرع): ${list(partial)}.`,
    });
    out.push({
      tone: 'warn',
      audience: 'external',
      en: `${left} shipments at ${partial.length} stores were still waiting after the driver's last visit and need to be collected: ${list(partial)}.`,
      ar: `${left} شحنة في ${partial.length} فرع بقيت بعد آخر زيارة للمندوب وتحتاج إلى استلام: ${list(partial)}.`,
    });
  }
  const missed = stores.filter((s) => s.visit === 'missed');
  if (missed.length)
    out.push({
      tone: 'bad',
      en: `No pickup at ${missed.length} stores that had ${missed.reduce((s, x) => s + x.ready, 0)} ready shipments: ${list(missed)}.`,
      ar: `لم يتم الاستلام من ${missed.length} فرع لديها ${missed.reduce((s, x) => s + x.ready, 0)} شحنة جاهزة: ${list(missed)}.`,
    });
  if (k.avgPickupHours !== null && base.avgPickupHours) {
    const diff = Math.round(((k.avgPickupHours - base.avgPickupHours) / base.avgPickupHours) * 100);
    if (Math.abs(diff) >= 5)
      out.push({
        tone: diff < 0 ? 'good' : 'warn',
        en: `Average pickup time ${fmtH(k.avgPickupHours)} vs ${fmtH(base.avgPickupHours)} over the previous ${trendDays - 1} days (${diff < 0 ? `${-diff}% faster` : `${diff}% slower`}).`,
        ar: `متوسط مدة الاستلام ${fmtHAr(k.avgPickupHours)} مقابل ${fmtHAr(base.avgPickupHours)} خلال ${trendDays - 1} أيام سابقة (${diff < 0 ? `أسرع بنسبة ${-diff}%` : `أبطأ بنسبة ${diff}%`}).`,
      });
  }
  if (k.collectionRate !== null && base.collectionRate !== null && Math.abs(k.collectionRate - base.collectionRate) >= 5)
    out.push({
      tone: k.collectionRate > base.collectionRate ? 'good' : 'warn',
      en: `Collection rate ${k.collectionRate}% vs ${base.collectionRate}% average.`,
      ar: `نسبة الاستلام ${k.collectionRate}% مقابل متوسط ${base.collectionRate}%.`,
    });
  if (k.onTimePct !== null)
    out.push({
      tone: k.onTimePct >= 90 ? 'good' : k.onTimePct >= 70 ? 'info' : 'warn',
      en: `${k.onTimePct}% of yesterday's pickups were within the ${sla}h target (median ${fmtH(k.medianPickupHours)}, 90% within ${fmtH(k.p90PickupHours)}).`,
      ar: `${k.onTimePct}% من استلامات الأمس تمت ضمن المستهدف ${sla} ساعة (الوسيط ${fmtHAr(k.medianPickupHours)}، و90% خلال ${fmtHAr(k.p90PickupHours)}).`,
    });
  if (k.avgPrepHours !== null)
    out.push({
      tone: k.avgPrepHours > 12 ? 'warn' : 'info',
      audience: 'internal',
      en: `Stores took ${fmtH(k.avgPrepHours)} on average from order assignment to shipment creation.`,
      ar: `استغرقت الفروع في المتوسط ${fmtHAr(k.avgPrepHours)} من إسناد الطلب حتى إنشاء الشحنة.`,
    });
  const byRegion = new Map<string, number>();
  for (const a of awaiting) if (a.region) byRegion.set(a.region, (byRegion.get(a.region) ?? 0) + 1);
  const topRegion = [...byRegion.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topRegion && byRegion.size > 1)
    out.push({
      tone: 'info',
      en: `Most waiting shipments are in ${topRegion[0]} (${topRegion[1]} of ${k.awaitingNow}).`,
      ar: `أكثر الشحنات المنتظرة في ${topRegion[0]} (${topRegion[1]} من ${k.awaitingNow}).`,
    });
  const inferred = collected.filter((c) => c.inferred).length;
  if (collected.length && inferred / collected.length >= 0.3)
    out.push({
      tone: 'info',
      en: `${inferred} of ${collected.length} pickup times come from the carrier's first hub scan because it sends no "picked up" event.`,
      ar: `${inferred} من ${collected.length} أوقات استلام مأخوذة من أول مسح في مستودع الناقل لأنه لا يرسل حالة "تم الاستلام".`,
    });
  return out;
}

export function buildOverview(reportDate: string, generatedAt: string, list: CarrierAnalysis[]): CarrierOverview {
  const companies = list.map((a) => ({ id: a.company.id, name: a.company.name, nameAr: a.company.nameAr, color: a.company.color, kpis: a.kpis }));
  const sum = (f: (k: CarrierKpis) => number) => companies.reduce((s, c) => s + f(c.kpis), 0);
  return {
    reportDate,
    generatedAt,
    companies,
    totals: {
      awaitingNow: sum((k) => k.awaitingNow),
      overdueNow: sum((k) => k.overdueNow),
      collectedDay: sum((k) => k.collectedDay),
      createdDay: sum((k) => k.createdDay),
      storesPartial: sum((k) => k.storesPartial),
      storesMissed: sum((k) => k.storesMissed),
    },
  };
}

/**
 * Add "today vs previous report" figures: each store's waiting count in the previous report
 * (one day earlier) and whether it improved. Stores that were waiting before and are clear now
 * are added so the improvement shows.
 */
export function attachPrevious(cur: CarrierAnalysis, prev: CarrierAnalysis, shipments: ShipmentRecord[] = []): CarrierAnalysis {
  const prevBy = new Map(prev.stores.map((s) => [normalizeCode(s.code), s]));
  const seen = new Set<string>();
  for (const s of cur.stores) {
    const key = normalizeCode(s.code);
    seen.add(key);
    const p = prevBy.get(key);
    s.prevAwaiting = p?.awaitingNow ?? 0;
    s.prevLeftBehind = p?.leftBehind ?? 0;
    s.change = changeOf(s.awaitingNow, s.prevAwaiting);
  }
  for (const [key, p] of prevBy) {
    if (seen.has(key) || !p.awaitingNow) continue;
    cur.stores.push({
      ...p,
      awaitingNow: 0, overdueNow: 0, oldestHours: null, ready: 0, collected: 0, leftBehind: 0, leftBehindIds: [], visit: 'none',
      firstVisitAt: null, lastVisitAt: null, avgPickupHours: null, prevAwaiting: p.awaitingNow, prevLeftBehind: p.leftBehind, change: 'better',
    });
  }
  cur.previous = { reportDate: prev.reportDate, kpis: prev.kpis };

  // Each shipment: new / still waiting / over target, plus those collected since the previous report.
  const prevIds = new Set(prev.awaiting.map((l) => l.orderId));
  const curIds = new Set(cur.awaiting.map((l) => l.orderId));
  for (const l of cur.awaiting) l.compare = l.overdue ? 'overdue' : prevIds.has(l.orderId) ? 'waiting' : 'new';
  const byId = new Map(shipments.map((s) => [s.orderId, s]));
  const fmt = (ms: number | null) => (ms === null ? null : DateTime.fromMillis(ms, { zone: cur.timezone }).toFormat('yyyy-MM-dd HH:mm'));
  const gone: ShipmentLine[] = prev.awaiting
    .filter((l) => !curIds.has(l.orderId))
    .map((l) => {
      const s = byId.get(l.orderId);
      const picked = s?.pickedAt ?? null;
      return {
        ...l,
        status: s?.status ?? l.status,
        pickedAt: fmt(picked),
        deliveredAt: fmt(s?.deliveredAt ?? null),
        pickupHours: picked !== null && s?.shipmentAt != null ? Math.round(((picked - s.shipmentAt) / H) * 10) / 10 : null,
        ageHours: null,
        overdue: false,
        compare: 'collected' as const,
      };
    });
  const rank = { overdue: 0, waiting: 1, new: 2, collected: 3 };
  cur.changes = [...cur.awaiting, ...gone].sort((a, b) => rank[a.compare!] - rank[b.compare!] || (b.ageHours ?? 0) - (a.ageHours ?? 0));
  const d = cur.kpis.awaitingNow - prev.kpis.awaitingNow;
  if (prev.kpis.awaitingNow || cur.kpis.awaitingNow)
    cur.insights.splice(1, 0, {
      tone: d < 0 ? 'good' : d === 0 ? 'info' : 'bad',
      en: `Waiting shipments: ${cur.kpis.awaitingNow} now vs ${prev.kpis.awaitingNow} in the previous report (${d > 0 ? '+' : ''}${d}).`,
      ar: `الشحنات المنتظرة: ${cur.kpis.awaitingNow} الآن مقابل ${prev.kpis.awaitingNow} في التقرير السابق (${d > 0 ? '+' : ''}${d}).`,
    });
  return cur;
}

export function changeOf(now: number, before: number | null | undefined): 'better' | 'same' | 'worse' | null {
  const b = before ?? 0;
  if (!now && !b) return null;
  return now < b ? 'better' : now === b ? 'same' : 'worse';
}
