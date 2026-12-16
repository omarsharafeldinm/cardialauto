/**
 * Delivery-company (carrier) pickup reports: shared types, the report designer's catalogue of
 * sections / sheets / columns, and the default design. Used by the server and the web UI.
 */

export interface DeliveryCompany {
  id: number;
  /** Stable slug, e.g. "naqel-sa". */
  key: string;
  name: string;
  nameAr: string;
  /** Normalised OTO "deliveryName" values that belong to this company (see carrierAlias). */
  aliases: string[];
  color: string;
  /** Report recipients (To). */
  emails: string[];
  cc: string[];
  /** Pickup target in hours; null = use the default. */
  slaHours: number | null;
  active: boolean;
  sendEmail: boolean;
  createdAt: string;
  /** Shipments currently stored for this company (computed). */
  shipments?: number;
  awaiting?: number;
}

export interface ShipmentRecord {
  orderId: string;
  otoId: string;
  carrier: string; // raw OTO deliveryName
  dcCode: string; // OTO delivery company code from the history (naqel, sahabLogistics…)
  serviceType: string;
  shipmentNumber: string;
  trackingUrl: string;
  status: string;
  statusAt: number | null;
  branchCode: string;
  branchName: string;
  orderAt: number | null;
  assignedAt: number | null;
  shipmentAt: number | null;
  pickedAt: number | null;
  /** True when the pickup time comes from a later transit event, not a "pickedUp" event. */
  pickedInferred: boolean;
  outForDeliveryAt: number | null;
  deliveredAt: number | null;
  canceledAt: number | null;
  pickupAttempts: number;
  amount: number;
  paymentMethod: string;
  city: string;
  packages: number;
  /** OTO modifiedDate — an unchanged value lets the extraction skip the history request. */
  modifiedAt?: number | null;
  /** Unsuccessful delivery attempts (undeliveredAttempt events). */
  deliveryAttempts?: number;
  /** Category of the last failed delivery attempt (see FAIL_REASONS). */
  failReason?: string;
  /** Text OTO gave for the last failed attempt. */
  failText?: string;
  /** Return to origin started (returnProcessing / returned). */
  rtoAt?: number | null;
  /** Shipment back at origin. */
  returnedAt?: number | null;
  /** Customer return (reverse shipment) created. */
  reverseAt?: number | null;
  /** "Not available in branch" events — the store could not fulfil the order. */
  notAvailable?: number;
  /** Times the delivery company put the shipment on hold. */
  holds?: number;
  /** Warehouse side: first assignment to a warehouse, split orders, warehouse holds, not-available-in-warehouse, inter-depot transfer. */
  whAssignedAt?: number | null;
  splits?: number;
  whHolds?: number;
  notAvailableWh?: number;
  transferAt?: number | null;
  /** Customer return (reverse) journey. */
  revPickedAt?: number | null;
  revAttempts?: number;
  revReturnedAt?: number | null;
  revConfirmedAt?: number | null;
  revCanceled?: boolean;
  /** Customer collects the order at the store (click & collect). */
  clickCollect?: boolean;
  readyCollectAt?: number | null;
}

/** Failed-delivery reasons, classified from the free text OTO / the delivery company send. */
export const FAIL_REASONS = [
  { id: 'closed', en: 'Premises closed', ar: 'المكان مغلق', re: /closed/i },
  { id: 'noAnswer', en: 'No answer', ar: 'لا يرد', re: /no answer|not answer|no response|unreachable|not reachable/i },
  { id: 'notHome', en: 'Customer not home', ar: 'العميل غير موجود', re: /not (at )?home|not available|absent/i },
  { id: 'address', en: 'Address issue', ar: 'مشكلة في العنوان', re: /address|location|wrong city|incomplete/i },
  { id: 'reschedule', en: 'Rescheduled by customer', ar: 'إعادة جدولة', re: /reschedul|future delivery|postpone|another day/i },
  { id: 'refused', en: 'Refused', ar: 'رفض الاستلام', re: /refus|reject|declin|cancel/i },
  { id: 'remote', en: 'Remote area', ar: 'منطقة نائية', re: /remote|out of (coverage|area)/i },
  { id: 'phone', en: 'Wrong phone', ar: 'رقم الهاتف خاطئ', re: /phone|mobile|contact number/i },
  { id: 'other', en: 'Other', ar: 'أخرى', re: /.*/ },
] as const;
export type FailReason = (typeof FAIL_REASONS)[number]['id'];

export function failReasonOf(text: string): FailReason {
  const t = String(text ?? '').trim();
  if (!t || /^failed$/i.test(t)) return 'other';
  return (FAIL_REASONS.find((r) => r.re.test(t))?.id ?? 'other') as FailReason;
}

export interface ExtractCompanyCount {
  company: string;
  orders: number;
  open: number;
  awaiting: number;
  refreshed: number;
}

export type VisitStatus = 'full' | 'partial' | 'missed' | 'none';

export interface StoreAnalysis {
  code: string;
  name: string;
  region: string;
  supervisor: string;
  awaitingNow: number;
  overdueNow: number;
  oldestHours: number | null;
  /** Shipments the store should have handed over during the analysed day. */
  ready: number;
  collected: number;
  leftBehind: number;
  leftBehindIds: string[];
  visit: VisitStatus;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  avgPickupHours: number | null;
  /** Previous report (the day before) for the same store, when compared. */
  prevAwaiting?: number | null;
  prevLeftBehind?: number | null;
  /** better = fewer shipments waiting than the previous report, worse = more. */
  change?: 'better' | 'same' | 'worse' | null;
}

export interface ShipmentLine {
  orderId: string;
  shipmentNumber: string;
  branchCode: string;
  branchName: string;
  region: string;
  status: string;
  orderAt: string | null;
  shipmentAt: string | null;
  pickedAt: string | null;
  deliveredAt: string | null;
  ageHours: number | null;
  pickupHours: number | null;
  prepHours: number | null;
  overdue: boolean;
  inferred: boolean;
  trackingUrl: string;
  amount: number;
  city: string;
  /** Compared with the previous report: collected since, still waiting, over target, or new. */
  compare?: ShipmentCompare | null;
}

export type ShipmentCompare = 'collected' | 'waiting' | 'overdue' | 'new';

export interface TrendPoint {
  date: string;
  created: number;
  collected: number;
  avgPickupHours: number | null;
  awaitingEnd: number;
}

export interface Bucket {
  label: string;
  labelAr: string;
  count: number;
}

export interface CarrierKpis {
  awaitingNow: number;
  overdueNow: number;
  oldestHours: number | null;
  avgAgeHours: number | null;
  createdDay: number;
  collectedDay: number;
  readyDay: number;
  collectionRate: number | null;
  avgPickupHours: number | null;
  medianPickupHours: number | null;
  p90PickupHours: number | null;
  onTimePct: number | null;
  avgPrepHours: number | null;
  deliveredDay: number;
  avgDeliveryHours: number | null;
  storesAwaiting: number;
  storesFull: number;
  storesPartial: number;
  storesMissed: number;
  leftBehind: number;
  /** 0–100 composite performance score. */
  score: number | null;
  grade: string;
}

export interface Insight {
  tone: 'good' | 'warn' | 'bad' | 'info';
  en: string;
  ar: string;
  /** internal = only in Cardial's report, external = only in the company's report. */
  audience?: Audience;
}

export type Audience = 'internal' | 'external';

export interface CarrierAnalysis {
  company: { id: number; key: string; name: string; nameAr: string; color: string; slaHours: number };
  reportDate: string; // the day analysed (yesterday), yyyy-MM-dd
  generatedAt: string; // ISO
  periodFrom: string;
  periodTo: string;
  timezone: string;
  kpis: CarrierKpis;
  /** Same KPIs averaged over the trend window, for comparisons. */
  baseline: { avgPickupHours: number | null; collectionRate: number | null; collectedPerDay: number | null };
  aging: Bucket[];
  pickupBuckets: Bucket[];
  stores: StoreAnalysis[];
  trend: TrendPoint[];
  awaiting: ShipmentLine[];
  collected: ShipmentLine[];
  insights: Insight[];
  /** The previous report's figures (one day earlier), for "today vs previous". */
  previous?: { reportDate: string; kpis: CarrierKpis } | null;
  /** Every shipment waiting in the previous report or now, with its change. */
  changes?: ShipmentLine[];
}

export interface CarrierOverview {
  reportDate: string;
  generatedAt: string;
  companies: Array<{ id: number; name: string; nameAr: string; color: string; kpis: CarrierKpis }>;
  totals: { awaitingNow: number; overdueNow: number; collectedDay: number; createdDay: number; storesPartial: number; storesMissed: number };
}

/* ------------------------------------------------------------------ designer catalogue */

export type CarrierSectionId = 'notes' | 'kpis' | 'insights' | 'aging' | 'trend' | 'leadtime' | 'partial' | 'missed' | 'stores' | 'awaiting' | 'collected';
export type CarrierSheetId = 'overview' | 'summary' | 'stores' | 'partial' | 'awaiting' | 'changes' | 'collected' | 'trend' | 'orders' | 'history';

export interface CatalogItem<T extends string> {
  id: T;
  en: string;
  ar: string;
  hint?: string;
}

export const CARRIER_SECTIONS: CatalogItem<CarrierSectionId>[] = [
  { id: 'notes', en: 'Analyst notes', ar: 'ملاحظات وتحليل', hint: 'Your own comments, shown at the top' },
  { id: 'kpis', en: 'Key figures', ar: 'المؤشرات الرئيسية' },
  { id: 'insights', en: 'Automatic insights', ar: 'قراءة تحليلية تلقائية' },
  { id: 'aging', en: 'Awaiting pickup by age', ar: 'أعمار الشحنات بانتظار الاستلام' },
  { id: 'trend', en: 'Daily trend', ar: 'الاتجاه اليومي' },
  { id: 'leadtime', en: 'Pickup time distribution', ar: 'توزيع مدة الاستلام' },
  { id: 'partial', en: 'Partial collections', ar: 'الاستلام الجزئي' },
  { id: 'missed', en: 'Missed pickups', ar: 'زيارات لم تتم' },
  { id: 'stores', en: 'Store performance', ar: 'أداء الفروع' },
  { id: 'awaiting', en: 'Shipments awaiting pickup', ar: 'الشحنات بانتظار الاستلام' },
  { id: 'collected', en: 'Collected shipments', ar: 'الشحنات المستلمة' },
];

export const CARRIER_SHEETS: CatalogItem<CarrierSheetId>[] = [
  { id: 'overview', en: 'Companies overview', ar: 'مقارنة الشركات', hint: 'Internal report only' },
  { id: 'summary', en: 'Summary', ar: 'الملخص' },
  { id: 'stores', en: 'Stores', ar: 'الفروع' },
  { id: 'partial', en: 'Partial collections', ar: 'الاستلام الجزئي' },
  { id: 'awaiting', en: 'Awaiting pickup', ar: 'بانتظار الاستلام' },
  { id: 'changes', en: 'Today vs previous', ar: 'اليوم مقابل السابق' },
  { id: 'collected', en: 'Collected', ar: 'المستلمة' },
  { id: 'trend', en: 'Daily trend', ar: 'الاتجاه اليومي' },
  { id: 'orders', en: 'All orders', ar: 'كل الطلبات' },
  { id: 'history', en: 'Status history', ar: 'سجل الحالات' },
];

/** Columns available on each list sheet. */
export const SHEET_COLUMNS: Record<'stores' | 'partial' | 'awaiting' | 'changes' | 'collected' | 'orders' | 'history', CatalogItem<string>[]> = {
  stores: [
    { id: 'code', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'name', en: 'Store', ar: 'الفرع' },
    { id: 'region', en: 'Region', ar: 'الإقليم' },
    { id: 'supervisor', en: 'Supervisor', ar: 'المشرف' },
    { id: 'awaitingNow', en: 'Awaiting now', ar: 'بانتظار الاستلام' },
    { id: 'overdueNow', en: 'Over target', ar: 'متأخرة' },
    { id: 'oldestHours', en: 'Oldest (h)', ar: 'الأقدم (ساعة)' },
    { id: 'ready', en: 'Ready', ar: 'جاهزة للاستلام' },
    { id: 'collected', en: 'Collected', ar: 'تم استلامها' },
    { id: 'leftBehind', en: 'Left behind', ar: 'متبقية' },
    { id: 'visit', en: 'Visit', ar: 'الزيارة' },
    { id: 'lastVisitAt', en: 'Last pickup', ar: 'آخر استلام' },
    { id: 'avgPickupHours', en: 'Avg pickup (h)', ar: 'متوسط الاستلام (ساعة)' },
    { id: 'prevAwaiting', en: 'Awaiting (previous report)', ar: 'المنتظرة (التقرير السابق)' },
    { id: 'deltaAwaiting', en: 'Change vs previous', ar: 'التغير عن السابق' },
    { id: 'change', en: 'Trend', ar: 'الاتجاه' },
  ],
  partial: [
    { id: 'code', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'name', en: 'Store', ar: 'الفرع' },
    { id: 'region', en: 'Region', ar: 'الإقليم' },
    { id: 'supervisor', en: 'Supervisor', ar: 'المشرف' },
    { id: 'ready', en: 'Ready', ar: 'جاهزة للاستلام' },
    { id: 'collected', en: 'Collected', ar: 'تم استلامها' },
    { id: 'leftBehind', en: 'Left behind', ar: 'متبقية' },
    { id: 'lastVisitAt', en: 'Driver visit', ar: 'زيارة المندوب' },
    { id: 'leftBehindIds', en: 'Orders left behind', ar: 'الطلبات المتبقية' },
  ],
  awaiting: [
    { id: 'orderId', en: 'Order', ar: 'الطلب' },
    { id: 'shipmentNumber', en: 'Shipment no.', ar: 'رقم الشحنة' },
    { id: 'branchCode', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'branchName', en: 'Store', ar: 'الفرع' },
    { id: 'region', en: 'Region', ar: 'الإقليم' },
    { id: 'status', en: 'Status', ar: 'الحالة' },
    { id: 'orderAt', en: 'Order date', ar: 'تاريخ الطلب' },
    { id: 'shipmentAt', en: 'Shipment created', ar: 'إنشاء الشحنة' },
    { id: 'ageHours', en: 'Waiting (h)', ar: 'مدة الانتظار (ساعة)' },
    { id: 'prepHours', en: 'Store prep (h)', ar: 'تجهيز الفرع (ساعة)' },
    { id: 'overdue', en: 'Over target', ar: 'متأخرة' },
    { id: 'city', en: 'Destination', ar: 'الوجهة' },
    { id: 'amount', en: 'Amount', ar: 'المبلغ' },
    { id: 'trackingUrl', en: 'Tracking', ar: 'التتبع' },
    { id: 'compare', en: 'vs previous report', ar: 'مقارنة بالتقرير السابق' },
  ],
  changes: [
    { id: 'compare', en: 'vs previous report', ar: 'مقارنة بالتقرير السابق' },
    { id: 'orderId', en: 'Order', ar: 'الطلب' },
    { id: 'shipmentNumber', en: 'Shipment no.', ar: 'رقم الشحنة' },
    { id: 'branchCode', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'branchName', en: 'Store', ar: 'الفرع' },
    { id: 'region', en: 'Region', ar: 'الإقليم' },
    { id: 'status', en: 'Status', ar: 'الحالة' },
    { id: 'shipmentAt', en: 'Shipment created', ar: 'إنشاء الشحنة' },
    { id: 'ageHours', en: 'Waiting (h)', ar: 'مدة الانتظار (ساعة)' },
    { id: 'pickedAt', en: 'Collected at', ar: 'وقت الاستلام' },
    { id: 'pickupHours', en: 'Pickup time (h)', ar: 'مدة الاستلام (ساعة)' },
  ],
  collected: [
    { id: 'orderId', en: 'Order', ar: 'الطلب' },
    { id: 'shipmentNumber', en: 'Shipment no.', ar: 'رقم الشحنة' },
    { id: 'branchCode', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'branchName', en: 'Store', ar: 'الفرع' },
    { id: 'region', en: 'Region', ar: 'الإقليم' },
    { id: 'shipmentAt', en: 'Shipment created', ar: 'إنشاء الشحنة' },
    { id: 'pickedAt', en: 'Collected at', ar: 'وقت الاستلام' },
    { id: 'pickupHours', en: 'Pickup time (h)', ar: 'مدة الاستلام (ساعة)' },
    { id: 'overdue', en: 'Over target', ar: 'متأخرة' },
    { id: 'status', en: 'Current status', ar: 'الحالة الحالية' },
    { id: 'deliveredAt', en: 'Delivered at', ar: 'وقت التسليم' },
    { id: 'city', en: 'Destination', ar: 'الوجهة' },
    { id: 'trackingUrl', en: 'Tracking', ar: 'التتبع' },
  ],
  orders: [
    { id: 'orderId', en: 'Order', ar: 'الطلب' },
    { id: 'otoId', en: 'OTO id', ar: 'معرف OTO' },
    { id: 'shipmentNumber', en: 'Shipment no.', ar: 'رقم الشحنة' },
    { id: 'serviceType', en: 'Service', ar: 'الخدمة' },
    { id: 'branchCode', en: 'Store code', ar: 'رمز الفرع' },
    { id: 'branchName', en: 'Store', ar: 'الفرع' },
    { id: 'status', en: 'Status', ar: 'الحالة' },
    { id: 'orderAt', en: 'Order date', ar: 'تاريخ الطلب' },
    { id: 'shipmentAt', en: 'Shipment created', ar: 'إنشاء الشحنة' },
    { id: 'pickedAt', en: 'Collected at', ar: 'وقت الاستلام' },
    { id: 'outForDeliveryAt', en: 'Out for delivery', ar: 'خرجت للتوصيل' },
    { id: 'deliveredAt', en: 'Delivered at', ar: 'وقت التسليم' },
    { id: 'pickupHours', en: 'Pickup time (h)', ar: 'مدة الاستلام (ساعة)' },
    { id: 'deliveryHours', en: 'Delivery time (h)', ar: 'مدة التوصيل (ساعة)' },
    { id: 'pickupAttempts', en: 'Pickup attempts', ar: 'محاولات الاستلام' },
    { id: 'city', en: 'Destination', ar: 'الوجهة' },
    { id: 'paymentMethod', en: 'Payment', ar: 'الدفع' },
    { id: 'amount', en: 'Amount', ar: 'المبلغ' },
    { id: 'trackingUrl', en: 'Tracking', ar: 'التتبع' },
  ],
  history: [
    { id: 'orderId', en: 'Order', ar: 'الطلب' },
    { id: 'at', en: 'Date', ar: 'التاريخ' },
    { id: 'status', en: 'Status', ar: 'الحالة' },
    { id: 'description', en: 'Description', ar: 'الوصف' },
    { id: 'dc', en: 'Carrier code', ar: 'رمز الناقل' },
    { id: 'city', en: 'Location', ar: 'الموقع' },
  ],
};

export interface CarrierDesign {
  audience: Audience;
  language: 'ar' | 'en';
  /** Title on the report and the e-mail; {company} and {date} are replaced. */
  title: string;
  accent: string;
  boldText: boolean;
  /** Sections of the PDF / preview / e-mail summary, in order. */
  sections: { id: CarrierSectionId; enabled: boolean }[];
  /** Excel sheets, in order, each with its own name and columns. */
  sheets: { id: CarrierSheetId; enabled: boolean; name: string; columns: string[] }[];
  /** Analyst comment added to every report (the designer can override it per send). */
  notes: string;
  /** Rows shown in the PDF/e-mail lists (the Excel file always has every row). */
  maxRows: number;
  /** Colour whole store rows green / yellow / red by the change since the previous report. */
  compareColors: boolean;
}

const allCols = (id: CarrierSheetId) => (id in SHEET_COLUMNS ? SHEET_COLUMNS[id as keyof typeof SHEET_COLUMNS].map((c) => c.id) : []);
const without = (id: CarrierSheetId, drop: string[]) => allCols(id).filter((c) => !drop.includes(c));

/** The report sent to each delivery company: its own figures, no internal staff details. */
export const DEFAULT_EXTERNAL_DESIGN: CarrierDesign = {
  audience: 'external',
  language: 'ar',
  title: 'تقرير استلام الشحنات — {company}',
  accent: '#B99755',
  boldText: false,
  sections: (['notes', 'kpis', 'insights', 'aging', 'trend', 'leadtime', 'missed', 'partial', 'awaiting', 'stores', 'collected'] as CarrierSectionId[]).map((id) => ({
    id,
    enabled: !['stores', 'collected'].includes(id),
  })),
  sheets: (['summary', 'awaiting', 'changes', 'partial', 'stores', 'collected', 'trend', 'orders', 'history', 'overview'] as CarrierSheetId[]).map((id) => ({
    id,
    enabled: !['history', 'overview'].includes(id),
    name: CARRIER_SHEETS.find((c) => c.id === id)!.ar,
    columns: id === 'stores' || id === 'partial' ? without(id, ['supervisor']) : id === 'orders' ? without(id, ['paymentMethod', 'amount']) : allCols(id),
  })),
  notes: '',
  maxRows: 40,
  compareColors: true,
};

/** Cardial's own report: every company in one workbook, with supervisors and full history. */
export const DEFAULT_INTERNAL_DESIGN: CarrierDesign = {
  audience: 'internal',
  language: 'ar',
  title: 'تقرير استلام الشحنات لشركات الشحن — داخلي',
  accent: '#B99755',
  boldText: false,
  sections: (['notes', 'kpis', 'insights', 'partial', 'missed', 'aging', 'trend', 'leadtime', 'stores', 'awaiting', 'collected'] as CarrierSectionId[]).map((id) => ({
    id,
    enabled: !['collected', 'awaiting'].includes(id),
  })),
  sheets: (['overview', 'summary', 'partial', 'stores', 'awaiting', 'changes', 'collected', 'trend', 'orders', 'history'] as CarrierSheetId[]).map((id) => ({
    id,
    enabled: true,
    name: CARRIER_SHEETS.find((c) => c.id === id)!.ar,
    columns: allCols(id),
  })),
  notes: '',
  maxRows: 30,
  compareColors: true,
};

export const defaultDesign = (audience: Audience) => (audience === 'internal' ? DEFAULT_INTERNAL_DESIGN : DEFAULT_EXTERNAL_DESIGN);

/** Fill in sections/sheets/columns a stored design does not know yet (older versions). */
export function normalizeDesign(d: Partial<CarrierDesign> | null | undefined, audience: Audience): CarrierDesign {
  const base = defaultDesign(audience);
  const src = d ?? {};
  const known = new Set(CARRIER_SECTIONS.map((s) => s.id));
  const sections = (Array.isArray(src.sections) ? src.sections : []).filter((s) => s && known.has(s.id)).map((s) => ({ id: s.id, enabled: !!s.enabled }));
  for (const s of base.sections) if (!sections.some((x) => x.id === s.id)) sections.push({ ...s });
  const knownSheets = new Set(CARRIER_SHEETS.map((s) => s.id));
  const sheets = (Array.isArray(src.sheets) ? src.sheets : [])
    .filter((s, i, arr) => s && knownSheets.has(s.id) && arr.findIndex((x) => x?.id === s.id) === i)
    .map((s) => {
      const cat = SHEET_COLUMNS[s.id as keyof typeof SHEET_COLUMNS];
      const cols = Array.isArray(s.columns) ? [...new Set(s.columns.filter((c) => !cat || cat.some((x) => x.id === c)))] : [];
      const def = base.sheets.find((b) => b.id === s.id)!;
      return { id: s.id, enabled: !!s.enabled, name: String(s.name || def.name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), columns: cat ? (cols.length ? cols : def.columns) : [] };
    });
  for (const s of base.sheets) if (!sheets.some((x) => x.id === s.id)) sheets.push({ ...s, columns: [...s.columns] });
  return {
    audience,
    language: src.language === 'en' ? 'en' : 'ar',
    title: typeof src.title === 'string' && src.title.trim() ? src.title.slice(0, 200) : base.title,
    accent: typeof src.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.accent) ? src.accent : base.accent,
    boldText: !!src.boldText,
    sections,
    sheets,
    notes: typeof src.notes === 'string' ? src.notes.slice(0, 5000) : '',
    maxRows: Math.max(5, Math.min(500, Number(src.maxRows) || base.maxRows)),
    compareColors: src.compareColors === undefined ? base.compareColors : !!src.compareColors,
  };
}

/** A saved Excel-builder layout with its own recipients, sent with the daily run. */
export interface CarrierProfile {
  id: number;
  name: string;
  audience: Audience;
  /** Companies included; empty = every active company. */
  companyIds: number[];
  design: CarrierDesign;
  emails: string[];
  /** Send it every day with the scheduled run. */
  daily: boolean;
  /** One file per company instead of one combined file. */
  perCompany: boolean;
  subject: string;
  createdAt: string;
  lastSentAt: string | null;
}

/** "( Naqel ( SA" → "naqelsa": how OTO delivery names are matched to a company. */
export function carrierAlias(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** "( Naqel ( SA" → "Naqel SA". */
export function carrierDisplayName(raw: string): string {
  return String(raw ?? '')
    .replace(/[()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CarrierRun {
  id: number;
  reportDate: string;
  trigger: 'schedule' | 'manual';
  status: 'running' | 'done' | 'partial' | 'failed';
  error: string;
  createdAt: string;
  finishedAt: string | null;
  extract: { orders: number; shipments: number; events: number; durationMs: number } | null;
  items: CarrierRunItem[];
}

export interface CarrierRunItem {
  id: number;
  audience: Audience;
  profileId: number | null;
  companyId: number | null;
  companyName: string;
  status: 'built' | 'sent' | 'failed' | 'skipped';
  emailTo: string[];
  messageId: string;
  error: string;
  files: string[];
  kpis: CarrierKpis | null;
}
