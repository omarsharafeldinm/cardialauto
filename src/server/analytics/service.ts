import { DateTime } from 'luxon';
import type { AppContext } from '../context.js';
import type { CarrierService } from '../carrier/service.js';
import { HttpError } from '../services/users.js';
import { normalizeCode } from '../lib/util.js';
import {
  STAGES, type AnalyticsFilter, type AreasData, type Base, type DeliveryData, type DemandData, type LocationPickup, type OverviewData, type PickupsData,
  type RatingsData, type ReturnRow, type ReturnsData, type ShipmentDetail, type ShipmentLite, type MonthlyData,
  ShipmentsData, type Stage, type StoresData, type StuckData,
  type SupervisorsData, type Targets, type WarehouseData,
} from '../../shared/analytics.js';
import { FAIL_REASONS, type DeliveryCompany, type ShipmentRecord } from '../../shared/carrier.js';
import {
  H, areaRows, companyIndex, companyRating, daily, groupScores, isOpen, lite, locationPickup, metrics, overviewInsights, pct, quantile, rankRatings, refOf,
  returnStats, stageOf, startOf, storeScores, sumVisits, visitsByLocation, type BranchMeta, type Ctx,
} from './engine.js';

interface Loaded {
  ctx: Ctx;
  companyOf: (s: ShipmentRecord) => DeliveryCompany | null;
  /** Shipments created inside the period (after the filters). */
  cohort: ShipmentRecord[];
  /** Every open shipment now (after the filters). */
  openNow: ShipmentRecord[];
  companies: DeliveryCompany[];
  base: Base;
  isWarehouse: (code: string) => boolean;
}

const DAY = 86_400_000;

/** Analytics over the stored OTO shipments. One method per screen. */
export class AnalyticsService {
  constructor(
    private ctx: AppContext,
    private carriers: CarrierService,
  ) {}

  /* ------------------------------------------------------------ loading */

  filter(q: Record<string, unknown>): AnalyticsFilter {
    const tz = this.ctx.settings.get('general.timezone');
    const today = DateTime.now().setZone(tz).startOf('day');
    const day = (v: unknown, d: DateTime) => {
      const x = typeof v === 'string' && v ? DateTime.fromISO(v, { zone: tz }) : d;
      if (!x.isValid) throw new HttpError(400, 'Invalid date, expected yyyy-MM-dd');
      return x;
    };
    let from = day(q.from, today.minus({ days: 6 }));
    let to = day(q.to, today);
    if (to < from) [from, to] = [to, from];
    if (to.diff(from, 'days').days > 120) from = to.minus({ days: 120 });
    const ids = String(q.companyIds ?? q.companies ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    return { from: from.toFormat('yyyy-MM-dd'), to: to.toFormat('yyyy-MM-dd'), companyIds: ids.length ? ids : undefined, region: str(q.region), supervisor: str(q.supervisor), branch: str(q.branch), city: str(q.city) };
  }

  targets(): Targets {
    const s = this.ctx.settings.all();
    return {
      pickupHours: s['carrier.slaHours'],
      deliveryHours: s['analytics.deliveryTargetHours'],
      stuckHours: s['analytics.stuckHours'],
      prepHours: s['analytics.prepTargetHours'],
      minVolume: s['analytics.minVolume'],
    };
  }

  branchMeta(): Map<string, BranchMeta> {
    return this.carriers.branchInfo(this.ctx.settings.get('general.defaultLanguage') === 'en' ? 'en' : 'ar');
  }

  load(f: AnalyticsFilter, extraDaysBack = 0): Loaded {
    const s = this.ctx.settings.all();
    const tz = s['general.timezone'];
    const fromMs = DateTime.fromISO(f.from, { zone: tz }).startOf('day').toMillis();
    const toMs = DateTime.fromISO(f.to, { zone: tz }).endOf('day').toMillis();
    // Companies the admin hid (switched off) are left out of every report, shipments included.
    const everyCompany = this.carriers.companies.list();
    const companies = everyCompany.filter((c) => c.active);
    const anyCompanyOf = companyIndex(everyCompany);
    const companyOf = companyIndex(companies);
    const branches = this.branchMeta();
    const targets = this.targets();
    const ctx: Ctx = {
      tz,
      now: Date.now(),
      fromMs,
      toMs,
      companies,
      branches,
      targets,
      slaOf: (id) => (id === null ? targets.pickupHours : (companies.find((c) => c.id === id)?.slaHours ?? targets.pickupHours)),
      awaiting: new Set(s['carrier.awaitingStatuses']),
      canceled: new Set(s['carrier.canceledStatuses']),
      cutoff: s['carrier.cutoff'],
    };
    const keep = (x: ShipmentRecord) => {
      if (anyCompanyOf(x)?.active === false) return false;
      const c = companyOf(x);
      if (f.companyIds && (!c || !f.companyIds.includes(c.id))) return false;
      if (f.branch && normalizeCode(x.branchCode) !== normalizeCode(f.branch)) return false;
      if (f.city && x.city.trim().toLowerCase() !== f.city.toLowerCase()) return false;
      if (f.region || f.supervisor) {
        const b = branches.get(normalizeCode(x.branchCode));
        if (f.region && b?.region !== f.region) return false;
        if (f.supervisor && b?.supervisor !== f.supervisor) return false;
      }
      return true;
    };
    const all = this.carriers.shipments.range(fromMs - extraDaysBack * DAY, toMs).filter(keep);
    const cohort = all.filter((x) => {
      const t = startOf(x);
      return t !== null && t >= fromMs && t <= toMs;
    });
    const openNow = all.filter((x) => isOpen(stageOf(x, ctx)));
    const isWarehouse = (code: string) => !branches.has(normalizeCode(code));
    return {
      ctx,
      companyOf,
      cohort,
      openNow,
      companies,
      isWarehouse,
      base: { filter: f, generatedAt: new Date().toISOString(), companies: companies.map(refOf), targets },
      ...{ all },
    } as Loaded & { all: ShipmentRecord[] };
  }

  private byCompany(list: ShipmentRecord[], L: Loaded): Map<number, ShipmentRecord[]> {
    const out = new Map<number, ShipmentRecord[]>();
    for (const s of list) {
      const c = L.companyOf(s);
      if (!c) continue;
      (out.get(c.id) ?? out.set(c.id, []).get(c.id)!).push(s);
    }
    return out;
  }

  private stages(list: ShipmentRecord[], L: Loaded): { stage: Stage; count: number }[] {
    const n = new Map<Stage, number>();
    for (const s of list) n.set(stageOf(s, L.ctx), (n.get(stageOf(s, L.ctx)) ?? 0) + 1);
    return STAGES.filter((s) => n.get(s.id)).map((s) => ({ stage: s.id, count: n.get(s.id)! }));
  }

  /* ------------------------------------------------------------ screens */

  ratings(f: AnalyticsFilter, weeks = 8): RatingsData {
    const L = this.load(f, weeks * 7);
    const weights = this.ctx.settings.get('analytics.ratingWeights');
    const all = (L as Loaded & { all: ShipmentRecord[] }).all;
    const groups = this.byCompany(L.cohort, L);
    const allBy = this.byCompany(all, L);
    const end = DateTime.fromMillis(L.ctx.toMs, { zone: L.ctx.tz });
    const ratings = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const weekly = Array.from({ length: weeks }, (_, i) => {
          const wEnd = end.minus({ weeks: weeks - 1 - i });
          const wStart = wEnd.minus({ days: 7 });
          const list = (allBy.get(c.id) ?? []).filter((s) => {
            const t = startOf(s);
            return t !== null && t > wStart.toMillis() && t <= wEnd.toMillis();
          });
          const r = companyRating(c, metrics(list, L.ctx, L.companyOf), L.ctx, weights);
          return { week: wEnd.toFormat('yyyy-MM-dd'), score: r.score };
        });
        return companyRating(c, metrics(groups.get(c.id)!, L.ctx, L.companyOf), L.ctx, weights, weekly);
      });
    return { ...L.base, weights, ratings: rankRatings(ratings) };
  }

  overview(f: AnalyticsFilter): OverviewData {
    const L = this.load(f);
    const weights = this.ctx.settings.get('analytics.ratingWeights');
    const groups = this.byCompany(L.cohort, L);
    const rows = rankRatings(L.companies.filter((c) => groups.has(c.id)).map((c) => companyRating(c, metrics(groups.get(c.id)!, L.ctx, L.companyOf), L.ctx, weights))).map((rating) => ({
      company: rating.company,
      metrics: metrics(groups.get(rating.company.id)!, L.ctx, L.companyOf),
      rating,
    }));
    const totals = metrics(L.cohort, L.ctx, L.companyOf);
    totals.stuck = L.openNow.filter((s) => s.statusAt && L.ctx.now - s.statusAt > L.ctx.targets.stuckHours * H).length;
    const stores = storeScores(L.cohort.filter((s) => !L.isWarehouse(s.branchCode)), L.openNow.filter((s) => !L.isWarehouse(s.branchCode)), L.ctx, L.companyOf);
    const scored = stores.filter((s) => s.score !== null);
    return {
      ...L.base,
      totals,
      rows,
      daily: daily(L.cohort, L.ctx),
      insights: overviewInsights(rows, totals, stores),
      topStores: scored.slice(0, 5),
      bottomStores: [...scored].reverse().slice(0, 5),
      stages: this.stages(L.openNow, L),
      orders: L.cohort.length,
    };
  }

  delivery(f: AnalyticsFilter): DeliveryData {
    const L = this.load(f);
    const defs: [number, number, string, string][] = [
      [0, 24, '< 1 day', 'أقل من يوم'],
      [24, 48, '1–2 days', '1–2 يوم'],
      [48, 72, '2–3 days', '2–3 أيام'],
      [72, 120, '3–5 days', '3–5 أيام'],
      [120, Infinity, '> 5 days', 'أكثر من 5 أيام'],
    ];
    const groups = this.byCompany(L.cohort, L);
    const rows = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const list = groups.get(c.id)!;
        const hours = list.filter((s) => s.deliveredAt && s.shipmentAt).map((s) => (s.deliveredAt! - s.shipmentAt!) / H);
        return { company: refOf(c), metrics: metrics(list, L.ctx, L.companyOf), buckets: defs.map(([a, b, en]) => ({ label: en, count: hours.filter((h) => h >= a && h < b).length })) };
      })
      .sort((a, b) => b.metrics.shipments - a.metrics.shipments);
    // Median creation→delivery hours of shipments delivered each day, per company.
    const days = new Map<string, Map<number, number[]>>();
    for (let d = DateTime.fromMillis(L.ctx.fromMs, { zone: L.ctx.tz }); d.toMillis() <= L.ctx.toMs; d = d.plus({ days: 1 })) days.set(d.toFormat('yyyy-MM-dd'), new Map());
    for (const s of L.cohort) {
      const c = L.companyOf(s);
      if (!c || !s.deliveredAt || !s.shipmentAt) continue;
      const m = days.get(DateTime.fromMillis(s.deliveredAt, { zone: L.ctx.tz }).toFormat('yyyy-MM-dd'));
      if (!m) continue;
      (m.get(c.id) ?? m.set(c.id, []).get(c.id)!).push((s.deliveredAt - s.shipmentAt) / H);
    }
    const dailyRows = [...days.entries()].map(([date, m]) => ({ date, values: Object.fromEntries(rows.map((r) => [r.company.id, quantile(m.get(r.company.id) ?? [], 0.5)])) }));
    return { ...L.base, rows, daily: dailyRows, bucketLabels: defs.map(([, , en, ar]) => ({ en, ar })) };
  }

  returns(f: AnalyticsFilter): ReturnsData {
    const L = this.load(f);
    const groups = this.byCompany(L.cohort, L);
    const reasons = new Map<string, { count: number; byCompany: Record<number, number> }>();
    for (const s of L.cohort) {
      if (!s.deliveryAttempts || !s.failReason) continue;
      const r = reasons.get(s.failReason) ?? { count: 0, byCompany: {} };
      r.count += s.deliveryAttempts;
      const c = L.companyOf(s);
      if (c) r.byCompany[c.id] = (r.byCompany[c.id] ?? 0) + s.deliveryAttempts;
      reasons.set(s.failReason, r);
    }
    const rows = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const list = groups.get(c.id)!;
        const m = metrics(list, L.ctx, L.companyOf);
        const top = FAIL_REASONS.map((r) => ({ id: r.id, n: list.filter((s) => s.failReason === r.id).length })).sort((a, b) => b.n - a.n)[0];
        return { company: refOf(c), metrics: m, attemptsPerShipment: m.attempted ? Math.round((m.failedAttempts / m.attempted) * 100) / 100 : null, topReason: top && top.n ? top.id : '' };
      })
      .sort((a, b) => b.metrics.shipments - a.metrics.shipments);
    const storeMap = new Map<string, ReturnsData['stores'][number]>();
    const cityMap = new Map<string, ReturnsData['cities'][number]>();
    for (const s of L.cohort) {
      if (s.canceledAt) continue;
      if (s.branchCode) {
        const k = normalizeCode(s.branchCode);
        const b = L.ctx.branches.get(k);
        const x = storeMap.get(k) ?? { code: s.branchCode, name: b?.name || s.branchName, region: b?.region ?? '', shipments: 0, rto: 0, reverse: 0, failed: 0, rtoPct: null, reversePct: null };
        x.shipments++;
        if (s.rtoAt) x.rto++;
        if (s.reverseAt) x.reverse++;
        if (s.deliveryAttempts) x.failed++;
        storeMap.set(k, x);
      }
      const city = s.city.trim();
      if (city) {
        const x = cityMap.get(city) ?? { city, shipments: 0, failed: 0, rto: 0, rtoPct: null, failPct: null };
        x.shipments++;
        if (s.deliveryAttempts) x.failed++;
        if (s.rtoAt) x.rto++;
        cityMap.set(city, x);
      }
    }
    const stores = [...storeMap.values()].map((x) => ({ ...x, rtoPct: pct(x.rto, x.shipments), reversePct: pct(x.reverse, x.shipments) })).sort((a, b) => b.rto + b.reverse - (a.rto + a.reverse)).slice(0, 50);
    const cities = [...cityMap.values()].filter((x) => x.shipments >= 5).map((x) => ({ ...x, rtoPct: pct(x.rto, x.shipments), failPct: pct(x.failed, x.shipments) })).sort((a, b) => (b.failPct ?? 0) - (a.failPct ?? 0)).slice(0, 40);
    const repeated = L.cohort
      .filter((s) => (s.deliveryAttempts ?? 0) >= 2 && isOpen(stageOf(s, L.ctx)))
      .map((s) => lite(s, L.ctx, L.companyOf))
      .sort((a, b) => b.attempts - a.attempts)
      .slice(0, 200);
    return {
      ...L.base,
      totals: metrics(L.cohort, L.ctx, L.companyOf),
      reasons: [...reasons.entries()].map(([reason, r]) => ({ reason, ...r })).sort((a, b) => b.count - a.count),
      rows,
      stores,
      cities,
      repeated,
    };
  }

  stuck(f: AnalyticsFilter): StuckData {
    // Stuck shipments are a "now" view: every open shipment, whatever the period.
    const L = this.load({ ...f, from: DateTime.fromISO(f.to).minus({ days: 45 }).toFormat('yyyy-MM-dd') });
    const lim = L.ctx.targets.stuckHours * H;
    const stuck = L.openNow.filter((s) => s.statusAt && L.ctx.now - s.statusAt > lim);
    const groups = this.byCompany(stuck, L);
    const rows = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const list = groups.get(c.id)!;
        const byStage: Partial<Record<Stage, number>> = {};
        for (const s of list) byStage[stageOf(s, L.ctx)] = (byStage[stageOf(s, L.ctx)] ?? 0) + 1;
        const oldest = Math.max(...list.map((s) => L.ctx.now - s.statusAt!));
        return { company: refOf(c), total: list.length, byStage, oldestH: Math.round((oldest / H) * 10) / 10 };
      })
      .sort((a, b) => b.total - a.total);
    return {
      ...L.base,
      filter: f,
      stages: this.stages(stuck, L),
      rows,
      list: stuck.map((s) => lite(s, L.ctx, L.companyOf)).sort((a, b) => (b.hoursSinceUpdate ?? 0) - (a.hoursSinceUpdate ?? 0)).slice(0, 500),
    };
  }

  stores(f: AnalyticsFilter): StoresData {
    const L = this.load(f);
    return { ...L.base, stores: storeScores(L.cohort.filter((s) => !L.isWarehouse(s.branchCode)), L.openNow.filter((s) => !L.isWarehouse(s.branchCode)), L.ctx, L.companyOf) };
  }

  supervisors(f: AnalyticsFilter): SupervisorsData {
    const st = this.stores(f);
    return { ...st, supervisors: groupScores(st.stores, 'supervisor'), regions: groupScores(st.stores, 'region') };
  }

  areas(f: AnalyticsFilter): AreasData {
    const L = this.load(f);
    return {
      ...L.base,
      cities: areaRows(L.cohort, (s) => s.city, L.ctx, L.companyOf),
      regions: areaRows(L.cohort, (s) => L.ctx.branches.get(normalizeCode(s.branchCode))?.region ?? '', L.ctx, L.companyOf, 10, 20),
    };
  }

  demand(f: AnalyticsFilter): DemandData {
    const L = this.load(f);
    const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    const days = new Map<string, { date: string; orders: number; amount: number }>();
    for (let d = DateTime.fromMillis(L.ctx.fromMs, { zone: L.ctx.tz }); d.toMillis() <= L.ctx.toMs; d = d.plus({ days: 1 })) days.set(d.toFormat('yyyy-MM-dd'), { date: d.toFormat('yyyy-MM-dd'), orders: 0, amount: 0 });
    const count = (m: Map<string, number>, k: string) => k && m.set(k, (m.get(k) ?? 0) + 1);
    const city = new Map<string, number>();
    const store = new Map<string, number>();
    const service = new Map<string, number>();
    const comp = new Map<number, number>();
    let amount = 0;
    let packages = 0;
    const orders = L.cohort.filter((s) => s.orderAt);
    for (const s of orders) {
      const t = DateTime.fromMillis(s.orderAt!, { zone: L.ctx.tz });
      heat[t.weekday % 7][t.hour]++;
      const d = days.get(t.toFormat('yyyy-MM-dd'));
      if (d) {
        d.orders++;
        d.amount += s.amount;
      }
      amount += s.amount;
      packages += s.packages;
      count(city, s.city.trim());
      count(store, s.branchCode);
      count(service, s.serviceType || '—');
      const c = L.companyOf(s);
      if (c) comp.set(c.id, (comp.get(c.id) ?? 0) + 1);
    }
    const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    const hourTotals = Array.from({ length: 24 }, (_, h) => heat.reduce((a, row) => a + row[h], 0));
    const dayTotals = heat.map((row) => row.reduce((a, b) => a + b, 0));
    return {
      ...L.base,
      orders: orders.length,
      amount: Math.round(amount),
      avgOrderValue: orders.length ? Math.round(amount / orders.length) : null,
      avgPackages: orders.length ? Math.round((packages / orders.length) * 10) / 10 : null,
      heat,
      daily: [...days.values()].map((d) => ({ ...d, amount: Math.round(d.amount) })),
      byCity: top(city, 20).map(([name, c]) => ({ name, count: c })),
      byStore: top(store, 20).map(([code, c]) => ({ code, name: L.ctx.branches.get(normalizeCode(code))?.name || code, count: c })),
      byService: top(service, 10).map(([name, c]) => ({ name, count: c })),
      byCompany: [...comp.entries()].sort((a, b) => b[1] - a[1]).map(([companyId, c]) => ({ companyId, count: c })),
      peakHour: orders.length ? hourTotals.indexOf(Math.max(...hourTotals)) : null,
      peakDay: orders.length ? dayTotals.indexOf(Math.max(...dayTotals)) : null,
    };
  }

  warehouse(f: AnalyticsFilter): WarehouseData {
    const L = this.load(f);
    const wh = L.cohort.filter((s) => L.isWarehouse(s.branchCode) && s.branchCode);
    const whOpen = L.openNow.filter((s) => L.isWarehouse(s.branchCode) && s.branchCode);
    const visits = visitsByLocation(wh, L.ctx, L.companyOf);
    const codes = [...new Set(wh.map((s) => s.branchCode))];
    const locations = codes
      .map((code) => {
        const list = wh.filter((s) => s.branchCode === code);
        const prep = list.filter((s) => s.shipmentAt && (s.whAssignedAt ?? s.assignedAt)).map((s) => (s.shipmentAt! - (s.whAssignedAt ?? s.assignedAt)!) / H).filter((h) => h >= 0);
        const lp = locationPickup(code, list.find((s) => s.branchName)?.branchName || code, 'warehouse', list, whOpen.filter((s) => s.branchCode === code), L.ctx, L.companyOf, sumVisits([code], visits));
        const m = metrics(list, L.ctx, L.companyOf);
        return {
          ...lp,
          orders: list.length,
          prepMedianH: quantile(prep, 0.5),
          holds: list.reduce((a, s) => a + (s.whHolds ?? 0), 0),
          splits: list.filter((s) => (s.splits ?? 0) > 0).length,
          transfers: list.filter((s) => s.transferAt).length,
          delivered: m.delivered,
          deliveryMedianH: m.deliveryMedianH,
        };
      })
      .sort((a, b) => b.orders - a.orders);
    const groups = this.byCompany(wh, L);
    const rows = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const m = metrics(groups.get(c.id)!, L.ctx, L.companyOf);
        return { company: refOf(c), shipments: m.shipments, pickupMedianH: m.pickupMedianH, pickupOnTimePct: m.pickupOnTimePct, waitingNow: whOpen.filter((s) => L.companyOf(s)?.id === c.id && stageOf(s, L.ctx) === 'awaitingPickup').length };
      })
      .sort((a, b) => b.shipments - a.shipments);
    const days = new Map<string, { date: string; orders: number; shipped: number; picked: number }>();
    for (let d = DateTime.fromMillis(L.ctx.fromMs, { zone: L.ctx.tz }); d.toMillis() <= L.ctx.toMs; d = d.plus({ days: 1 })) days.set(d.toFormat('yyyy-MM-dd'), { date: d.toFormat('yyyy-MM-dd'), orders: 0, shipped: 0, picked: 0 });
    const bump = (t: number | null | undefined, k: 'orders' | 'shipped' | 'picked') => {
      if (!t) return;
      const d = days.get(DateTime.fromMillis(t, { zone: L.ctx.tz }).toFormat('yyyy-MM-dd'));
      if (d) d[k]++;
    };
    for (const s of wh) {
      bump(s.whAssignedAt ?? s.orderAt, 'orders');
      bump(s.shipmentAt, 'shipped');
      bump(s.pickedAt, 'picked');
    }
    const prepAll = wh.filter((s) => s.shipmentAt && (s.whAssignedAt ?? s.assignedAt)).map((s) => (s.shipmentAt! - (s.whAssignedAt ?? s.assignedAt)!) / H).filter((h) => h >= 0);
    const whM = metrics(wh, L.ctx, L.companyOf);
    return {
      ...L.base,
      totals: {
        orders: wh.length,
        shipments: whM.shipments,
        sentToWarehouse: L.cohort.filter((s) => s.whAssignedAt).length,
        fromStores: L.cohort.filter((s) => s.whAssignedAt && !L.isWarehouse(s.branchCode)).length,
        splits: L.cohort.filter((s) => (s.splits ?? 0) > 0).length,
        holds: L.cohort.filter((s) => (s.whHolds ?? 0) > 0).length,
        notAvailable: L.cohort.filter((s) => (s.notAvailableWh ?? 0) > 0).length,
        transfers: L.cohort.filter((s) => s.transferAt).length,
        prepMedianH: quantile(prepAll, 0.5),
        pickupMedianH: whM.pickupMedianH,
        waitingNow: whOpen.filter((s) => stageOf(s, L.ctx) === 'awaitingPickup').length,
      },
      locations,
      rows,
      daily: [...days.values()],
      held: L.cohort
        .filter((s) => ((s.whHolds ?? 0) > 0 || (s.notAvailableWh ?? 0) > 0) && !s.deliveredAt && !s.canceledAt)
        .map((s) => lite(s, L.ctx, L.companyOf))
        .slice(0, 200),
    };
  }

  pickups(f: AnalyticsFilter): PickupsData {
    const L = this.load(f);
    const visits = visitsByLocation(L.cohort, L.ctx, L.companyOf);
    const isWh = (s: ShipmentRecord) => !!s.branchCode && L.isWarehouse(s.branchCode);
    const codesOf = (list: ShipmentRecord[]) => [...new Set(list.map((s) => s.branchCode).filter(Boolean))];
    const side = (list: ShipmentRecord[], open: ShipmentRecord[], kind: 'store' | 'warehouse', name: string): LocationPickup =>
      locationPickup(kind, name, kind, list, open, L.ctx, L.companyOf, sumVisits(codesOf(list), visits));
    const st = L.cohort.filter((s) => !isWh(s));
    const wh = L.cohort.filter(isWh);
    const oSt = L.openNow.filter((s) => !isWh(s));
    const oWh = L.openNow.filter(isWh);
    const groups = this.byCompany(L.cohort, L);
    const carrierRows = L.companies
      .filter((c) => groups.has(c.id))
      .map((c) => {
        const mine = (x: ShipmentRecord) => L.companyOf(x)?.id === c.id;
        return { company: refOf(c), stores: side(st.filter(mine), oSt.filter(mine), 'store', 'Stores'), warehouses: side(wh.filter(mine), oWh.filter(mine), 'warehouse', 'Warehouse') };
      })
      .sort((a, b) => b.stores.shipments + b.warehouses.shipments - (a.stores.shipments + a.warehouses.shipments));

    // Customer returns: every return created in the period.
    const revAll = (L as Loaded & { all: ShipmentRecord[] }).all.filter((s) => s.reverseAt && s.reverseAt >= L.ctx.fromMs && s.reverseAt <= L.ctx.toMs);
    const revBy = this.byCompany(revAll, L);
    const retRows: ReturnRow[] = L.companies.filter((c) => revBy.has(c.id)).map((c) => ({ company: refOf(c), ...returnStats(revBy.get(c.id)!) })).sort((a, b) => b.created - a.created);
    const storeRet = new Map<string, PickupsData['returns']['stores'][number] & { hours: number[] }>();
    for (const s of revAll) {
      if (!s.branchCode) continue;
      const k = normalizeCode(s.branchCode);
      const x = storeRet.get(k) ?? { code: s.branchCode, name: L.ctx.branches.get(k)?.name || s.branchName, returned: 0, confirmed: 0, waitingConfirm: 0, confirmMedianH: null, hours: [] };
      if (s.revReturnedAt) {
        x.returned++;
        if (s.revConfirmedAt) {
          x.confirmed++;
          x.hours.push((s.revConfirmedAt - s.revReturnedAt) / H);
        } else x.waitingConfirm++;
      }
      storeRet.set(k, x);
    }
    const waiting = revAll.filter((s) => !s.revPickedAt && !s.revCanceled && !s.revConfirmedAt).map((s) => lite(s, L.ctx, L.companyOf));
    for (const w of waiting) {
      const s = revAll.find((x) => x.orderId === w.orderId)!;
      w.ageHours = Math.round(((L.ctx.now - s.reverseAt!) / H) * 10) / 10;
      w.attempts = s.revAttempts ?? 0;
    }

    // Customer collection at the store (click & collect).
    const cc = L.cohort.filter((s) => s.clickCollect);
    const ccStores = new Map<string, { code: string; name: string; orders: number; collected: number; waiting: number }>();
    for (const s of cc) {
      const k = normalizeCode(s.branchCode);
      const x = ccStores.get(k) ?? { code: s.branchCode, name: L.ctx.branches.get(k)?.name || s.branchName, orders: 0, collected: 0, waiting: 0 };
      x.orders++;
      if (s.deliveredAt) x.collected++;
      else if (!s.canceledAt) x.waiting++;
      ccStores.set(k, x);
    }
    return {
      ...L.base,
      carrier: { stores: side(st, oSt, 'store', 'Stores'), warehouses: side(wh, oWh, 'warehouse', 'Warehouse'), rows: carrierRows },
      returns: {
        totals: returnStats(revAll),
        rows: retRows,
        waiting: waiting.sort((a, b) => (b.ageHours ?? 0) - (a.ageHours ?? 0)).slice(0, 200),
        stores: [...storeRet.values()].map(({ hours, ...x }) => ({ ...x, confirmMedianH: quantile(hours, 0.5) })).sort((a, b) => b.waitingConfirm - a.waitingConfirm || b.returned - a.returned).slice(0, 50),
      },
      collection: {
        orders: cc.length,
        collected: cc.filter((s) => s.deliveredAt).length,
        waiting: cc.filter((s) => !s.deliveredAt && !s.canceledAt).length,
        readyMedianH: quantile(cc.filter((s) => s.readyCollectAt && s.orderAt).map((s) => (s.readyCollectAt! - s.orderAt!) / H), 0.5),
        collectMedianH: quantile(cc.filter((s) => s.readyCollectAt && s.deliveredAt).map((s) => (s.deliveredAt! - s.readyCollectAt!) / H), 0.5),
        stores: [...ccStores.values()].sort((a, b) => b.orders - a.orders).slice(0, 50),
      },
    };
  }

  /** Shipments per company per month. `months` (1–24, default 12) ending with `month` (yyyy-MM, default this month). */
  monthly(f: AnalyticsFilter, q: Record<string, unknown>): MonthlyData {
    const tz = this.ctx.settings.get('general.timezone');
    const n = Math.max(1, Math.min(24, Math.floor(Number(q.months) || 12)));
    const m = typeof q.month === 'string' && /^\d{4}-\d{2}$/.test(q.month) ? DateTime.fromFormat(q.month, 'yyyy-MM', { zone: tz }) : DateTime.now().setZone(tz);
    if (!m.isValid) throw new HttpError(400, 'Invalid month, expected yyyy-MM');
    const last = m.startOf('month');
    const first = last.minus({ months: n - 1 });
    const L = this.load({ ...f, from: first.toFormat('yyyy-MM-dd'), to: last.endOf('month').toFormat('yyyy-MM-dd') });
    const months = Array.from({ length: n }, (_, i) => first.plus({ months: i }).toFormat('yyyy-MM'));
    const idx = new Map(months.map((k, i) => [k, i]));
    const zero = () => Array<number>(n).fill(0);
    const rows = new Map<number, MonthlyData['rows'][number]>();
    const totals = { created: zero(), delivered: zero(), canceled: zero() };
    let lo: number | null = null;
    let hi: number | null = null;
    for (const s of L.cohort) {
      const t = startOf(s)!;
      lo = lo === null ? t : Math.min(lo, t);
      hi = hi === null ? t : Math.max(hi, t);
      const i = idx.get(DateTime.fromMillis(t, { zone: tz }).toFormat('yyyy-MM'));
      const c = L.companyOf(s);
      if (i === undefined || !c) continue;
      const r = rows.get(c.id) ?? rows.set(c.id, { company: refOf(c), created: zero(), delivered: zero(), canceled: zero(), total: 0 }).get(c.id)!;
      r.created[i]++;
      r.total++;
      totals.created[i]++;
      if (s.canceledAt) {
        r.canceled[i]++;
        totals.canceled[i]++;
      } else if (s.deliveredAt) {
        r.delivered[i]++;
        totals.delivered[i]++;
      }
    }
    const day = (t: number | null) => (t === null ? null : DateTime.fromMillis(t, { zone: tz }).toFormat('yyyy-MM-dd'));
    return { ...L.base, months, rows: [...rows.values()].sort((a, b) => b.total - a.total), totals, dataFrom: day(lo), dataTo: day(hi) };
  }

  shipments(f: AnalyticsFilter, q: Record<string, unknown>): ShipmentsData {
    const L = this.load(f);
    const text = String(q.q ?? '').trim().toLowerCase();
    const stage = String(q.stage ?? '');
    const flag = String(q.flag ?? '');
    const lim = L.ctx.targets.stuckHours * H;
    let list = flag === 'stuck' || stage ? [...new Map([...L.cohort, ...L.openNow].map((s) => [s.orderId, s])).values()] : L.cohort;
    if (text) list = list.filter((s) => [s.orderId, s.shipmentNumber, s.branchCode, s.branchName, s.city].some((v) => String(v).toLowerCase().includes(text)));
    if (stage) list = list.filter((s) => stageOf(s, L.ctx) === stage);
    if (flag === 'stuck') list = list.filter((s) => isOpen(stageOf(s, L.ctx)) && s.statusAt && L.ctx.now - s.statusAt > lim);
    if (flag === 'failed') list = list.filter((s) => (s.deliveryAttempts ?? 0) > 0);
    if (flag === 'rto') list = list.filter((s) => s.rtoAt);
    if (flag === 'reverse') list = list.filter((s) => s.reverseAt);
    if (flag === 'overdue') list = list.filter((s) => stageOf(s, L.ctx) === 'awaitingPickup' && s.shipmentAt && L.ctx.now - s.shipmentAt > L.ctx.slaOf(L.companyOf(s)?.id ?? null) * H);
    if (flag === 'warehouse') list = list.filter((s) => s.branchCode && L.isWarehouse(s.branchCode));
    const limit = Math.max(1, Math.min(2000, Number(q.limit) || 500));
    const rows: ShipmentLite[] = list
      .sort((a, b) => (startOf(b) ?? 0) - (startOf(a) ?? 0))
      .slice(0, limit)
      .map((s) => lite(s, L.ctx, L.companyOf));
    return { ...L.base, total: list.length, rows };
  }

  shipment(orderId: string): ShipmentDetail {
    const rec = this.carriers.shipments.one(orderId);
    if (!rec) throw new HttpError(404, 'Shipment not found');
    const L = this.load(this.filter({}));
    return { shipment: lite(rec, L.ctx, L.companyOf), events: this.carriers.shipments.events([orderId]).map((e) => ({ at: e.at, status: e.status, description: e.description, city: e.city })) };
  }
}
