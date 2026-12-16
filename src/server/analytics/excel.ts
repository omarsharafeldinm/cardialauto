import ExcelJS from 'exceljs';
import { FAIL_REASONS } from '../../shared/carrier.js';
import { RATING_COMPONENTS, STAGES, type CompanyRef, type Metrics, type ShipmentLite } from '../../shared/analytics.js';

type Lang = 'ar' | 'en';
type Cell = string | number | null | undefined;
interface Col<T> {
  en: string;
  ar: string;
  v: (r: T) => Cell;
  w?: number;
}
export interface Table<T = any> {
  en: string;
  ar: string;
  cols: Col<T>[];
  rows: T[];
}

const NAVY = 'FF1D213B';
const ZEBRA = 'FFF7F8FC';
const iso = (t: number | null | undefined, tz: string) => (t ? new Date(t).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16) : '');

/** One styled sheet per table: title row, navy header, zebra rows, filters, frozen header, RTL for Arabic. */
export async function tablesWorkbook(title: string, subtitle: string, tables: Table[], lang: Lang): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cardial SCM Automation';
  const used = new Set<string>();
  for (const t of tables) {
    let name = (lang === 'ar' ? t.ar : t.en).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    for (let i = 2; used.has(name); i++) name = `${name.slice(0, 28)} ${i}`;
    used.add(name);
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: lang === 'ar', state: 'frozen', ySplit: 3 }] });
    ws.mergeCells(1, 1, 1, Math.max(1, t.cols.length));
    const head = ws.getCell(1, 1);
    head.value = `${title} — ${lang === 'ar' ? t.ar : t.en}`;
    head.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    head.alignment = { vertical: 'middle' };
    ws.getRow(1).height = 26;
    ws.getCell(2, 1).value = subtitle;
    ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF64748B' } };
    const hr = ws.getRow(3);
    t.cols.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = lang === 'ar' ? c.ar : c.en;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E3561' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      ws.getColumn(i + 1).width = c.w ?? Math.max(12, Math.min(40, (lang === 'ar' ? c.ar : c.en).length + 4));
    });
    hr.height = 30;
    t.rows.forEach((r, ri) => {
      const row = ws.addRow(t.cols.map((c) => {
        const v = c.v(r);
        return v === null || v === undefined ? '' : v;
      }));
      if (ri % 2) row.eachCell({ includeEmpty: true }, (cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } }));
    });
    if (t.rows.length) ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + t.rows.length, column: t.cols.length } };
    if (!t.rows.length) ws.addRow([lang === 'ar' ? 'لا توجد بيانات' : 'No data']);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ reusable column sets */

export const companyCol = <T extends { company: CompanyRef }>(lang: Lang): Col<T> => ({ en: 'Company', ar: 'الشركة', v: (r) => (lang === 'ar' && r.company.nameAr ? r.company.nameAr : r.company.name), w: 20 });

export function metricCols<T>(get: (r: T) => Metrics): Col<T>[] {
  return [
    { en: 'Shipments', ar: 'الشحنات', v: (r) => get(r).shipments },
    { en: 'Picked up', ar: 'مستلمة', v: (r) => get(r).picked },
    { en: 'Pickup on time %', ar: 'الاستلام في الموعد %', v: (r) => get(r).pickupOnTimePct },
    { en: 'Pickup median (h)', ar: 'وسيط الاستلام (س)', v: (r) => get(r).pickupMedianH },
    { en: 'Delivered', ar: 'مسلّمة', v: (r) => get(r).delivered },
    { en: 'Delivery median (h)', ar: 'وسيط التسليم (س)', v: (r) => get(r).deliveryMedianH },
    { en: 'Delivery p90 (h)', ar: 'التسليم 90% (س)', v: (r) => get(r).deliveryP90H },
    { en: 'Delivery on time %', ar: 'التسليم في الموعد %', v: (r) => get(r).deliveryOnTimePct },
    { en: 'First attempt %', ar: 'من أول محاولة %', v: (r) => get(r).firstAttemptPct },
    { en: 'Failed attempts', ar: 'محاولات فاشلة', v: (r) => get(r).failedAttempts },
    { en: 'Success %', ar: 'نجاح التسليم %', v: (r) => get(r).successPct },
    { en: 'Returned to origin', ar: 'مرتجعة للمصدر', v: (r) => get(r).rto },
    { en: 'RTO %', ar: 'نسبة الإرجاع %', v: (r) => get(r).rtoPct },
    { en: 'Customer returns', ar: 'مرتجعات العملاء', v: (r) => get(r).reverse },
    { en: 'Open', ar: 'مفتوحة', v: (r) => get(r).open },
    { en: 'Stuck', ar: 'متعطلة', v: (r) => get(r).stuck },
  ];
}

export function shipmentCols(lang: Lang, tz: string): Col<ShipmentLite>[] {
  const stage = (id: string) => STAGES.find((s) => s.id === id);
  const reason = (id: string) => FAIL_REASONS.find((r) => r.id === id);
  return [
    { en: 'Order', ar: 'الطلب', v: (r) => r.orderId, w: 16 },
    { en: 'Shipment no.', ar: 'رقم الشحنة', v: (r) => r.shipmentNumber, w: 18 },
    { en: 'Company', ar: 'الشركة', v: (r) => r.company, w: 16 },
    { en: 'Store code', ar: 'رمز الفرع', v: (r) => r.branchCode },
    { en: 'Store', ar: 'الفرع', v: (r) => r.branchName, w: 24 },
    { en: 'Region', ar: 'الإقليم', v: (r) => r.region },
    { en: 'Supervisor', ar: 'المشرف', v: (r) => r.supervisor, w: 18 },
    { en: 'City', ar: 'المدينة', v: (r) => r.city },
    { en: 'Stage', ar: 'المرحلة', v: (r) => (lang === 'ar' ? stage(r.stage)?.ar : stage(r.stage)?.en) ?? r.stage, w: 18 },
    { en: 'OTO status', ar: 'حالة OTO', v: (r) => r.status, w: 18 },
    { en: 'Last update', ar: 'آخر تحديث', v: (r) => iso(r.statusAt, tz), w: 17 },
    { en: 'Hours since update', ar: 'ساعات منذ التحديث', v: (r) => r.hoursSinceUpdate },
    { en: 'Shipment created', ar: 'إنشاء الشحنة', v: (r) => iso(r.shipmentAt, tz), w: 17 },
    { en: 'Picked up', ar: 'الاستلام', v: (r) => iso(r.pickedAt, tz), w: 17 },
    { en: 'Delivered', ar: 'التسليم', v: (r) => iso(r.deliveredAt, tz), w: 17 },
    { en: 'Age (h)', ar: 'العمر (س)', v: (r) => r.ageHours },
    { en: 'Failed attempts', ar: 'محاولات فاشلة', v: (r) => r.attempts },
    { en: 'Reason', ar: 'السبب', v: (r) => (r.failReason ? ((lang === 'ar' ? reason(r.failReason)?.ar : reason(r.failReason)?.en) ?? r.failReason) : '') },
    { en: 'Carrier text', ar: 'نص شركة الشحن', v: (r) => r.failText, w: 40 },
    { en: 'Amount', ar: 'المبلغ', v: (r) => r.amount },
    { en: 'Tracking', ar: 'التتبع', v: (r) => r.trackingUrl, w: 30 },
  ];
}

export const ratingCols = (lang: Lang) =>
  RATING_COMPONENTS.map((c) => ({ en: `${c.en} (score)`, ar: `${c.ar} (درجة)`, id: c.id })).map((c) => ({ en: c.en, ar: c.ar, id: c.id, lang }));
