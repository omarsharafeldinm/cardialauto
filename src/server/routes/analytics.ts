import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireUser, type Services } from '../app.js';
import { HttpError } from '../services/users.js';
import { companyCol, metricCols, shipmentCols, tablesWorkbook, type Table } from '../analytics/excel.js';
import { FAIL_REASONS } from '../../shared/carrier.js';
import { RATING_COMPONENTS, STAGES, type AnalyticsFilter, type CompanyRef } from '../../shared/analytics.js';
import { SCREENS } from '../../shared/screens.js';

const SCREEN_OF: Record<string, string> = {
  overview: 'analytics',
  ratings: 'ratings',
  delivery: 'delivery',
  pickups: 'pickups',
  warehouse: 'warehouse',
  returns: 'returns',
  stuck: 'stuck',
  stores: 'stores',
  supervisors: 'supervisorsBoard',
  areas: 'areas',
  demand: 'demand',
  shipments: 'shipments',
  monthly: 'shipments',
};

export async function analyticsRoutes(api: FastifyInstance, { ctx, analytics }: Services) {
  const user = { preHandler: requireUser };
  type Q = Record<string, unknown>;

  const data = (screen: string, f: AnalyticsFilter, q: Q): any => {
    switch (screen) {
      case 'overview': return analytics.overview(f);
      case 'ratings': return analytics.ratings(f);
      case 'delivery': return analytics.delivery(f);
      case 'pickups': return analytics.pickups(f);
      case 'warehouse': return analytics.warehouse(f);
      case 'returns': return analytics.returns(f);
      case 'stuck': return analytics.stuck(f);
      case 'stores': return analytics.stores(f);
      case 'supervisors': return analytics.supervisors(f);
      case 'areas': return analytics.areas(f);
      case 'demand': return analytics.demand(f);
      case 'shipments': return analytics.shipments(f, q);
      case 'monthly': return analytics.monthly(f, q);
      default: throw new HttpError(404, 'Unknown analytics screen');
    }
  };

  api.get('/analytics/options', user, async () => {
    const cities = ctx.db
      .prepare("SELECT city, COUNT(*) n FROM shipments WHERE city != '' GROUP BY city ORDER BY n DESC LIMIT 300")
      .all() as { city: string; n: number }[];
    return { cities: cities.map((c) => c.city) };
  });

  api.get('/analytics/shipments/:orderId', user, async (req) => analytics.shipment(String((req.params as { orderId: string }).orderId)));

  api.get('/analytics/:screen', user, async (req) => {
    const screen = (req.params as { screen: string }).screen;
    const q = (req.query ?? {}) as Q;
    return data(screen, analytics.filter(q), q);
  });

  const exportHandler = async (req: FastifyRequest, reply: FastifyReply, screen: string) => {
    const q = (req.query ?? {}) as Q;
    const lang = q.lang === 'en' ? 'en' : 'ar';
    const f = analytics.filter(q);
    const d = data(screen, f, q);
    const tz = ctx.settings.get('general.timezone');
    const tables = exportTables(screen, d, lang, tz);
    const info = SCREENS.find((s) => s.id === SCREEN_OF[screen]);
    const title = info ? (lang === 'ar' ? info.ar : info.en) : screen;
    const buf = await tablesWorkbook(title, `${f.from} → ${f.to}`, tables, lang);
    ctx.activity.info('analytics', `${req.user!.username} exported ${title} (${f.from} → ${f.to})`);
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="cardial-${screen}-${f.from}-${f.to}.xlsx"`);
    return reply.send(buf);
  };
  // "shipments/export.xlsx" needs its own route: "shipments/:orderId" would otherwise catch it.
  api.get('/analytics/shipments/export.xlsx', user, (req, reply) => exportHandler(req, reply, 'shipments'));
  api.get('/analytics/:screen/export.xlsx', user, (req, reply) => exportHandler(req, reply, (req.params as { screen: string }).screen));
}

/* ------------------------------------------------------------------ Excel layout of every screen */

function exportTables(screen: string, d: any, lang: 'ar' | 'en', tz: string): Table[] {
  const cn = (c: CompanyRef) => (lang === 'ar' && c.nameAr ? c.nameAr : c.name);
  const byId = (id: number) => d.companies.find((c: CompanyRef) => c.id === id);
  const stage = (id: string) => STAGES.find((s) => s.id === id)?.[lang] ?? id;
  const reason = (id: string) => FAIL_REASONS.find((r) => r.id === id)?.[lang] ?? id;
  const ships = (en: string, ar: string, rows: unknown[]): Table => ({ en, ar, cols: shipmentCols(lang, tz), rows });
  const ratingTable = (ratings: any[]): Table => ({
    en: 'Ratings',
    ar: 'التقييم',
    cols: [
      { en: 'Rank', ar: 'الترتيب', v: (r: any) => r.rank },
      { en: 'Company', ar: 'الشركة', v: (r: any) => cn(r.company), w: 20 },
      { en: 'Score', ar: 'الدرجة', v: (r: any) => r.score },
      { en: 'Grade', ar: 'التقدير', v: (r: any) => r.grade },
      { en: 'Stars', ar: 'النجوم', v: (r: any) => r.stars },
      { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.volume },
      ...RATING_COMPONENTS.flatMap((c) => [
        { en: `${c.en}`, ar: `${c.ar}`, v: (r: any) => r.components.find((x: any) => x.id === c.id)?.value },
        { en: `${c.en} score`, ar: `درجة ${c.ar}`, v: (r: any) => r.components.find((x: any) => x.id === c.id)?.score },
      ]),
    ],
    rows: ratings,
  });
  switch (screen) {
    case 'overview':
      return [
        { en: 'Companies', ar: 'الشركات', cols: [companyCol(lang), { en: 'Score', ar: 'الدرجة', v: (r: any) => r.rating.score }, { en: 'Grade', ar: 'التقدير', v: (r: any) => r.rating.grade }, ...metricCols((r: any) => r.metrics)], rows: d.rows },
        { en: 'Daily', ar: 'يومي', cols: [{ en: 'Date', ar: 'التاريخ', v: (r: any) => r.date }, { en: 'Created', ar: 'منشأة', v: (r: any) => r.created }, { en: 'Picked up', ar: 'مستلمة', v: (r: any) => r.picked }, { en: 'Delivered', ar: 'مسلّمة', v: (r: any) => r.delivered }, { en: 'Failed', ar: 'فاشلة', v: (r: any) => r.failed }, { en: 'Return to origin', ar: 'إرجاع', v: (r: any) => r.rto }], rows: d.daily },
        { en: 'Insights', ar: 'ملاحظات', cols: [{ en: 'Level', ar: 'المستوى', v: (r: any) => r.level }, { en: 'Insight', ar: 'الملاحظة', v: (r: any) => r[lang], w: 100 }], rows: d.insights },
      ];
    case 'ratings':
      return [ratingTable(d.ratings), { en: 'Weekly', ar: 'أسبوعي', cols: [{ en: 'Company', ar: 'الشركة', v: (r: any) => r.c }, ...(d.ratings[0]?.weekly ?? []).map((w: any, i: number) => ({ en: w.week, ar: w.week, v: (r: any) => r.w[i]?.score }))], rows: d.ratings.map((r: any) => ({ c: cn(r.company), w: r.weekly })) }];
    case 'delivery':
      return [
        { en: 'Delivery', ar: 'التسليم', cols: [companyCol(lang), ...metricCols((r: any) => r.metrics), ...d.bucketLabels.map((b: any, i: number) => ({ en: b.en, ar: b.ar, v: (r: any) => r.buckets[i].count }))], rows: d.rows },
        { en: 'Daily median', ar: 'الوسيط اليومي', cols: [{ en: 'Date', ar: 'التاريخ', v: (r: any) => r.date }, ...d.rows.map((x: any) => ({ en: x.company.name, ar: cn(x.company), v: (r: any) => r.values[x.company.id] }))], rows: d.daily },
      ];
    case 'returns':
      return [
        { en: 'Companies', ar: 'الشركات', cols: [companyCol(lang), { en: 'Attempts per delivery', ar: 'محاولات لكل شحنة', v: (r: any) => r.attemptsPerShipment }, { en: 'Top reason', ar: 'السبب الأكثر', v: (r: any) => reason(r.topReason) }, ...metricCols((r: any) => r.metrics)], rows: d.rows },
        { en: 'Reasons', ar: 'الأسباب', cols: [{ en: 'Reason', ar: 'السبب', v: (r: any) => reason(r.reason), w: 24 }, { en: 'Attempts', ar: 'المحاولات', v: (r: any) => r.count }, ...d.companies.map((c: CompanyRef) => ({ en: c.name, ar: cn(c), v: (r: any) => r.byCompany[c.id] ?? 0 }))], rows: d.reasons },
        { en: 'Stores', ar: 'الفروع', cols: [{ en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Store', ar: 'الفرع', v: (r: any) => r.name, w: 24 }, { en: 'Region', ar: 'الإقليم', v: (r: any) => r.region }, { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.shipments }, { en: 'Failed', ar: 'فاشلة', v: (r: any) => r.failed }, { en: 'Return to origin', ar: 'إرجاع للمصدر', v: (r: any) => r.rto }, { en: 'RTO %', ar: 'الإرجاع %', v: (r: any) => r.rtoPct }, { en: 'Customer returns', ar: 'مرتجعات العملاء', v: (r: any) => r.reverse }, { en: 'Customer returns %', ar: 'مرتجعات العملاء %', v: (r: any) => r.reversePct }], rows: d.stores },
        { en: 'Cities', ar: 'المدن', cols: [{ en: 'City', ar: 'المدينة', v: (r: any) => r.city }, { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.shipments }, { en: 'Failed', ar: 'فاشلة', v: (r: any) => r.failed }, { en: 'Failed %', ar: 'الفشل %', v: (r: any) => r.failPct }, { en: 'RTO', ar: 'إرجاع', v: (r: any) => r.rto }, { en: 'RTO %', ar: 'الإرجاع %', v: (r: any) => r.rtoPct }], rows: d.cities },
        ships('Repeated failures', 'محاولات متكررة', d.repeated),
      ];
    case 'monthly': {
      const per = (key: 'created' | 'delivered' | 'canceled', en: string, ar: string): Table => ({
        en,
        ar,
        cols: [{ en: 'Company', ar: 'الشركة', v: (r: any) => r.name, w: 20 }, ...d.months.map((m: string, i: number) => ({ en: m, ar: m, v: (r: any) => r[key][i] })), { en: 'Total', ar: 'الإجمالي', v: (r: any) => r[key].reduce((a: number, b: number) => a + b, 0) }],
        rows: [...d.rows.map((r: any) => ({ ...r, name: cn(r.company) })), { name: lang === 'ar' ? 'الإجمالي' : 'Total', ...d.totals }],
      });
      return [per('created', 'Shipments', 'الشحنات'), per('delivered', 'Delivered', 'المسلّمة'), per('canceled', 'Cancelled', 'الملغاة')];
    }
    case 'stuck':
      return [
        { en: 'Companies', ar: 'الشركات', cols: [companyCol(lang), { en: 'Stuck', ar: 'متعطلة', v: (r: any) => r.total }, { en: 'Oldest (h)', ar: 'الأقدم (س)', v: (r: any) => r.oldestH }, ...STAGES.filter((s) => !['delivered', 'returned', 'canceled', 'other'].includes(s.id)).map((s) => ({ en: s.en, ar: s.ar, v: (r: any) => r.byStage[s.id] ?? 0 }))], rows: d.rows },
        ships('Stuck shipments', 'الشحنات المتعطلة', d.list),
      ];
    case 'stores':
    case 'supervisors': {
      const storeTable: Table = {
        en: 'Stores',
        ar: 'الفروع',
        cols: [
          { en: 'Rank', ar: 'الترتيب', v: (r: any) => r.rank }, { en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Store', ar: 'الفرع', v: (r: any) => r.name, w: 24 },
          { en: 'Region', ar: 'الإقليم', v: (r: any) => r.region }, { en: 'Supervisor', ar: 'المشرف', v: (r: any) => r.supervisor, w: 18 }, { en: 'Score', ar: 'الدرجة', v: (r: any) => r.score },
          { en: 'Grade', ar: 'التقدير', v: (r: any) => r.grade }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.shipments },
          { en: 'Preparation median (h)', ar: 'وسيط التجهيز (س)', v: (r: any) => r.prepMedianH }, { en: 'Not available', ar: 'غير متوفر', v: (r: any) => r.notAvailable },
          { en: 'Not available %', ar: 'غير متوفر %', v: (r: any) => r.notAvailablePct }, { en: 'Ready for driver', ar: 'جاهزة للمندوب', v: (r: any) => r.ready },
          { en: 'Left behind', ar: 'لم تُسلَّم', v: (r: any) => r.leftBehind }, { en: 'Hand-over %', ar: 'التسليم للمندوب %', v: (r: any) => r.handoverPct },
          { en: 'Partial days', ar: 'أيام الاستلام الجزئي', v: (r: any) => r.partialDays }, { en: 'Missed days', ar: 'أيام عدم الاستلام', v: (r: any) => r.missedDays },
          { en: 'Waiting now', ar: 'منتظرة الآن', v: (r: any) => r.waitingNow }, { en: 'Over target now', ar: 'متأخرة الآن', v: (r: any) => r.overdueNow },
          { en: 'Customer returns', ar: 'مرتجعات العملاء', v: (r: any) => r.reverse },
        ],
        rows: d.stores,
      };
      if (screen === 'stores') return [storeTable];
      const group = (en: string, ar: string, rows: unknown[]): Table => ({
        en, ar,
        cols: [
          { en: 'Name', ar: 'الاسم', v: (r: any) => r.name, w: 22 }, { en: 'Score', ar: 'الدرجة', v: (r: any) => r.score }, { en: 'Grade', ar: 'التقدير', v: (r: any) => r.grade },
          { en: 'Stores', ar: 'الفروع', v: (r: any) => r.stores }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Preparation median (h)', ar: 'وسيط التجهيز (س)', v: (r: any) => r.prepMedianH },
          { en: 'Not available %', ar: 'غير متوفر %', v: (r: any) => r.notAvailablePct }, { en: 'Hand-over %', ar: 'التسليم للمندوب %', v: (r: any) => r.handoverPct },
          { en: 'Partial days', ar: 'أيام جزئية', v: (r: any) => r.partialDays }, { en: 'Missed days', ar: 'أيام بدون استلام', v: (r: any) => r.missedDays },
          { en: 'Waiting now', ar: 'منتظرة الآن', v: (r: any) => r.waitingNow }, { en: 'Weakest stores', ar: 'أضعف الفروع', v: (r: any) => r.worstStores.map((s: any) => `${s.code} ${s.name} (${s.score})`).join(' · '), w: 60 },
        ],
        rows,
      });
      return [group('Supervisors', 'المشرفون', d.supervisors), group('Regions', 'الأقاليم', d.regions), storeTable];
    }
    case 'areas': {
      const area = (en: string, ar: string, rows: any[]): Table => ({
        en, ar,
        cols: [
          { en: 'Area', ar: 'المنطقة', v: (r: any) => r.area, w: 20 }, { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.total },
          { en: 'Recommended', ar: 'الموصى بها', v: (r: any) => (r.best ? cn(byId(r.best)) : ''), w: 18 },
          ...d.companies.flatMap((c: CompanyRef) => [
            { en: `${c.name} shipments`, ar: `${cn(c)} شحنات`, v: (r: any) => r.companies.find((x: any) => x.companyId === c.id)?.count },
            { en: `${c.name} score`, ar: `${cn(c)} درجة`, v: (r: any) => r.companies.find((x: any) => x.companyId === c.id)?.score },
            { en: `${c.name} median (h)`, ar: `${cn(c)} وسيط (س)`, v: (r: any) => r.companies.find((x: any) => x.companyId === c.id)?.deliveryMedianH },
          ]),
        ],
        rows,
      });
      return [area('Cities', 'المدن', d.cities), area('Regions', 'الأقاليم', d.regions)];
    }
    case 'demand': {
      const days = lang === 'ar' ? ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return [
        { en: 'Daily', ar: 'يومي', cols: [{ en: 'Date', ar: 'التاريخ', v: (r: any) => r.date }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Amount', ar: 'المبلغ', v: (r: any) => r.amount }], rows: d.daily },
        { en: 'Hour x weekday', ar: 'الساعة × اليوم', cols: [{ en: 'Day', ar: 'اليوم', v: (r: any) => r.day }, ...Array.from({ length: 24 }, (_, h) => ({ en: `${h}:00`, ar: `${h}:00`, v: (r: any) => r.row[h], w: 7 }))], rows: d.heat.map((row: number[], i: number) => ({ day: days[i], row })) },
        { en: 'Cities', ar: 'المدن', cols: [{ en: 'City', ar: 'المدينة', v: (r: any) => r.name }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.count }], rows: d.byCity },
        { en: 'Stores', ar: 'الفروع', cols: [{ en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Store', ar: 'الفرع', v: (r: any) => r.name, w: 24 }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.count }], rows: d.byStore },
        { en: 'Services', ar: 'الخدمات', cols: [{ en: 'Service', ar: 'الخدمة', v: (r: any) => r.name }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.count }], rows: d.byService },
      ];
    }
    case 'warehouse':
      return [
        { en: 'Locations', ar: 'المواقع', cols: [{ en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Location', ar: 'الموقع', v: (r: any) => r.name, w: 22 }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.shipments }, { en: 'Preparation median (h)', ar: 'وسيط التجهيز (س)', v: (r: any) => r.prepMedianH }, { en: 'Pickup median (h)', ar: 'وسيط الاستلام (س)', v: (r: any) => r.pickupMedianH }, { en: 'Pickup on time %', ar: 'الاستلام في الموعد %', v: (r: any) => r.pickupOnTimePct }, { en: 'Waiting now', ar: 'منتظرة الآن', v: (r: any) => r.waitingNow }, { en: 'Partial days', ar: 'أيام جزئية', v: (r: any) => r.partialDays }, { en: 'Left behind', ar: 'لم تُسلَّم', v: (r: any) => r.leftBehind }, { en: 'Holds', ar: 'تعليق', v: (r: any) => r.holds }, { en: 'Split orders', ar: 'طلبات مقسمة', v: (r: any) => r.splits }, { en: 'Transfers', ar: 'تحويلات', v: (r: any) => r.transfers }, { en: 'Delivered', ar: 'مسلّمة', v: (r: any) => r.delivered }, { en: 'Delivery median (h)', ar: 'وسيط التسليم (س)', v: (r: any) => r.deliveryMedianH }], rows: d.locations },
        { en: 'Companies', ar: 'الشركات', cols: [companyCol(lang), { en: 'Shipments', ar: 'الشحنات', v: (r: any) => r.shipments }, { en: 'Pickup median (h)', ar: 'وسيط الاستلام (س)', v: (r: any) => r.pickupMedianH }, { en: 'Pickup on time %', ar: 'الاستلام في الموعد %', v: (r: any) => r.pickupOnTimePct }, { en: 'Waiting now', ar: 'منتظرة الآن', v: (r: any) => r.waitingNow }], rows: d.rows },
        { en: 'Daily', ar: 'يومي', cols: [{ en: 'Date', ar: 'التاريخ', v: (r: any) => r.date }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Shipped', ar: 'شحنات منشأة', v: (r: any) => r.shipped }, { en: 'Picked up', ar: 'مستلمة', v: (r: any) => r.picked }], rows: d.daily },
        ships('Held / not available', 'معلقة / غير متوفرة', d.held),
      ];
    case 'pickups': {
      const lp = (get: (r: any) => any, en: string, ar: string) => [
        { en: `${en} shipments`, ar: `${ar} شحنات`, v: (r: any) => get(r).shipments },
        { en: `${en} pickup median (h)`, ar: `${ar} وسيط الاستلام`, v: (r: any) => get(r).pickupMedianH },
        { en: `${en} on time %`, ar: `${ar} في الموعد %`, v: (r: any) => get(r).pickupOnTimePct },
        { en: `${en} waiting`, ar: `${ar} منتظرة`, v: (r: any) => get(r).waitingNow },
        { en: `${en} partial days`, ar: `${ar} أيام جزئية`, v: (r: any) => get(r).partialDays },
      ];
      return [
        { en: 'Driver pickups', ar: 'استلام المندوب', cols: [companyCol(lang), ...lp((r) => r.stores, 'Stores', 'الفروع'), ...lp((r) => r.warehouses, 'Warehouse', 'المستودع')], rows: d.carrier.rows },
        { en: 'Customer returns', ar: 'مرتجعات العملاء', cols: [companyCol(lang), { en: 'Returns', ar: 'المرتجعات', v: (r: any) => r.created }, { en: 'Collected', ar: 'تم استلامها', v: (r: any) => r.picked }, { en: 'Failed attempts', ar: 'محاولات فاشلة', v: (r: any) => r.attempts }, { en: 'First-try pickup %', ar: 'استلام من أول محاولة %', v: (r: any) => r.pickupSuccessPct }, { en: 'Time to collect (h)', ar: 'مدة الاستلام (س)', v: (r: any) => r.pickupMedianH }, { en: 'Back at store (h)', ar: 'الوصول للفرع (س)', v: (r: any) => r.backMedianH }, { en: 'Store confirmation (h)', ar: 'تأكيد الفرع (س)', v: (r: any) => r.confirmMedianH }, { en: 'Confirmed', ar: 'مؤكدة', v: (r: any) => r.confirmed }, { en: 'Open', ar: 'مفتوحة', v: (r: any) => r.open }], rows: d.returns.rows },
        { en: 'Return confirmation', ar: 'تأكيد المرتجعات', cols: [{ en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Store', ar: 'الفرع', v: (r: any) => r.name, w: 24 }, { en: 'Returned', ar: 'وصلت', v: (r: any) => r.returned }, { en: 'Confirmed', ar: 'مؤكدة', v: (r: any) => r.confirmed }, { en: 'Waiting confirmation', ar: 'بانتظار التأكيد', v: (r: any) => r.waitingConfirm }, { en: 'Confirmation median (h)', ar: 'وسيط التأكيد (س)', v: (r: any) => r.confirmMedianH }], rows: d.returns.stores },
        ships('Returns waiting pickup', 'مرتجعات بانتظار الاستلام', d.returns.waiting),
        { en: 'Store collection', ar: 'الاستلام من الفرع', cols: [{ en: 'Code', ar: 'الرمز', v: (r: any) => r.code }, { en: 'Store', ar: 'الفرع', v: (r: any) => r.name, w: 24 }, { en: 'Orders', ar: 'الطلبات', v: (r: any) => r.orders }, { en: 'Collected', ar: 'استلمها العميل', v: (r: any) => r.collected }, { en: 'Waiting', ar: 'بانتظار العميل', v: (r: any) => r.waiting }], rows: d.collection.stores },
      ];
    }
    case 'shipments':
      return [ships('Shipments', 'الشحنات', d.rows)];
    default:
      return [{ en: 'Data', ar: 'البيانات', cols: [{ en: 'Stage', ar: 'المرحلة', v: (r: any) => stage(r) }], rows: [] }];
  }
}
