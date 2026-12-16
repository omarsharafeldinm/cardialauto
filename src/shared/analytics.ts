/**
 * OTO analytics: filters, metrics and the payload of every analytics screen.
 * Times are epoch milliseconds; hours are decimal hours.
 */

export interface AnalyticsFilter {
  /** yyyy-MM-dd, inclusive, in the app time zone. */
  from: string;
  to: string;
  companyIds?: number[];
  region?: string;
  supervisor?: string;
  branch?: string;
  city?: string;
}

export interface CompanyRef {
  id: number;
  name: string;
  nameAr: string;
  color: string;
}

/** Delivery-company metrics for one cohort of shipments (created inside the period). */
export interface Metrics {
  shipments: number;
  canceled: number;
  picked: number;
  waitingPickup: number;
  pickupEligible: number;
  pickedOnTime: number;
  pickupAvgH: number | null;
  pickupMedianH: number | null;
  pickupP90H: number | null;
  delivered: number;
  deliveredOnTime: number;
  deliveryAvgH: number | null;
  deliveryMedianH: number | null;
  deliveryP90H: number | null;
  lastMileMedianH: number | null;
  attempted: number;
  firstAttemptOk: number;
  failedAttempts: number;
  shipmentsWithFailures: number;
  rto: number;
  returned: number;
  reverse: number;
  open: number;
  stuck: number;
  outForDelivery: number;
  amount: number;
  pickupOnTimePct: number | null;
  deliveryOnTimePct: number | null;
  firstAttemptPct: number | null;
  successPct: number | null;
  rtoPct: number | null;
  reversePct: number | null;
  stuckPct: number | null;
}

/* ------------------------------------------------------------------ rating */

export const RATING_COMPONENTS = [
  { id: 'pickupOnTime', en: 'Pickup on time', ar: 'الاستلام في الموعد', how: { en: '% of shipments collected from the store within the pickup target (company SLA).', ar: 'نسبة الشحنات المستلمة من الفرع خلال مستهدف الاستلام.' } },
  { id: 'pickupSpeed', en: 'Pickup speed', ar: 'سرعة الاستلام', how: { en: 'Median hours from shipment creation to pickup. 100 at half the target or less, 0 at twice the target.', ar: 'وسيط الساعات من إنشاء الشحنة حتى الاستلام. 100 عند نصف المستهدف أو أقل، و0 عند ضعفه.' } },
  { id: 'deliveryOnTime', en: 'Delivery on time', ar: 'التسليم في الموعد', how: { en: '% of delivered shipments delivered within the delivery target from shipment creation.', ar: 'نسبة الشحنات المسلّمة خلال مستهدف التسليم من إنشاء الشحنة.' } },
  { id: 'deliverySpeed', en: 'Delivery speed', ar: 'سرعة التسليم', how: { en: 'Median hours from shipment creation to delivery, scored like pickup speed against the delivery target.', ar: 'وسيط الساعات من الإنشاء حتى التسليم، مقيّماً مثل سرعة الاستلام مقابل مستهدف التسليم.' } },
  { id: 'firstAttempt', en: 'First-attempt delivery', ar: 'التسليم من أول محاولة', how: { en: '% of delivered shipments delivered without a failed attempt.', ar: 'نسبة الشحنات المسلّمة بدون محاولة فاشلة.' } },
  { id: 'success', en: 'Delivery success', ar: 'نجاح التسليم', how: { en: 'Delivered ÷ (delivered + returned to origin).', ar: 'المسلّمة ÷ (المسلّمة + المرتجعة للمصدر).' } },
  { id: 'returns', en: 'Low returns', ar: 'انخفاض المرتجعات', how: { en: '100 − 5 × return-to-origin %. 20% returns or more scores 0.', ar: '100 − 5 × نسبة الإرجاع للمصدر. 20% فأكثر = 0.' } },
  { id: 'stuck', en: 'No stuck shipments', ar: 'عدم تعطل الشحنات', how: { en: '100 − 5 × % of the period’s shipments with no update for longer than the stuck limit.', ar: '100 − 5 × نسبة الشحنات بدون تحديث لأكثر من حد التعطل.' } },
] as const;
export type RatingComponentId = (typeof RATING_COMPONENTS)[number]['id'];
export type RatingWeights = Record<RatingComponentId, number>;

export const DEFAULT_RATING_WEIGHTS: RatingWeights = {
  pickupOnTime: 20,
  pickupSpeed: 10,
  deliveryOnTime: 20,
  deliverySpeed: 10,
  firstAttempt: 15,
  success: 10,
  returns: 10,
  stuck: 5,
};

export const GRADES = [
  { grade: 'A', min: 90, en: 'Excellent', ar: 'ممتاز', color: '#16a34a' },
  { grade: 'B', min: 80, en: 'Good', ar: 'جيد جداً', color: '#65a30d' },
  { grade: 'C', min: 70, en: 'Acceptable', ar: 'مقبول', color: '#ca8a04' },
  { grade: 'D', min: 60, en: 'Weak', ar: 'ضعيف', color: '#ea580c' },
  { grade: 'E', min: 0, en: 'Critical', ar: 'حرج', color: '#dc2626' },
] as const;

export function gradeOf(score: number | null): string {
  if (score === null) return '—';
  return GRADES.find((g) => score >= g.min)?.grade ?? 'E';
}

export interface RatingComponent {
  id: RatingComponentId;
  /** The measured value (a % or hours). */
  value: number | null;
  unit: '%' | 'h';
  /** 0–100. */
  score: number | null;
  weight: number;
}

export interface CompanyRating {
  company: CompanyRef;
  score: number | null;
  grade: string;
  stars: number;
  rank: number | null;
  insufficient: boolean;
  volume: number;
  components: RatingComponent[];
  /** Score per week, oldest first. */
  weekly: { week: string; score: number | null }[];
  strengths: RatingComponentId[];
  weaknesses: RatingComponentId[];
}

export interface Targets {
  pickupHours: number;
  deliveryHours: number;
  stuckHours: number;
  prepHours: number;
  minVolume: number;
}

/* ------------------------------------------------------------------ rows */

export interface ShipmentLite {
  orderId: string;
  shipmentNumber: string;
  trackingUrl: string;
  companyId: number | null;
  company: string;
  branchCode: string;
  branchName: string;
  region: string;
  supervisor: string;
  city: string;
  status: string;
  stage: Stage;
  statusAt: number | null;
  shipmentAt: number | null;
  pickedAt: number | null;
  deliveredAt: number | null;
  hoursSinceUpdate: number | null;
  ageHours: number | null;
  attempts: number;
  failReason: string;
  failText: string;
  amount: number;
}

export type Stage = 'awaitingPickup' | 'inTransit' | 'outForDelivery' | 'onHold' | 'returning' | 'delivered' | 'returned' | 'canceled' | 'other';

export const STAGES: { id: Stage; en: string; ar: string; color: string }[] = [
  { id: 'awaitingPickup', en: 'Awaiting pickup', ar: 'بانتظار الاستلام', color: '#f59e0b' },
  { id: 'inTransit', en: 'In transit', ar: 'في الطريق', color: '#3b82f6' },
  { id: 'outForDelivery', en: 'Out for delivery', ar: 'خرجت للتوصيل', color: '#8b5cf6' },
  { id: 'onHold', en: 'On hold / failed attempt', ar: 'معلقة / محاولة فاشلة', color: '#ef4444' },
  { id: 'returning', en: 'Returning to origin', ar: 'قيد الإرجاع', color: '#be123c' },
  { id: 'delivered', en: 'Delivered', ar: 'تم التسليم', color: '#16a34a' },
  { id: 'returned', en: 'Returned', ar: 'مرتجعة', color: '#64748b' },
  { id: 'canceled', en: 'Cancelled', ar: 'ملغاة', color: '#94a3b8' },
  { id: 'other', en: 'Other', ar: 'أخرى', color: '#cbd5e1' },
];

export interface CompanyRow {
  company: CompanyRef;
  metrics: Metrics;
  rating: CompanyRating;
}

export interface Insight {
  level: 'good' | 'info' | 'warn' | 'bad';
  en: string;
  ar: string;
  /** Screen the insight links to. */
  screen?: string;
}

export interface DailyPoint {
  date: string;
  created: number;
  picked: number;
  delivered: number;
  failed: number;
  rto: number;
}

export interface StoreScore {
  code: string;
  name: string;
  region: string;
  supervisor: string;
  orders: number;
  shipments: number;
  prepAvgH: number | null;
  prepMedianH: number | null;
  notAvailable: number;
  notAvailablePct: number | null;
  ready: number;
  leftBehind: number;
  handoverPct: number | null;
  partialDays: number;
  missedDays: number;
  waitingNow: number;
  overdueNow: number;
  reverse: number;
  rto: number;
  score: number | null;
  grade: string;
  rank: number | null;
}

export interface GroupScore {
  name: string;
  stores: number;
  orders: number;
  shipments: number;
  prepMedianH: number | null;
  notAvailablePct: number | null;
  handoverPct: number | null;
  partialDays: number;
  missedDays: number;
  waitingNow: number;
  overdueNow: number;
  score: number | null;
  grade: string;
  worstStores: { code: string; name: string; score: number | null }[];
}

export interface AreaCompany {
  companyId: number;
  count: number;
  deliveryMedianH: number | null;
  onTimePct: number | null;
  successPct: number | null;
  firstAttemptPct: number | null;
  score: number | null;
}

export interface AreaRow {
  area: string;
  total: number;
  companies: AreaCompany[];
  best: number | null;
}

/* ------------------------------------------------------------------ screen payloads */

export interface Base {
  filter: AnalyticsFilter;
  generatedAt: string;
  companies: CompanyRef[];
  targets: Targets;
}

export interface OverviewData extends Base {
  totals: Metrics;
  rows: CompanyRow[];
  daily: DailyPoint[];
  insights: Insight[];
  topStores: StoreScore[];
  bottomStores: StoreScore[];
  stages: { stage: Stage; count: number }[];
  orders: number;
}

export interface DeliveryData extends Base {
  rows: { company: CompanyRef; metrics: Metrics; buckets: { label: string; count: number }[] }[];
  daily: { date: string; values: Record<number, number | null> }[];
  bucketLabels: { en: string; ar: string }[];
}

export interface ReturnsData extends Base {
  totals: Metrics;
  reasons: { reason: string; count: number; byCompany: Record<number, number> }[];
  rows: { company: CompanyRef; metrics: Metrics; attemptsPerShipment: number | null; topReason: string }[];
  stores: { code: string; name: string; region: string; shipments: number; rto: number; reverse: number; failed: number; rtoPct: number | null; reversePct: number | null }[];
  cities: { city: string; shipments: number; failed: number; rto: number; rtoPct: number | null; failPct: number | null }[];
  repeated: ShipmentLite[];
}

export interface StuckData extends Base {
  stages: { stage: Stage; count: number }[];
  rows: { company: CompanyRef; total: number; byStage: Partial<Record<Stage, number>>; oldestH: number | null }[];
  list: ShipmentLite[];
}

export interface RatingsData extends Base {
  weights: RatingWeights;
  ratings: CompanyRating[];
}

export interface StoresData extends Base {
  stores: StoreScore[];
}

export interface SupervisorsData extends Base {
  supervisors: GroupScore[];
  regions: GroupScore[];
}

export interface AreasData extends Base {
  cities: AreaRow[];
  regions: AreaRow[];
}

export interface DemandData extends Base {
  orders: number;
  amount: number;
  avgOrderValue: number | null;
  avgPackages: number | null;
  heat: number[][];
  daily: { date: string; orders: number; amount: number }[];
  byCity: { name: string; count: number }[];
  byStore: { name: string; code: string; count: number }[];
  byService: { name: string; count: number }[];
  byCompany: { companyId: number; count: number }[];
  peakHour: number | null;
  peakDay: number | null;
}

export interface ShipmentsData extends Base {
  total: number;
  rows: ShipmentLite[];
}

export interface ShipmentDetail {
  shipment: ShipmentLite;
  events: { at: number; status: string; description: string; city: string }[];
}

export interface LocationPickup {
  code: string;
  name: string;
  kind: 'store' | 'warehouse';
  shipments: number;
  picked: number;
  pickupOnTimePct: number | null;
  pickupMedianH: number | null;
  waitingNow: number;
  overdueNow: number;
  partialDays: number;
  missedDays: number;
  leftBehind: number;
}

export interface WarehouseData extends Base {
  totals: {
    orders: number;
    shipments: number;
    sentToWarehouse: number;
    fromStores: number;
    splits: number;
    holds: number;
    notAvailable: number;
    transfers: number;
    prepMedianH: number | null;
    pickupMedianH: number | null;
    waitingNow: number;
  };
  locations: (LocationPickup & { orders: number; prepMedianH: number | null; holds: number; splits: number; transfers: number; delivered: number; deliveryMedianH: number | null })[];
  rows: { company: CompanyRef; shipments: number; pickupMedianH: number | null; pickupOnTimePct: number | null; waitingNow: number }[];
  daily: { date: string; orders: number; shipped: number; picked: number }[];
  held: ShipmentLite[];
}

export interface ReturnRow {
  company: CompanyRef;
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

export interface PickupsData extends Base {
  carrier: {
    stores: LocationPickup;
    warehouses: LocationPickup;
    rows: { company: CompanyRef; stores: LocationPickup; warehouses: LocationPickup }[];
  };
  returns: { totals: Omit<ReturnRow, 'company'>; rows: ReturnRow[]; waiting: ShipmentLite[]; stores: { code: string; name: string; returned: number; confirmed: number; waitingConfirm: number; confirmMedianH: number | null }[] };
  collection: { orders: number; collected: number; waiting: number; readyMedianH: number | null; collectMedianH: number | null; stores: { code: string; name: string; orders: number; collected: number; waiting: number }[] };
}

/** Shipments per delivery company per month (by the month the shipment was created). */
export interface MonthlyData extends Base {
  /** yyyy-MM, oldest first. */
  months: string[];
  rows: { company: CompanyRef; created: number[]; delivered: number[]; canceled: number[]; total: number }[];
  totals: { created: number[]; delivered: number[]; canceled: number[] };
  /** First and last day that has stored shipments (the fetch keeps only recent history). */
  dataFrom: string | null;
  dataTo: string | null;
}
