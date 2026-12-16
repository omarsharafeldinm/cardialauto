/**
 * Screens a user can be given access to. Administrators always see everything (including the
 * admin-only Schedule, Settings and Users pages, which are not listed here). A user whose
 * `screens` is null sees every screen; otherwise only the listed ones — enforced in the menu,
 * in the router and on the server for the API calls that belong to a screen.
 */
export const SCREENS = [
  { id: 'dashboard', path: '/', group: 'overview', en: 'Dashboard', ar: 'لوحة التحكم' },
  { id: 'analytics', path: '/analytics', group: 'analytics', en: 'Unified dashboard', ar: 'اللوحة الموحدة' },
  { id: 'ratings', path: '/analytics/ratings', group: 'analytics', en: 'Company ratings', ar: 'تقييم شركات الشحن' },
  { id: 'delivery', path: '/analytics/delivery', group: 'analytics', en: 'Delivery performance', ar: 'أداء التسليم' },
  { id: 'pickups', path: '/analytics/pickups', group: 'analytics', en: 'Pickups & collections', ar: 'الاستلام والتجميع' },
  { id: 'warehouse', path: '/analytics/warehouse', group: 'analytics', en: 'Warehouse', ar: 'المستودع' },
  { id: 'returns', path: '/analytics/returns', group: 'analytics', en: 'Failed deliveries & returns', ar: 'التسليم الفاشل والمرتجعات' },
  { id: 'stuck', path: '/analytics/stuck', group: 'analytics', en: 'Stuck shipments', ar: 'الشحنات المتعطلة' },
  { id: 'stores', path: '/analytics/stores', group: 'analytics', en: 'Store scorecards', ar: 'بطاقات أداء الفروع' },
  { id: 'supervisorsBoard', path: '/analytics/supervisors', group: 'analytics', en: 'Supervisors & regions', ar: 'المشرفون والأقاليم' },
  { id: 'areas', path: '/analytics/areas', group: 'analytics', en: 'Best company per area', ar: 'أفضل شركة لكل منطقة' },
  { id: 'demand', path: '/analytics/demand', group: 'analytics', en: 'Demand & operations', ar: 'الطلب والعمليات' },
  { id: 'shipments', path: '/analytics/shipments', group: 'analytics', en: 'Shipment explorer', ar: 'مستكشف الشحنات' },
  { id: 'reports', path: '/reports', group: 'overview', en: 'Hourly reports', ar: 'التقارير' },
  { id: 'designer', path: '/designer', group: 'overview', en: 'Report designer', ar: 'تصميم التقرير' },
  { id: 'deliveryReports', path: '/delivery-reports', group: 'overview', en: 'Delivery reports', ar: 'تقارير شركات الشحن' },
  { id: 'branches', path: '/branches', group: 'data', en: 'Branches', ar: 'الفروع' },
  { id: 'supervisors', path: '/supervisors', group: 'data', en: 'Supervisors', ar: 'المشرفون' },
  { id: 'regions', path: '/regions', group: 'data', en: 'Regions', ar: 'الأقاليم' },
  { id: 'carriers', path: '/carriers', group: 'data', en: 'Delivery companies', ar: 'شركات الشحن' },
  { id: 'recipients', path: '/recipients', group: 'data', en: 'Recipients', ar: 'المستلمون' },
  { id: 'activity', path: '/activity', group: 'system', en: 'Activity log', ar: 'سجل النشاط' },
] as const;

export type ScreenId = (typeof SCREENS)[number]['id'];
export const SCREEN_IDS: string[] = SCREENS.map((s) => s.id);

export const SCREEN_GROUPS = [
  { id: 'overview', en: 'Overview', ar: 'نظرة عامة' },
  { id: 'analytics', en: 'Analytics', ar: 'التحليلات' },
  { id: 'data', en: 'Data', ar: 'البيانات' },
  { id: 'system', en: 'System', ar: 'النظام' },
] as const;

/**
 * API calls that belong to screens. A call matching a rule is allowed when the user may open at
 * least one of the rule's screens. `write: true` rules only guard changes (POST/PUT/PATCH/DELETE):
 * lists such as branches or regions are read by many screens for names and labels.
 */
export const SCREEN_API: { screens: string[]; pattern: RegExp; write?: boolean }[] = [
  { screens: ['dashboard'], pattern: /^\/api\/dashboard\b/ },
  { screens: ['analytics'], pattern: /^\/api\/analytics\/overview\b/ },
  { screens: ['ratings'], pattern: /^\/api\/analytics\/ratings\b/ },
  { screens: ['delivery'], pattern: /^\/api\/analytics\/delivery\b/ },
  { screens: ['pickups'], pattern: /^\/api\/analytics\/pickups\b/ },
  { screens: ['warehouse'], pattern: /^\/api\/analytics\/warehouse\b/ },
  { screens: ['returns'], pattern: /^\/api\/analytics\/returns\b/ },
  { screens: ['stuck'], pattern: /^\/api\/analytics\/stuck\b/ },
  { screens: ['stores'], pattern: /^\/api\/analytics\/stores\b/ },
  { screens: ['supervisorsBoard'], pattern: /^\/api\/analytics\/supervisors\b/ },
  { screens: ['areas'], pattern: /^\/api\/analytics\/areas\b/ },
  { screens: ['demand'], pattern: /^\/api\/analytics\/demand\b/ },
  { screens: ['shipments', 'analytics', 'stuck', 'returns', 'stores', 'delivery', 'pickups', 'warehouse'], pattern: /^\/api\/analytics\/shipments\b/ },
  { screens: ['shipments', 'carriers', 'analytics'], pattern: /^\/api\/analytics\/monthly\b/ },
  { screens: ['dashboard', 'reports'], pattern: /^\/api\/reports\/run$/ },
  { screens: ['reports'], pattern: /^\/api\/reports\/(runs|data|drilldown)\b/ },
  { screens: ['designer', 'reports'], pattern: /^\/api\/reports\/preview\b/ },
  { screens: ['deliveryReports'], pattern: /^\/api\/carriers\/(preview|export|send|runs|profiles)\b/ },
  { screens: ['deliveryReports', 'carriers'], pattern: /^\/api\/carriers\/extract\b/ },
  { screens: ['carriers'], pattern: /^\/api\/carriers\/(companies|seen)\b/, write: true },
  { screens: ['branches'], pattern: /^\/api\/branches\/export\.csv/ },
  { screens: ['branches'], pattern: /^\/api\/(branches|integrations\/oto\/sync-branches)\b/, write: true },
  { screens: ['supervisors'], pattern: /^\/api\/supervisors\b/, write: true },
  { screens: ['regions'], pattern: /^\/api\/regions\b/, write: true },
  { screens: ['recipients'], pattern: /^\/api\/recipients\b/, write: true },
  { screens: ['activity'], pattern: /^\/api\/activity\b/ },
];

interface Who {
  role: string;
  screens?: string[] | null;
}

export function canSee(user: Who | null | undefined, screen: string): boolean {
  if (!user) return false;
  if (user.role === 'admin' || !user.screens) return true;
  return user.screens.includes(screen);
}

/** Whether a user may make an API call (checked on the server for every /api request). */
export function apiAllowed(user: Who, method: string, url: string): boolean {
  if (user.role === 'admin' || !user.screens) return true;
  const path = url.split('?')[0];
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  const rules = SCREEN_API.filter((r) => r.pattern.test(path) && (!r.write || write));
  return !rules.length || rules.some((r) => r.screens.some((s) => user.screens!.includes(s)));
}

/** Only known screen ids, without duplicates; null means "every screen". */
export function cleanScreens(v: unknown): string[] | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) return null;
  return [...new Set(v.map(String).filter((s) => SCREEN_IDS.includes(s)))];
}
