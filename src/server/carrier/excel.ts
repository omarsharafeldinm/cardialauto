import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';
import {
  CARRIER_SHEETS, SHEET_COLUMNS, type CarrierAnalysis, type CarrierDesign, type CarrierOverview, type ShipmentLine, type ShipmentRecord, type StoreAnalysis,
} from '../../shared/carrier.js';
import { fillTemplate } from '../lib/util.js';
import type { ShipmentEvent } from './repo.js';
import { fmtHours, labelFor } from './html.js';

const NAVY = 'FF1D213B';
const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
const VISIT = { full: ['Full', 'كامل'], partial: ['Partial', 'جزئي'], missed: ['Missed', 'لم تتم'], none: ['—', '—'] } as const;
const CHANGE = { better: ['▼ Improved', '▼ تحسّن'], same: ['= No change', '= بدون تغيير'], worse: ['▲ Worse', '▲ تراجع'] } as const;
const COMPARE = {
  collected: ['Collected since previous report', 'استُلمت منذ التقرير السابق'],
  waiting: ['Still waiting', 'ما زالت منتظرة'],
  overdue: ['Over target', 'تجاوزت المستهدف'],
  new: ['New since previous report', 'جديدة منذ التقرير السابق'],
} as const;
/** Light row fills for "today vs previous": green better, yellow unchanged, red worse. */
const ROW_FILL = { better: 'FFDCFCE7', same: 'FFFEF9C3', worse: 'FFFEE2E2', collected: 'FFDCFCE7', waiting: 'FFFEF9C3', overdue: 'FFFEE2E2', new: 'FFE0F2FE' } as const;

function fillRow(row: ExcelJS.Row, argbFill: string, cols: number) {
  for (let i = 1; i <= cols; i++) row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argbFill } };
}

type Lang = 'ar' | 'en';
type Col = { id: string; en: string; ar: string };

interface SheetCtx {
  lang: Lang;
  accent: string;
  bold: boolean;
}

function header(ws: ExcelJS.Worksheet, cols: Col[], ctx: SheetCtx, row = 1) {
  const r = ws.getRow(row);
  cols.forEach((c, i) => {
    const cell = r.getCell(i + 1);
    cell.value = ctx.lang === 'ar' ? c.ar : c.en;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { bottom: { style: 'medium', color: { argb: argb(ctx.accent) } } };
  });
  r.height = 30;
}

function widths(ws: ExcelJS.Worksheet, cols: Col[], rows: unknown[][]) {
  cols.forEach((c, i) => {
    const len = Math.max(String(c.ar).length, String(c.en).length * 0.8, ...rows.slice(0, 300).map((r) => String(r[i] ?? '').length));
    ws.getColumn(i + 1).width = Math.min(60, Math.max(9, Math.ceil(len * 1.1) + 2));
  });
}

/** A styled list sheet: navy header, zebra rows, filters, frozen header, right-to-left for Arabic. */
function listSheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: unknown[][], ctx: SheetCtx, style?: (row: ExcelJS.Row, data: unknown[]) => void) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, rightToLeft: ctx.lang === 'ar' }], properties: { tabColor: { argb: argb(ctx.accent) } } });
  header(ws, cols, ctx);
  rows.forEach((data, i) => {
    const row = ws.addRow(data);
    row.alignment = { vertical: 'middle', wrapText: false };
    row.font = { size: 10.5, bold: ctx.bold };
    if (i % 2 === 1) row.eachCell({ includeEmpty: true }, (c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8FC' } }));
    row.eachCell({ includeEmpty: true }, (c) => (c.border = { bottom: { style: 'hair', color: { argb: 'FFE4E6EF' } } }));
    style?.(row, data);
  });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  widths(ws, cols, rows);
  return ws;
}

function pick(cols: Col[], ids: string[]): Col[] {
  return ids.map((id) => cols.find((c) => c.id === id)).filter((c): c is Col => !!c);
}

const red = { argb: 'FFDC2626' };
const green = { argb: 'FF15803D' };

function markIdx(cols: Col[], id: string) {
  return cols.findIndex((c) => c.id === id) + 1;
}

function storeRow(s: StoreAnalysis, ids: string[], lang: Lang): unknown[] {
  const v: Record<string, unknown> = {
    code: s.code, name: s.name, region: s.region, supervisor: s.supervisor, awaitingNow: s.awaitingNow, overdueNow: s.overdueNow,
    oldestHours: s.oldestHours, ready: s.ready, collected: s.collected, leftBehind: s.leftBehind, visit: VISIT[s.visit][lang === 'ar' ? 1 : 0],
    lastVisitAt: s.lastVisitAt ?? '', avgPickupHours: s.avgPickupHours, leftBehindIds: s.leftBehindIds.join(', '),
    prevAwaiting: s.prevAwaiting ?? '',
    deltaAwaiting: s.prevAwaiting === undefined || s.prevAwaiting === null ? '' : s.awaitingNow - s.prevAwaiting > 0 ? `+${s.awaitingNow - s.prevAwaiting}` : s.awaitingNow - s.prevAwaiting,
    change: s.change ? CHANGE[s.change][lang === 'ar' ? 1 : 0] : '',
  };
  return ids.map((id) => v[id] ?? '');
}

function lineRow(s: ShipmentLine, ids: string[], lang: Lang): unknown[] {
  const v: Record<string, unknown> = {
    ...s,
    overdue: s.overdue ? (lang === 'ar' ? 'نعم' : 'Yes') : '',
    compare: s.compare ? COMPARE[s.compare][lang === 'ar' ? 1 : 0] : '',
    trackingUrl: s.trackingUrl ? { text: s.trackingUrl.replace(/^https?:\/\//, '').slice(0, 40), hyperlink: s.trackingUrl } : '',
  };
  return ids.map((id) => v[id] ?? '');
}

export interface CompanyData {
  analysis: CarrierAnalysis;
  orders: ShipmentRecord[];
  events: ShipmentEvent[];
}

export interface WorkbookInput {
  design: CarrierDesign;
  /** One company for the external report; every company for the internal one. */
  companies: CompanyData[];
  overview?: CarrierOverview;
  notes?: string;
}

const COMPANY_COL: Col = { id: 'company', en: 'Company', ar: 'الشركة' };

/**
 * The Excel report, built from the designer's sheet list (order, names, columns).
 * The internal report puts every company in the same sheets with a "Company" column so it can
 * be filtered; the external report holds one company only.
 */
export async function buildWorkbook(input: WorkbookInput): Promise<Buffer> {
  const { design } = input;
  const internal = design.audience === 'internal';
  const multi = internal || input.companies.length > 1;
  const colors = design.compareColors;
  const lang = design.language;
  const L = labelFor(lang);
  const ctx: SheetCtx = { lang, accent: design.accent, bold: design.boldText };
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cardial SCM Automation';
  wb.created = new Date();
  const cname = (a: CarrierAnalysis) => (lang === 'ar' && a.company.nameAr ? a.company.nameAr : a.company.name);
  const withCo = (cols: Col[]) => (multi ? [COMPANY_COL, ...cols] : cols);
  const fmtIn = (tz: string) => (ms: number | null) => (ms === null ? '' : DateTime.fromMillis(ms, { zone: tz }).toFormat('yyyy-MM-dd HH:mm'));

  for (const sheet of design.sheets.filter((s) => s.enabled)) {
    const title = (sheet.name || CARRIER_SHEETS.find((c) => c.id === sheet.id)!.ar).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || sheet.id;
    if (wb.getWorksheet(title)) continue;
    if (sheet.id === 'overview') {
      if (!internal || !input.overview) continue;
      overviewSheet(wb, title, input.overview, ctx, input.companies.map((c) => c.analysis), colors);
    } else if (sheet.id === 'summary') {
      summarySheet(wb, title, input, ctx);
    } else if (sheet.id === 'stores' || sheet.id === 'partial') {
      const base = pick(SHEET_COLUMNS[sheet.id], sheet.columns);
      const cols = withCo(base);
      const ids = base.map((c) => c.id);
      const stores = input.companies.flatMap(({ analysis: a }) =>
        (sheet.id === 'partial' ? a.stores.filter((s) => s.visit === 'partial' || s.visit === 'missed') : a.stores).map((s) => ({ a, s })),
      );
      const rows = stores.map(({ a, s }) => [...(multi ? [cname(a)] : []), ...storeRow(s, ids, lang)]);
      const di = markIdx(cols, 'deltaAwaiting');
      const ci = markIdx(cols, 'change');
      const li = markIdx(cols, 'leftBehind');
      const vi = markIdx(cols, 'visit');
      const oi = markIdx(cols, 'overdueNow');
      listSheet(wb, title, cols, rows, ctx, (row, data) => {
        const st = stores[row.number - 2]?.s;
        // Whole line coloured by the change since the previous report.
        if (colors && st?.change && sheet.id === 'stores') fillRow(row, ROW_FILL[st.change], cols.length);
        if (di && st?.change) row.getCell(di).font = { bold: true, color: st.change === 'better' ? green : st.change === 'worse' ? red : { argb: 'FFB45309' } };
        if (ci && st?.change) row.getCell(ci).font = { bold: true, color: st.change === 'better' ? green : st.change === 'worse' ? red : { argb: 'FFB45309' } };
        if (li && Number(data[li - 1]) > 0) row.getCell(li).font = { bold: true, color: red };
        if (oi && Number(data[oi - 1]) > 0) row.getCell(oi).font = { bold: true, color: red };
        if (vi) {
          const v = String(data[vi - 1]);
          const fill = v === VISIT.partial[0] || v === VISIT.partial[1] ? 'FFFEF3C7' : v === VISIT.missed[0] || v === VISIT.missed[1] ? 'FFFEE2E2' : v === VISIT.full[0] || v === VISIT.full[1] ? 'FFDCFCE7' : '';
          if (fill) row.getCell(vi).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
        }
      });
    } else if (sheet.id === 'awaiting' || sheet.id === 'collected' || sheet.id === 'changes') {
      const base = pick(SHEET_COLUMNS[sheet.id], sheet.columns);
      const cols = withCo(base);
      const ids = base.map((c) => c.id);
      const lines = input.companies.flatMap(({ analysis: a }) => (sheet.id === 'awaiting' ? a.awaiting : sheet.id === 'changes' ? (a.changes ?? []) : a.collected).map((l) => ({ a, l })));
      const cmp = markIdx(cols, 'compare');
      const oi = markIdx(cols, 'overdue');
      const hi = markIdx(cols, sheet.id === 'awaiting' ? 'ageHours' : 'pickupHours');
      listSheet(wb, title, cols, lines.map(({ a, l }) => [...(multi ? [cname(a)] : []), ...lineRow(l, ids, lang)]), ctx, (row) => {
        const ln = lines[row.number - 2]?.l;
        const over = ln?.overdue;
        // Each shipment coloured by its change: green collected, yellow waiting, red over target, blue new.
        if (colors && ln?.compare && sheet.id !== 'collected') fillRow(row, ROW_FILL[ln.compare], cols.length);
        if (cmp && ln?.compare) row.getCell(cmp).font = { bold: true, color: { argb: { collected: 'FF15803D', waiting: 'FFB45309', overdue: 'FFDC2626', new: 'FF0369A1' }[ln.compare] } };
        if (hi) row.getCell(hi).font = { bold: true, color: over ? red : green };
        if (oi && over) row.getCell(oi).font = { bold: true, color: red };
      });
    } else if (sheet.id === 'trend') {
      const cols: Col[] = withCo([
        { id: 'date', en: 'Date', ar: 'التاريخ' },
        { id: 'created', en: 'Shipments created', ar: 'شحنات منشأة' },
        { id: 'collected', en: 'Collected', ar: 'مستلمة' },
        { id: 'avg', en: 'Avg pickup (h)', ar: 'متوسط الاستلام (ساعة)' },
        { id: 'end', en: 'Awaiting at day end', ar: 'منتظرة بنهاية اليوم' },
      ]);
      const rows = input.companies.flatMap(({ analysis: a }) => a.trend.map((p) => [...(multi ? [cname(a)] : []), p.date, p.created, p.collected, p.avgPickupHours, p.awaitingEnd]));
      const ws = listSheet(wb, title, cols, rows, ctx);
      if (rows.length) {
        const off = multi ? 1 : 0;
        for (const [i, color] of [[2 + off, 'FFCBD2E3'], [3 + off, argb(design.accent)]] as const) {
          const col = ws.getColumn(i).letter;
          ws.addConditionalFormatting({ ref: `${col}2:${col}${rows.length + 1}`, rules: [{ type: 'dataBar', priority: 1, cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: color } } as never] });
        }
      }
    } else if (sheet.id === 'orders') {
      const base = pick(SHEET_COLUMNS.orders, sheet.columns);
      const rows = input.companies.flatMap(({ analysis: a, orders }) => {
        const fmt = fmtIn(a.timezone);
        return orders.map((o) => {
          const v: Record<string, unknown> = {
            ...o,
            orderAt: fmt(o.orderAt), shipmentAt: fmt(o.shipmentAt), pickedAt: fmt(o.pickedAt) + (o.pickedInferred && o.pickedAt ? ' *' : ''),
            outForDeliveryAt: fmt(o.outForDeliveryAt), deliveredAt: fmt(o.deliveredAt),
            pickupHours: o.pickedAt && o.shipmentAt ? Math.round((o.pickedAt - o.shipmentAt) / 360_000) / 10 : '',
            deliveryHours: o.deliveredAt && o.pickedAt ? Math.round((o.deliveredAt - o.pickedAt) / 360_000) / 10 : '',
            trackingUrl: o.trackingUrl ? { text: o.trackingUrl.replace(/^https?:\/\//, '').slice(0, 40), hyperlink: o.trackingUrl } : '',
          };
          return [...(multi ? [cname(a)] : []), ...base.map((c) => v[c.id] ?? '')];
        });
      });
      listSheet(wb, title, withCo(base), rows, ctx);
    } else if (sheet.id === 'history') {
      const base = pick(SHEET_COLUMNS.history, sheet.columns);
      const rows = input.companies.flatMap(({ analysis: a, events }) => {
        const fmt = fmtIn(a.timezone);
        return events.map((ev) => {
          const v: Record<string, unknown> = { ...ev, at: fmt(ev.at) };
          return [...(multi ? [cname(a)] : []), ...base.map((c) => v[c.id] ?? '')];
        });
      });
      listSheet(wb, title, withCo(base), rows, ctx);
    }
  }
  if (!wb.worksheets.length) summarySheet(wb, L('report').slice(0, 31), input, ctx);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** better/same/worse between two numbers (lowerIsBetter for waiting counts and hours). */
function cmpNum(now: number, before: number, lowerIsBetter: boolean): 'better' | 'same' | 'worse' {
  if (now === before) return 'same';
  return (now < before) === lowerIsBetter ? 'better' : 'worse';
}

function overviewSheet(wb: ExcelJS.Workbook, title: string, o: CarrierOverview, ctx: SheetCtx, analyses: CarrierAnalysis[] = [], colors = true) {
  const lang = ctx.lang;
  const cols: Col[] = [
    { id: 'company', en: 'Company', ar: 'الشركة' },
    { id: 'score', en: 'Score', ar: 'مؤشر الأداء' },
    { id: 'grade', en: 'Grade', ar: 'التقييم' },
    { id: 'awaiting', en: 'Awaiting now', ar: 'بانتظار الاستلام' },
    { id: 'prev', en: 'Awaiting (previous report)', ar: 'المنتظرة (السابق)' },
    { id: 'change', en: 'Trend', ar: 'الاتجاه' },
    { id: 'overdue', en: 'Over target', ar: 'متأخرة' },
    { id: 'oldest', en: 'Oldest (h)', ar: 'الأقدم (ساعة)' },
    { id: 'created', en: 'Created yesterday', ar: 'أُنشئت أمس' },
    { id: 'collected', en: 'Collected yesterday', ar: 'استُلمت أمس' },
    { id: 'rate', en: 'Collection rate %', ar: 'نسبة الاستلام %' },
    { id: 'avg', en: 'Avg pickup (h)', ar: 'متوسط الاستلام (ساعة)' },
    { id: 'ontime', en: 'On time %', ar: 'ضمن المستهدف %' },
    { id: 'partial', en: 'Partial stores', ar: 'استلام جزئي' },
    { id: 'left', en: 'Left behind', ar: 'شحنات متبقية' },
    { id: 'missed', en: 'Missed stores', ar: 'زيارات لم تتم' },
  ];
  const sorted = [...o.companies].sort((a, b) => (b.kpis.score ?? -1) - (a.kpis.score ?? -1));
  const prevOf = (id: number) => analyses.find((a) => a.company.id === id)?.previous?.kpis.awaitingNow ?? null;
  const changes = sorted.map((c) => (prevOf(c.id) === null ? null : cmpNum(c.kpis.awaitingNow, prevOf(c.id)!, true)));
  const rows = sorted.map((c, i) => [
    lang === 'ar' && c.nameAr ? c.nameAr : c.name, c.kpis.score, c.kpis.grade, c.kpis.awaitingNow, prevOf(c.id) ?? '', changes[i] ? CHANGE[changes[i]!][lang === 'ar' ? 1 : 0] : '', c.kpis.overdueNow, c.kpis.oldestHours, c.kpis.createdDay,
    c.kpis.collectedDay, c.kpis.collectionRate, c.kpis.avgPickupHours, c.kpis.onTimePct, c.kpis.storesPartial, c.kpis.leftBehind, c.kpis.storesMissed,
  ]);
  const t = o.totals;
  rows.push([lang === 'ar' ? 'الإجمالي' : 'Total', '', '', t.awaitingNow, '', '', t.overdueNow, '', t.createdDay, t.collectedDay, '', '', '', t.storesPartial, '', t.storesMissed]);
  const gradeFill: Record<string, string> = { A: 'FFDCFCE7', B: 'FFDCFCE7', C: 'FFFEF3C7', D: 'FFFEE2E2', E: 'FFFEE2E2' };
  const ws = listSheet(wb, title, cols, rows, ctx, (row, data) => {
    const ch = changes[row.number - 2];
    if (colors && ch) fillRow(row, ROW_FILL[ch], cols.length);
    const g = String(data[2]);
    if (gradeFill[g]) row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gradeFill[g] } };
    for (const i of [7, 14, 16]) if (Number(data[i - 1]) > 0) row.getCell(i).font = { bold: true, color: red };
    if (row.number === rows.length + 1) row.eachCell((c) => (c.font = { bold: true, color: { argb: 'FFFFFFFF' } }, c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }));
  });
  if (sorted.length) ws.addConditionalFormatting({ ref: `B2:B${sorted.length + 1}`, rules: [{ type: 'dataBar', priority: 1, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 100 }], color: { argb: argb(ctx.accent) } } as never] });
}

function summarySheet(wb: ExcelJS.Workbook, title: string, input: WorkbookInput, ctx: SheetCtx) {
  const { design } = input;
  const lang = ctx.lang;
  const L = labelFor(lang);
  const ws = wb.addWorksheet(title, { views: [{ rightToLeft: lang === 'ar', showGridLines: false }], properties: { tabColor: { argb: NAVY } } });
  ws.columns = [{ width: 34 }, { width: 20 }, { width: 20 }, { width: 18 }, { width: 18 }, { width: 18 }];
  const align = lang === 'ar' ? 'right' : 'left';
  const band = (r: number, text: string, size: number, color = 'FFFFFFFF') => {
    ws.mergeCells(r, 1, r, 6);
    const c = ws.getCell(r, 1);
    c.value = text;
    c.font = { bold: true, size, color: { argb: color } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { vertical: 'middle', horizontal: align, indent: 1 };
    ws.getRow(r).height = size * 2;
  };
  const first = input.companies[0]?.analysis;
  const single = design.audience === 'external' && first;
  const cname = (a: CarrierAnalysis) => (lang === 'ar' && a.company.nameAr ? a.company.nameAr : a.company.name);
  band(1, fillTemplate(design.title, { company: single ? cname(first) : L('overview'), date: first?.reportDate ?? '' }), 18);
  band(2, `${L('day')}: ${first?.reportDate ?? '—'}${single ? `   ·   ${L('target')}: ${first.company.slaHours}h   ·   ${L('score')}: ${first.kpis.score ?? '—'} (${first.kpis.grade})` : ''}`, 11, argb(design.accent));
  let r = 4;
  const section = (text: string, color = NAVY) => {
    ws.mergeCells(r, 1, r, 6);
    const c = ws.getCell(r, 1);
    c.value = text;
    c.font = { bold: true, size: 13, color: { argb: color } };
    c.alignment = { horizontal: align };
    c.border = { bottom: { style: 'medium', color: { argb: argb(design.accent) } } };
    r += 1;
  };
  const notes = (input.notes ?? design.notes ?? '').trim();
  if (notes) {
    section(L('notes'));
    ws.mergeCells(r, 1, r + 2, 6);
    const c = ws.getCell(r, 1);
    c.value = notes;
    c.alignment = { wrapText: true, vertical: 'top', horizontal: align };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBF0' } };
    r += 4;
  }
  const toneColor = { good: 'FF15803D', warn: 'FFB45309', bad: 'FFDC2626', info: 'FF0369A1' };
  for (const { analysis: a } of input.companies) {
    const k = a.kpis;
    if (!single) {
      band(r, `${cname(a)}   ·   ${L('score')}: ${k.score ?? '—'} (${k.grade})   ·   ${L('target')}: ${a.company.slaHours}h`, 13);
      r += 2;
    }
    section(lang === 'ar' ? 'المؤشرات الرئيسية' : 'Key figures');
    const pk = a.previous?.kpis;
    const kp: Array<[string, unknown, unknown, boolean?, unknown?, ('better' | 'same' | 'worse' | null)?]> = [
      [L('awaitingNow'), k.awaitingNow, '', false, pk?.awaitingNow ?? '', pk ? cmpNum(k.awaitingNow, pk.awaitingNow, true) : null],
      [L('overdueNow'), k.overdueNow, '', k.overdueNow > 0, pk?.overdueNow ?? '', pk ? cmpNum(k.overdueNow, pk.overdueNow, true) : null],
      [L('oldest'), fmtHours(k.oldestHours, lang), '', (k.oldestHours ?? 0) > a.company.slaHours],
      [L('createdDay'), k.createdDay, ''],
      [L('collectedDay'), k.collectedDay, a.baseline.collectedPerDay ?? '', false, pk?.collectedDay ?? '', pk ? cmpNum(k.collectedDay, pk.collectedDay, false) : null],
      [L('collectionRate'), k.collectionRate === null ? '—' : `${k.collectionRate}%`, a.baseline.collectionRate === null ? '' : `${a.baseline.collectionRate}%`, false, pk?.collectionRate == null ? '' : `${pk.collectionRate}%`, pk && k.collectionRate !== null && pk.collectionRate !== null ? cmpNum(k.collectionRate, pk.collectionRate, false) : null],
      [L('avgPickup'), fmtHours(k.avgPickupHours, lang), fmtHours(a.baseline.avgPickupHours, lang), false, pk ? fmtHours(pk.avgPickupHours, lang) : '', pk && k.avgPickupHours !== null && pk.avgPickupHours !== null ? cmpNum(k.avgPickupHours, pk.avgPickupHours, true) : null],
      [lang === 'ar' ? 'الوسيط / P90' : 'Median / P90', `${fmtHours(k.medianPickupHours, lang)} / ${fmtHours(k.p90PickupHours, lang)}`, ''],
      [L('onTime'), k.onTimePct === null ? '—' : `${k.onTimePct}%`, ''],
      ...(design.audience === 'internal' ? [[L('prep'), fmtHours(k.avgPrepHours, lang), ''] as [string, unknown, unknown]] : []),
      [L('delivered'), `${k.deliveredDay} · ${fmtHours(k.avgDeliveryHours, lang)}`, ''],
      [L('partialStores'), `${k.storesPartial} · ${k.leftBehind} ${L('leftBehind')}`, '', k.storesPartial > 0, pk ? `${pk.storesPartial} · ${pk.leftBehind}` : '', pk ? cmpNum(k.storesPartial, pk.storesPartial, true) : null],
      [L('missedStores'), k.storesMissed, '', k.storesMissed > 0, pk?.storesMissed ?? '', pk ? cmpNum(k.storesMissed, pk.storesMissed, true) : null],
    ];
    const hdr = ws.getRow(r);
    [lang === 'ar' ? 'المؤشر' : 'Measure', lang === 'ar' ? 'القيمة' : 'Value', lang === 'ar' ? 'متوسط الفترة' : 'Period average', ...(pk ? [lang === 'ar' ? `التقرير السابق (${a.previous!.reportDate})` : `Previous report (${a.previous!.reportDate})`, lang === 'ar' ? 'الاتجاه' : 'Trend'] : [])].forEach((h, i) => {
      const c = hdr.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      c.alignment = { horizontal: align };
    });
    r++;
    for (const [label, value, base, bad, prevVal, change] of kp) {
      const row = ws.getRow(r++);
      row.getCell(1).value = label;
      row.getCell(2).value = value as ExcelJS.CellValue;
      row.getCell(3).value = base as ExcelJS.CellValue;
      if (pk) {
        row.getCell(4).value = (prevVal ?? '') as ExcelJS.CellValue;
        row.getCell(5).value = change ? CHANGE[change][lang === 'ar' ? 1 : 0] : '';
      }
      row.getCell(1).font = { bold: true, color: { argb: 'FF475569' } };
      row.getCell(2).font = { bold: true, size: 12, color: bad ? red : { argb: NAVY } };
      row.eachCell((c) => {
        c.border = { bottom: { style: 'hair', color: { argb: 'FFE4E6EF' } } };
        c.alignment = { horizontal: align };
      });
      if (change && design.compareColors) fillRow(row, ROW_FILL[change], 5);
    }
    r++;
    section(L('insights'));
    for (const i of a.insights.filter((x) => !x.audience || x.audience === design.audience)) {
      ws.mergeCells(r, 1, r, 6);
      const c = ws.getCell(r, 1);
      const text = lang === 'ar' ? i.ar : i.en;
      c.value = `●  ${text}`;
      c.font = { color: { argb: toneColor[i.tone] }, bold: ctx.bold };
      c.alignment = { wrapText: true, vertical: 'top', horizontal: align };
      ws.getRow(r).height = Math.max(18, Math.ceil(text.length / 95) * 16);
      r++;
    }
    r++;
    for (const [label, list, color] of [
      [L('aging'), a.aging, 'FFDC2626'],
      [L('leadtime'), a.pickupBuckets, argb(design.accent)],
    ] as const) {
      section(label);
      const start = r;
      for (const b of list) {
        const row = ws.getRow(r++);
        row.getCell(1).value = lang === 'ar' ? b.labelAr : b.label;
        row.getCell(2).value = b.count;
        row.getCell(1).alignment = { horizontal: align };
      }
      if (list.length) ws.addConditionalFormatting({ ref: `B${start}:B${r - 1}`, rules: [{ type: 'dataBar', priority: 1, cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: color } } as never] });
      r++;
    }
    r++;
  }
}
