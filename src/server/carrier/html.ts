import { DateTime } from 'luxon';
import type { CarrierAnalysis, CarrierDesign, CarrierOverview, CarrierSectionId, Insight, ShipmentLine, StoreAnalysis, VisitStatus } from '../../shared/carrier.js';
import { escapeHtml as e, fillTemplate } from '../lib/util.js';
import { fontFaceCss, logoDataUri } from '../report/assets.js';

type Lang = 'ar' | 'en';

const T: Record<string, [string, string]> = {
  report: ['Pickup performance report', 'تقرير أداء استلام الشحنات'],
  day: ['Day analysed', 'اليوم المحلل'],
  generated: ['Generated', 'تاريخ الإصدار'],
  target: ['Pickup target', 'المستهدف للاستلام'],
  score: ['Performance score', 'مؤشر الأداء'],
  awaitingNow: ['Awaiting pickup now', 'بانتظار الاستلام الآن'],
  overdueNow: ['Over target', 'تجاوزت المستهدف'],
  oldest: ['Oldest waiting', 'أقدم شحنة منتظرة'],
  collectedDay: ['Collected yesterday', 'استُلمت أمس'],
  createdDay: ['Created yesterday', 'أُنشئت أمس'],
  collectionRate: ['Collection rate', 'نسبة الاستلام'],
  avgPickup: ['Avg pickup time', 'متوسط مدة الاستلام'],
  onTime: ['Picked up on time', 'استلام ضمن المستهدف'],
  partialStores: ['Partial collections', 'استلام جزئي'],
  missedStores: ['Missed pickups', 'زيارات لم تتم'],
  prep: ['Store preparation', 'تجهيز الفرع'],
  delivered: ['Delivered yesterday', 'سُلّمت أمس'],
  vsAvg: ['vs avg', 'مقابل المتوسط'],
  stores: ['stores', 'فرع'],
  leftBehind: ['left behind', 'متبقية'],
  notes: ['Analyst notes', 'ملاحظات وتحليل'],
  insights: ['Key findings', 'أبرز الملاحظات'],
  aging: ['Awaiting pickup by age', 'أعمار الشحنات بانتظار الاستلام'],
  trend: ['Daily trend', 'الاتجاه اليومي'],
  trendCreated: ['Shipments created', 'شحنات منشأة'],
  trendCollected: ['Collected', 'مستلمة'],
  trendAvg: ['Avg pickup (h)', 'متوسط الاستلام (ساعة)'],
  leadtime: ['Pickup time distribution (yesterday)', 'توزيع مدة الاستلام (أمس)'],
  partial: ['Partial collections — driver came, shipments left behind', 'الاستلام الجزئي — حضر المندوب وبقيت شحنات'],
  internalTitle: ['Internal report — all delivery companies', 'التقرير الداخلي — جميع شركات الشحن'],
  partialHint: [
    'Shipments created before the driver’s last pickup at the store that were not collected: usually not prepared by the store staff.',
    'شحنات أُنشئت قبل آخر استلام للمندوب من الفرع ولم تُستلم: غالباً لم تُجهّز من موظفي الفرع.',
  ],
  partialHintExt: ['Shipments created before the driver’s last pickup at the store that were still not collected.', 'شحنات أُنشئت قبل آخر استلام للمندوب من الفرع وما زالت بانتظار الاستلام.'],
  missed: ['Missed pickups — ready shipments, no driver visit', 'زيارات لم تتم — شحنات جاهزة دون حضور المندوب'],
  missedHint: ['Stores with shipments created before the cut-off and nothing collected all day.', 'فروع لديها شحنات أُنشئت قبل وقت القطع ولم يُستلم منها شيء طوال اليوم.'],
  storePerf: ['Store performance', 'أداء الفروع'],
  awaitingList: ['Shipments awaiting pickup', 'الشحنات بانتظار الاستلام'],
  collectedList: ['Shipments collected yesterday', 'الشحنات المستلمة أمس'],
  store: ['Store', 'الفرع'],
  code: ['Code', 'الرمز'],
  region: ['Region', 'الإقليم'],
  supervisor: ['Supervisor', 'المشرف'],
  ready: ['Ready', 'جاهزة'],
  collected: ['Collected', 'مستلمة'],
  left: ['Left', 'متبقية'],
  visit: ['Visit', 'الزيارة'],
  lastPickup: ['Driver visit', 'زيارة المندوب'],
  waiting: ['Waiting', 'الانتظار'],
  order: ['Order', 'الطلب'],
  shipment: ['Shipment', 'الشحنة'],
  created: ['Created', 'الإنشاء'],
  pickedAt: ['Collected at', 'وقت الاستلام'],
  pickupTime: ['Pickup time', 'مدة الاستلام'],
  status: ['Status', 'الحالة'],
  ordersLeft: ['Orders left behind', 'الطلبات المتبقية'],
  awaitingCol: ['Awaiting', 'منتظرة'],
  oldestCol: ['Oldest', 'الأقدم'],
  avgPickupCol: ['Avg pickup', 'متوسط الاستلام'],
  more: ['more in the Excel file', 'المزيد في ملف Excel'],
  none: ['Nothing to show.', 'لا يوجد ما يُعرض.'],
  overview: ['Delivery companies overview', 'ملخص شركات الشحن'],
  company: ['Company', 'الشركة'],
  grade: ['Grade', 'التقييم'],
  footer: ['Cardial SCM Automation · generated automatically from OTO', 'Cardial SCM Automation · يُولّد تلقائياً من بيانات OTO'],
};
const VISIT: Record<VisitStatus, [string, string]> = { full: ['Full', 'كامل'], partial: ['Partial', 'جزئي'], missed: ['Missed', 'لم تتم'], none: ['—', '—'] };

export const labelFor = (lang: Lang) => (k: keyof typeof T) => T[k][lang === 'ar' ? 1 : 0];

export function fmtHours(h: number | null | undefined, lang: Lang): string {
  if (h === null || h === undefined) return '—';
  if (h >= 48) return lang === 'ar' ? `${Math.round(h / 2.4) / 10} يوم` : `${Math.round(h / 2.4) / 10} d`;
  return lang === 'ar' ? `${Math.round(h * 10) / 10} س` : `${Math.round(h * 10) / 10} h`;
}
const pctTxt = (v: number | null) => (v === null ? '—' : `${v}%`);
const companyName = (a: { name: string; nameAr: string }, lang: Lang) => (lang === 'ar' && a.nameAr ? a.nameAr : a.name);

/* ------------------------------------------------------------------ SVG charts */

function hbars(items: { label: string; value: number; color?: string }[], color: string, width = 520): string {
  const max = Math.max(1, ...items.map((i) => i.value));
  const rowH = 26;
  const labelW = 120;
  const barW = width - labelW - 50;
  const h = items.length * rowH + 6;
  const rows = items
    .map((it, i) => {
      const w = Math.max(it.value ? 4 : 0, Math.round((it.value / max) * barW));
      const y = i * rowH + 4;
      return `<text x="${labelW - 8}" y="${y + 15}" text-anchor="end" class="ax">${e(it.label)}</text>
        <rect x="${labelW}" y="${y}" width="${barW}" height="18" rx="9" fill="#EEF0F6"/>
        <rect x="${labelW}" y="${y}" width="${w}" height="18" rx="9" fill="${it.color ?? color}"/>
        <text x="${labelW + w + 8}" y="${y + 14}" class="val">${it.value}</text>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${h}" width="100%" direction="ltr" xmlns="http://www.w3.org/2000/svg">${rows}</svg>`;
}

function trendChart(a: CarrierAnalysis, accent: string, lang: Lang): string {
  const L = labelFor(lang);
  const W = 680;
  const H = 230;
  const pad = { l: 36, r: 40, t: 16, b: 40 };
  const n = a.trend.length || 1;
  const max = Math.max(1, ...a.trend.flatMap((p) => [p.created, p.collected]));
  const maxH = Math.max(1, ...a.trend.map((p) => p.avgPickupHours ?? 0));
  const cw = (W - pad.l - pad.r) / n;
  const bw = Math.min(22, cw / 3);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const yH = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / maxH);
  let bars = '';
  const pts: string[] = [];
  a.trend.forEach((p, i) => {
    const cx = pad.l + cw * i + cw / 2;
    bars += `<rect x="${cx - bw - 1}" y="${y(p.created)}" width="${bw}" height="${H - pad.b - y(p.created)}" rx="3" fill="#CBD2E3"/>`;
    bars += `<rect x="${cx + 1}" y="${y(p.collected)}" width="${bw}" height="${H - pad.b - y(p.collected)}" rx="3" fill="${accent}"/>`;
    bars += `<text x="${cx - bw / 2}" y="${y(p.created) - 4}" text-anchor="middle" class="sv">${p.created || ''}</text>`;
    bars += `<text x="${cx + 1 + bw / 2}" y="${y(p.collected) - 4}" text-anchor="middle" class="sv">${p.collected || ''}</text>`;
    bars += `<text x="${cx}" y="${H - pad.b + 16}" text-anchor="middle" class="ax">${DateTime.fromISO(p.date).toFormat('dd/MM')}</text>`;
    if (p.avgPickupHours !== null) pts.push(`${cx},${yH(p.avgPickupHours)}`);
  });
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#EEF0F6"/>`).join('');
  const line = pts.length
    ? `<polyline points="${pts.join(' ')}" fill="none" stroke="#DC2626" stroke-width="2.5" stroke-linejoin="round"/>` + pts.map((p) => `<circle cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="3.5" fill="#fff" stroke="#DC2626" stroke-width="2"/>`).join('')
    : '';
  const legend = `<g class="ax" transform="translate(${pad.l},${H - 8})">
      <rect width="10" height="10" y="-9" rx="2" fill="#CBD2E3"/><text x="14">${e(L('trendCreated'))}</text>
      <rect x="150" width="10" height="10" y="-9" rx="2" fill="${accent}"/><text x="164">${e(L('trendCollected'))}</text>
      <line x1="270" x2="290" y1="-4" y2="-4" stroke="#DC2626" stroke-width="2.5"/><text x="296">${e(L('trendAvg'))}</text></g>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" direction="ltr" xmlns="http://www.w3.org/2000/svg">${grid}${bars}${line}${legend}</svg>`;
}

function gauge(score: number | null, grade: string, accent: string): string {
  const v = score ?? 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const col = score === null ? '#94A3B8' : v >= 80 ? '#15803D' : v >= 60 ? '#D97706' : '#DC2626';
  return `<svg viewBox="0 0 90 90" width="92" height="92" xmlns="http://www.w3.org/2000/svg">
    <circle cx="45" cy="45" r="${r}" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="9"/>
    <circle cx="45" cy="45" r="${r}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 45 45)"/>
    <text x="45" y="45" text-anchor="middle" font-size="24" font-weight="700" fill="#fff">${score ?? '—'}</text>
    <text x="45" y="62" text-anchor="middle" font-size="12" fill="${accent}">${e(grade)}</text></svg>`;
}

/* ------------------------------------------------------------------ pieces */

function delta(cur: number | null, base: number | null, lowerIsBetter: boolean, lang: Lang): string {
  if (cur === null || base === null || base === 0) return '';
  const d = Math.round(((cur - base) / Math.abs(base)) * 100);
  if (Math.abs(d) < 2) return `<span class="d flat">= ${labelFor(lang)('vsAvg')}</span>`;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return `<span class="d ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}% ${labelFor(lang)('vsAvg')}</span>`;
}

function kpiCards(a: CarrierAnalysis, lang: Lang): string {
  const L = labelFor(lang);
  const k = a.kpis;
  const card = (label: string, value: string, tone: string, sub = '') => `<div class="kpi ${tone}"><div class="kl">${e(label)}</div><div class="kv">${value}</div><div class="ks">${sub}</div></div>`;
  return `<div class="kpis">
    ${card(L('awaitingNow'), String(k.awaitingNow), k.overdueNow ? 'warn' : 'neutral', `${k.storesAwaiting} ${e(L('stores'))}`)}
    ${card(L('overdueNow'), String(k.overdueNow), k.overdueNow ? 'bad' : 'good', `> ${a.company.slaHours} ${lang === 'ar' ? 'ساعة' : 'h'}`)}
    ${card(L('oldest'), fmtHours(k.oldestHours, lang), (k.oldestHours ?? 0) > a.company.slaHours ? 'bad' : 'neutral')}
    ${card(L('collectedDay'), String(k.collectedDay), 'neutral', `${e(L('createdDay'))}: ${k.createdDay} ${delta(k.collectedDay, a.baseline.collectedPerDay, false, lang)}`)}
    ${card(L('collectionRate'), pctTxt(k.collectionRate), (k.collectionRate ?? 100) >= 90 ? 'good' : (k.collectionRate ?? 100) >= 70 ? 'warn' : 'bad', delta(k.collectionRate, a.baseline.collectionRate, false, lang))}
    ${card(L('avgPickup'), fmtHours(k.avgPickupHours, lang), (k.avgPickupHours ?? 0) > a.company.slaHours ? 'bad' : 'neutral', delta(k.avgPickupHours, a.baseline.avgPickupHours, true, lang))}
    ${card(L('onTime'), pctTxt(k.onTimePct), (k.onTimePct ?? 100) >= 90 ? 'good' : (k.onTimePct ?? 100) >= 70 ? 'warn' : 'bad', `P90: ${fmtHours(k.p90PickupHours, lang)}`)}
    ${card(L('partialStores'), String(k.storesPartial), k.storesPartial ? 'warn' : 'good', `${k.leftBehind} ${e(L('leftBehind'))} · ${e(L('missedStores'))}: ${k.storesMissed}`)}
  </div>
  <div class="minis">
    <span>${e(L('prep'))}: <b>${fmtHours(k.avgPrepHours, lang)}</b></span>
    <span>${e(L('delivered'))}: <b>${k.deliveredDay}</b> · ${fmtHours(k.avgDeliveryHours, lang)}</span>
    <span>${lang === 'ar' ? 'الوسيط' : 'Median'}: <b>${fmtHours(k.medianPickupHours, lang)}</b></span>
  </div>`;
}

function insightsList(all: Insight[], lang: Lang, audience: CarrierDesign['audience']): string {
  const items = all.filter((i) => !i.audience || i.audience === audience);
  if (!items.length) return `<p class="muted">${e(labelFor(lang)('none'))}</p>`;
  return `<ul class="ins">${items.map((i) => `<li class="${i.tone}"><span class="dot"></span>${e(lang === 'ar' ? i.ar : i.en)}</li>`).join('')}</ul>`;
}

function table(head: string[], rows: string[][], cls = ''): string {
  return `<table class="t ${cls}"><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function more(total: number, shown: number, lang: Lang): string {
  return total > shown ? `<p class="more">+${total - shown} ${e(labelFor(lang)('more'))}</p>` : '';
}

const visitPill = (v: VisitStatus, lang: Lang) => `<span class="pill v-${v}">${e(VISIT[v][lang === 'ar' ? 1 : 0])}</span>`;

function storeTable(rows: StoreAnalysis[], lang: Lang, max: number, kind: 'partial' | 'missed' | 'all', internal = true): string {
  const L = labelFor(lang);
  if (!rows.length) return `<p class="muted">${e(L('none'))}</p>`;
  const shown = rows.slice(0, max);
  if (kind === 'partial')
    return (
      table(
        [L('code'), L('store'), L('region'), L('ready'), L('collected'), L('left'), L('lastPickup'), L('ordersLeft')],
        shown.map((s) => [e(s.code), e(s.name), e(s.region), String(s.ready), `<b class="g">${s.collected}</b>`, `<b class="r">${s.leftBehind}</b>`, e((s.lastVisitAt ?? '').slice(11)), `<span class="ids">${e(s.leftBehindIds.slice(0, 6).join(', '))}${s.leftBehindIds.length > 6 ? '…' : ''}</span>`]),
        'compact',
      ) + more(rows.length, shown.length, lang)
    );
  if (kind === 'missed')
    return (
      table(
        [L('code'), L('store'), L('region'), ...(internal ? [L('supervisor')] : []), L('ready'), L('awaitingCol'), L('oldestCol')],
        shown.map((s) => [e(s.code), e(s.name), e(s.region), ...(internal ? [e(s.supervisor)] : []), `<b class="r">${s.ready}</b>`, String(s.awaitingNow), fmtHours(s.oldestHours, lang)]),
        'compact',
      ) + more(rows.length, shown.length, lang)
    );
  return (
    table(
      [L('code'), L('store'), L('region'), ...(internal ? [L('supervisor')] : []), L('awaitingCol'), L('overdueNow'), L('oldestCol'), L('ready'), L('collected'), L('left'), L('visit'), L('avgPickupCol')],
      shown.map((s) => [
        e(s.code), e(s.name), e(s.region), ...(internal ? [e(s.supervisor)] : []), String(s.awaitingNow), s.overdueNow ? `<b class="r">${s.overdueNow}</b>` : '0', fmtHours(s.oldestHours, lang),
        String(s.ready), String(s.collected), s.leftBehind ? `<b class="r">${s.leftBehind}</b>` : '0', visitPill(s.visit, lang), fmtHours(s.avgPickupHours, lang),
      ]),
      'compact',
    ) + more(rows.length, shown.length, lang)
  );
}

function shipmentTable(rows: ShipmentLine[], lang: Lang, max: number, kind: 'awaiting' | 'collected'): string {
  const L = labelFor(lang);
  if (!rows.length) return `<p class="muted">${e(L('none'))}</p>`;
  const shown = rows.slice(0, max);
  const body =
    kind === 'awaiting'
      ? table(
          [L('order'), L('shipment'), L('code'), L('store'), L('status'), L('created'), L('waiting')],
          shown.map((s) => [e(s.orderId), e(s.shipmentNumber), e(s.branchCode), e(s.branchName), e(s.status), e(s.shipmentAt ?? ''), `<b class="${s.overdue ? 'r' : ''}">${fmtHours(s.ageHours, lang)}</b>`]),
          'compact',
        )
      : table(
          [L('order'), L('shipment'), L('code'), L('store'), L('created'), L('pickedAt'), L('pickupTime')],
          shown.map((s) => [e(s.orderId), e(s.shipmentNumber), e(s.branchCode), e(s.branchName), e(s.shipmentAt ?? ''), e(s.pickedAt ?? '') + (s.inferred ? ' *' : ''), `<b class="${s.overdue ? 'r' : 'g'}">${fmtHours(s.pickupHours, lang)}</b>`]),
          'compact',
        );
  return body + more(rows.length, shown.length, lang);
}

function css(accent: string, family: string, dir: 'rtl' | 'ltr', bold: boolean): string {
  return `
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:A4;margin:0}
  html,body{font-family:'${family}',sans-serif;color:#1D213B;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{direction:${dir};font-size:11.5px;line-height:1.5}
  #report{width:794px;background:#fff}
  .band{background:#1D213B;color:#fff;padding:26px 34px 22px;display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:5px solid ${accent}}
  .band .logo{height:24px}
  .band h1{font-size:22px;font-weight:700;line-height:1.25}
  .band .co{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:${accent};font-weight:700;margin-bottom:4px}
  .band .meta{font-size:11px;color:#C9CDE0;margin-top:6px;display:flex;gap:14px;flex-wrap:wrap}
  .band .meta b{color:#fff;font-weight:500}
  .wrap{padding:22px 30px 10px}
  section{margin-bottom:18px;break-inside:avoid}
  section.long{break-inside:auto}
  h2{font-size:14px;font-weight:700;margin-bottom:8px;display:flex;align-items:center;gap:8px}
  h2:before{content:'';width:4px;height:16px;border-radius:2px;background:${accent};display:inline-block}
  .hint{font-size:10.5px;color:#64748B;margin:-4px 0 8px}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
  .kpi{border:1px solid #E4E6EF;border-radius:14px;padding:11px 13px;background:#fff;position:relative;overflow:hidden}
  .kpi:before{content:'';position:absolute;inset-inline-start:0;top:0;bottom:0;width:4px;background:#CBD2E3}
  .kpi.good:before{background:#15803D}.kpi.warn:before{background:#D97706}.kpi.bad:before{background:#DC2626}.kpi.neutral:before{background:${accent}}
  .kl{font-size:10.5px;color:#64748B;font-weight:500}
  .kv{font-size:24px;font-weight:700;line-height:1.25;margin-top:2px}
  .kpi.bad .kv{color:#DC2626}.kpi.good .kv{color:#15803D}.kpi.warn .kv{color:#B45309}
  .ks{font-size:10px;color:#64748B;min-height:14px}
  .d{font-weight:700;margin-inline-start:4px}.d.up{color:#15803D}.d.down{color:#DC2626}.d.flat{color:#64748B}
  .minis{display:flex;gap:18px;margin-top:9px;font-size:11px;color:#475569;background:#F6F7FB;border-radius:10px;padding:7px 12px}
  .notes{background:#FFFBF0;border:1px solid #F1E3BF;border-inline-start:4px solid ${accent};border-radius:12px;padding:11px 14px;white-space:pre-wrap;font-size:12px}
  .ins{list-style:none;display:grid;gap:6px}
  .ins li{display:flex;gap:9px;align-items:flex-start;background:#F8F9FC;border-radius:10px;padding:7px 11px}
  .ins .dot{width:9px;height:9px;border-radius:50%;margin-top:5px;flex-shrink:0;background:#94A3B8}
  .ins .good .dot{background:#15803D}.ins .warn .dot{background:#D97706}.ins .bad .dot{background:#DC2626}.ins .info .dot{background:#0369A1}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .box{border:1px solid #E4E6EF;border-radius:14px;padding:12px 14px}
  svg .ax{font-size:11px;fill:#64748B;font-family:'${family}',sans-serif}
  svg .val,svg .sv{font-size:11px;fill:#1D213B;font-weight:700;font-family:'${family}',sans-serif}
  .t{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #E4E6EF;border-radius:12px;overflow:hidden}
  .t th{background:#F0EBDF;color:#1D213B;font-weight:700;font-size:10.5px;padding:7px 8px;text-align:start;border-bottom:2px solid ${accent}}
  .t td{padding:6px 8px;border-bottom:1px solid #EEF0F6;font-size:10.5px;vertical-align:top}
  .t tr:nth-child(even) td{background:#FAFAFD}
  .t tr:last-child td{border-bottom:none}
  .t .ids{font-size:9.5px;color:#475569;direction:ltr;unicode-bidi:embed}
  b.r{color:#DC2626}b.g{color:#15803D}
  .pill{display:inline-block;padding:1px 9px;border-radius:999px;font-size:10px;font-weight:700}
  .v-full{background:#DCFCE7;color:#15803D}.v-partial{background:#FEF3C7;color:#B45309}.v-missed{background:#FEE2E2;color:#DC2626}.v-none{background:#F1F5F9;color:#64748B}
  .muted{color:#94A3B8}
  .more{font-size:10.5px;color:#64748B;margin-top:5px}
  .foot{padding:10px 30px 18px;font-size:10px;color:#94A3B8;display:flex;justify-content:space-between;border-top:1px solid #EEF0F6;margin-top:6px}
  .ov td.n{font-weight:700;font-size:12px}
  .pb{break-before:page;height:0}
  .band.small{padding:18px 30px 14px}.band.small h1{font-size:19px}
  .gr{display:inline-flex;width:26px;height:26px;border-radius:50%;align-items:center;justify-content:center;color:#fff;font-weight:700}
  ${bold ? '#report,#report *{font-weight:700!important}' : ''}
  `;
}

function shell(lang: Lang, design: CarrierDesign, inner: string, band: string): string {
  const { css: fonts, family } = fontFaceCss('ibm-plex-sans-arabic');
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><style>${fonts}${css(design.accent, family, dir, design.boldText)}</style></head>
<body><div id="report">${band}<div class="wrap">${inner}</div><div class="foot"><span>${e(labelFor(lang)('footer'))}</span><span>${e(DateTime.now().toFormat('yyyy'))} © Cardial</span></div></div></body></html>`;
}

function companyBand(a: CarrierAnalysis, design: CarrierDesign, small = false): string {
  const lang = design.language;
  const L = labelFor(lang);
  const name = companyName(a.company, lang);
  const title = fillTemplate(design.title, { company: name, date: a.reportDate });
  const gen = DateTime.fromISO(a.generatedAt, { setZone: true });
  return `<div class="band${small ? ' small' : ''}"><div>
      <div class="co"><span style="width:10px;height:10px;border-radius:50%;background:${e(a.company.color)};display:inline-block;border:2px solid #fff"></span>${e(name)}</div>
      <h1>${e(small ? name : title)}</h1>
      <div class="meta"><span>${e(L('day'))}: <b>${e(a.reportDate)}</b></span><span>${e(L('generated'))}: <b>${e(gen.toFormat('yyyy-MM-dd HH:mm'))}</b></span><span>${e(L('target'))}: <b>${a.company.slaHours} ${lang === 'ar' ? 'ساعة' : 'h'}</b></span></div>
    </div>
    <div style="display:flex;align-items:center;gap:16px">${gauge(a.kpis.score, a.kpis.grade, design.accent)}${small ? '' : `<img class="logo" src="${logoDataUri('wordmark-white')}">`}</div></div>`;
}

function companyBody(a: CarrierAnalysis, design: CarrierDesign, noteText: string): string {
  const lang = design.language;
  const L = labelFor(lang);
  const max = design.maxRows;
  const sec: Record<CarrierSectionId, () => string> = {
    notes: () => (noteText ? `<section><h2>${e(L('notes'))}</h2><div class="notes">${e(noteText)}</div></section>` : ''),
    kpis: () => `<section>${kpiCards(a, lang)}</section>`,
    insights: () => `<section><h2>${e(L('insights'))}</h2>${insightsList(a.insights, lang, design.audience)}</section>`,
    aging: () =>
      `<section><h2>${e(L('aging'))}</h2><div class="box">${hbars(
        a.aging.map((b, i) => ({ label: lang === 'ar' ? b.labelAr : b.label, value: b.count, color: i < 2 ? '#15803D' : i < 3 ? '#D97706' : '#DC2626' })),
        design.accent,
        700,
      )}</div></section>`,
    trend: () => `<section><h2>${e(L('trend'))}</h2><div class="box">${trendChart(a, design.accent, lang)}</div></section>`,
    leadtime: () =>
      `<section><h2>${e(L('leadtime'))}</h2><div class="box">${hbars(
        a.pickupBuckets.map((b, i) => ({ label: lang === 'ar' ? b.labelAr : b.label, value: b.count, color: i < 3 ? '#15803D' : i < 4 ? '#D97706' : '#DC2626' })),
        design.accent,
        700,
      )}</div></section>`,
    partial: () =>
      `<section class="long"><h2>${e(L('partial'))}</h2><p class="hint">${e(L(design.audience === 'internal' ? 'partialHint' : 'partialHintExt'))}</p>${storeTable(a.stores.filter((s) => s.visit === 'partial'), lang, max, 'partial')}</section>`,
    missed: () =>
      `<section class="long"><h2>${e(L('missed'))}</h2><p class="hint">${e(L('missedHint'))}</p>${storeTable(a.stores.filter((s) => s.visit === 'missed'), lang, max, 'missed', design.audience === 'internal')}</section>`,
    stores: () => `<section class="long"><h2>${e(L('storePerf'))}</h2>${storeTable(a.stores, lang, max, 'all', design.audience === 'internal')}</section>`,
    awaiting: () => `<section class="long"><h2>${e(L('awaitingList'))} (${a.awaiting.length})</h2>${shipmentTable(a.awaiting, lang, max, 'awaiting')}</section>`,
    collected: () => `<section class="long"><h2>${e(L('collectedList'))} (${a.collected.length})</h2>${shipmentTable(a.collected, lang, max, 'collected')}</section>`,
  };
  return design.sections
    .filter((s) => s.enabled)
    .map((s) => sec[s.id]?.() ?? '')
    .join('');
}

/** The report for one delivery company (PDF, and the designer preview). */
export function carrierReportHtml(a: CarrierAnalysis, design: CarrierDesign, notes?: string): string {
  return shell(design.language, design, companyBody(a, design, (notes ?? design.notes ?? '').trim()), companyBand(a, design));
}

/** Cardial's internal report: the overview of every company, then each company in full. */
export function internalReportHtml(o: CarrierOverview, analyses: CarrierAnalysis[], design: CarrierDesign, notes?: string): string {
  const noteText = (notes ?? design.notes ?? '').trim();
  const { band, inner } = overviewParts(o, design, noteText);
  const companies = analyses.map((a) => `<div class="pb"></div>${companyBand(a, design, true)}<div class="wrap">${companyBody(a, design, '')}</div>`).join('');
  return shell(design.language, design, `${inner}</div>${companies}<div>`, band);
}

function overviewParts(o: CarrierOverview, design: CarrierDesign, noteText: string): { band: string; inner: string } {
  const lang = design.language;
  const L = labelFor(lang);
  const band = `<div class="band"><div><div class="co">${e(L('internalTitle'))}</div><h1>${e(fillTemplate(design.title, { company: L('overview'), date: o.reportDate }))}</h1>
      <div class="meta"><span>${e(L('day'))}: <b>${e(o.reportDate)}</b></span><span>${e(L('generated'))}: <b>${e(DateTime.fromISO(o.generatedAt, { setZone: true }).toFormat('yyyy-MM-dd HH:mm'))}</b></span></div></div>
      <img class="logo" src="${logoDataUri('wordmark-white')}"></div>`;
  const t = o.totals;
  const card = (label: string, v: number, tone: string) => `<div class="kpi ${tone}"><div class="kl">${e(label)}</div><div class="kv">${v}</div><div class="ks"></div></div>`;
  const gradeColor = (g: string) => (g === 'A' || g === 'B' ? '#15803D' : g === 'C' ? '#D97706' : g === '—' ? '#94A3B8' : '#DC2626');
  const rows = [...o.companies]
    .sort((a, b) => (b.kpis.score ?? -1) - (a.kpis.score ?? -1))
    .map((c) => [
      `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${e(c.color)};margin-inline-end:6px"></span><b>${e(companyName(c, lang))}</b>`,
      `<span class="gr" style="background:${gradeColor(c.kpis.grade)}">${e(c.kpis.grade)}</span> ${c.kpis.score ?? '—'}`,
      String(c.kpis.awaitingNow),
      c.kpis.overdueNow ? `<b class="r">${c.kpis.overdueNow}</b>` : '0',
      fmtHours(c.kpis.oldestHours, lang),
      String(c.kpis.collectedDay),
      pctTxt(c.kpis.collectionRate),
      fmtHours(c.kpis.avgPickupHours, lang),
      pctTxt(c.kpis.onTimePct),
      c.kpis.storesPartial ? `<b class="r">${c.kpis.storesPartial}</b>` : '0',
      c.kpis.storesMissed ? `<b class="r">${c.kpis.storesMissed}</b>` : '0',
    ]);
  const inner = `${noteText ? `<section><h2>${e(L('notes'))}</h2><div class="notes">${e(noteText)}</div></section>` : ''}
    <section><div class="kpis">${card(L('awaitingNow'), t.awaitingNow, t.overdueNow ? 'warn' : 'neutral')}${card(L('overdueNow'), t.overdueNow, t.overdueNow ? 'bad' : 'good')}${card(L('collectedDay'), t.collectedDay, 'neutral')}${card(L('partialStores'), t.storesPartial, t.storesPartial ? 'warn' : 'good')}</div></section>
    <section><h2>${e(L('overview'))}</h2>${table(
      [L('company'), L('score'), L('awaitingCol'), L('overdueNow'), L('oldestCol'), L('collected'), L('collectionRate'), L('avgPickupCol'), L('onTime'), L('partialStores'), L('missedStores')],
      rows,
      'ov',
    )}</section>
    <section><h2>${e(L('awaitingNow'))}</h2><div class="box">${hbars(
      o.companies.map((c) => ({ label: companyName(c, lang), value: c.kpis.awaitingNow, color: c.color })),
      design.accent,
      700,
    )}</div></section>`;
  return { band, inner };
}

/* ------------------------------------------------------------------ e-mail body */

/** E-mail-safe HTML (tables + inline styles, no SVG) summarising one company's report. */
export function carrierEmailHtml(a: CarrierAnalysis, design: CarrierDesign, notes: string | undefined, attachments: string[]): string {
  const lang = design.language;
  const L = labelFor(lang);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const align = lang === 'ar' ? 'right' : 'left';
  const name = companyName(a.company, lang);
  const k = a.kpis;
  const title = fillTemplate(design.title, { company: name, date: a.reportDate });
  const cell = (label: string, value: string, color = '#1D213B') =>
    `<td style="padding:10px;border:1px solid #E4E6EF;border-radius:10px;background:#fff;width:25%"><div style="font-size:11px;color:#64748B">${e(label)}</div><div style="font-size:22px;font-weight:700;color:${color}">${value}</div></td>`;
  const partial = a.stores.filter((s) => s.visit === 'partial' || s.visit === 'missed').slice(0, 15);
  const tone: Record<Insight['tone'], string> = { good: '#15803D', warn: '#D97706', bad: '#DC2626', info: '#0369A1' };
  const noteText = (notes ?? design.notes ?? '').trim();
  return `<!doctype html><html dir="${dir}"><body style="margin:0;background:#F4F5FA;font-family:Tahoma,Arial,sans-serif;color:#1D213B">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FA;padding:20px 0"><tr><td align="center">
  <table width="680" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;overflow:hidden;direction:${dir};text-align:${align}">
    <tr><td style="background:#1D213B;padding:22px 26px;border-bottom:4px solid ${design.accent}">
      <div style="color:${design.accent};font-size:13px;font-weight:700">${e(name)}</div>
      <div style="color:#fff;font-size:20px;font-weight:700;margin-top:4px">${e(title)}</div>
      <div style="color:#C9CDE0;font-size:12px;margin-top:6px">${e(L('day'))}: ${e(a.reportDate)} · ${e(L('score'))}: <b style="color:#fff">${k.score ?? '—'} (${e(k.grade)})</b></div>
    </td></tr>
    <tr><td style="padding:20px 22px">
      ${noteText ? `<div style="background:#FFFBF0;border:1px solid #F1E3BF;border-radius:10px;padding:10px 14px;margin-bottom:16px;white-space:pre-wrap;font-size:13px"><b>${e(L('notes'))}</b><br>${e(noteText)}</div>` : ''}
      <table width="100%" cellspacing="6" cellpadding="0"><tr>
        ${cell(L('awaitingNow'), String(k.awaitingNow), k.overdueNow ? '#B45309' : '#1D213B')}
        ${cell(L('overdueNow'), String(k.overdueNow), k.overdueNow ? '#DC2626' : '#15803D')}
        ${cell(L('collectedDay'), String(k.collectedDay))}
        ${cell(L('collectionRate'), pctTxt(k.collectionRate))}
      </tr><tr>
        ${cell(L('avgPickup'), fmtHours(k.avgPickupHours, lang))}
        ${cell(L('onTime'), pctTxt(k.onTimePct))}
        ${cell(L('partialStores'), String(k.storesPartial), k.storesPartial ? '#B45309' : '#15803D')}
        ${cell(L('missedStores'), String(k.storesMissed), k.storesMissed ? '#DC2626' : '#15803D')}
      </tr></table>
      <h3 style="font-size:15px;margin:18px 0 8px">${e(L('insights'))}</h3>
      ${a.insights.filter((i) => !i.audience || i.audience === design.audience).map((i) => `<div style="padding:7px 10px;margin-bottom:5px;background:#F8F9FC;border-${align}:4px solid ${tone[i.tone]};border-radius:6px;font-size:13px">${e(lang === 'ar' ? i.ar : i.en)}</div>`).join('')}
      ${
        partial.length
          ? `<h3 style="font-size:15px;margin:18px 0 8px">${e(L('partialStores'))} / ${e(L('missedStores'))}</h3>
      <table width="100%" cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-size:12px">
        <tr style="background:#F0EBDF">${[L('code'), L('store'), L('ready'), L('collected'), L('left'), L('visit')].map((h) => `<th style="text-align:${align};border-bottom:2px solid ${design.accent}">${e(h)}</th>`).join('')}</tr>
        ${partial.map((s) => `<tr><td style="border-bottom:1px solid #EEF0F6">${e(s.code)}</td><td style="border-bottom:1px solid #EEF0F6">${e(s.name)}</td><td style="border-bottom:1px solid #EEF0F6">${s.ready}</td><td style="border-bottom:1px solid #EEF0F6;color:#15803D;font-weight:700">${s.collected}</td><td style="border-bottom:1px solid #EEF0F6;color:#DC2626;font-weight:700">${s.leftBehind}</td><td style="border-bottom:1px solid #EEF0F6">${e(VISIT[s.visit][lang === 'ar' ? 1 : 0])}</td></tr>`).join('')}
      </table>`
          : ''
      }
      ${attachments.length ? `<p style="font-size:12px;color:#64748B;margin-top:18px">📎 ${attachments.map(e).join(' · ')}</p>` : ''}
    </td></tr>
    <tr><td style="background:#F8F9FC;padding:12px 22px;font-size:11px;color:#94A3B8">${e(L('footer'))}</td></tr>
  </table></td></tr></table></body></html>`;
}

export function overviewEmailHtml(o: CarrierOverview, design: CarrierDesign, notes?: string, analyses: CarrierAnalysis[] = [], attachments: string[] = []): string {
  const lang = design.language;
  const L = labelFor(lang);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const align = lang === 'ar' ? 'right' : 'left';
  const noteText = (notes ?? design.notes ?? '').trim();
  const th = (h: string) => `<th style="text-align:${align};padding:7px;border-bottom:2px solid ${design.accent};background:#F0EBDF;font-size:12px">${e(h)}</th>`;
  const td = (v: string, color = '#1D213B') => `<td style="padding:7px;border-bottom:1px solid #EEF0F6;font-size:12px;color:${color}">${v}</td>`;
  return `<!doctype html><html dir="${dir}"><body style="margin:0;background:#F4F5FA;font-family:Tahoma,Arial,sans-serif;color:#1D213B">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:20px 0"><tr><td align="center">
  <table width="720" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;overflow:hidden;direction:${dir};text-align:${align}">
  <tr><td style="background:#1D213B;padding:22px 26px;border-bottom:4px solid ${design.accent}"><div style="color:#fff;font-size:20px;font-weight:700">${e(L('overview'))}</div><div style="color:#C9CDE0;font-size:12px;margin-top:6px">${e(L('day'))}: ${e(o.reportDate)}</div></td></tr>
  <tr><td style="padding:20px 22px">
  ${noteText ? `<div style="background:#FFFBF0;border:1px solid #F1E3BF;border-radius:10px;padding:10px 14px;margin-bottom:16px;white-space:pre-wrap;font-size:13px">${e(noteText)}</div>` : ''}
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
  <tr>${[L('company'), L('score'), L('awaitingCol'), L('overdueNow'), L('collected'), L('collectionRate'), L('avgPickupCol'), L('partialStores'), L('missedStores')].map(th).join('')}</tr>
  ${o.companies
    .map(
      (c) =>
        `<tr>${td(`<b>${e(companyName(c, lang))}</b>`)}${td(`${c.kpis.score ?? '—'} (${e(c.kpis.grade)})`)}${td(String(c.kpis.awaitingNow))}${td(String(c.kpis.overdueNow), c.kpis.overdueNow ? '#DC2626' : '#15803D')}${td(String(c.kpis.collectedDay))}${td(pctTxt(c.kpis.collectionRate))}${td(fmtHours(c.kpis.avgPickupHours, lang))}${td(String(c.kpis.storesPartial), c.kpis.storesPartial ? '#B45309' : '#1D213B')}${td(String(c.kpis.storesMissed), c.kpis.storesMissed ? '#DC2626' : '#1D213B')}</tr>`,
    )
    .join('')}
  </table>
  ${analyses
    .map((a) => {
      const items = a.insights.filter((i) => i.audience !== 'external' && i.tone !== 'good').slice(0, 4);
      if (!items.length) return '';
      return `<h3 style="font-size:14px;margin:18px 0 6px">${e(companyName(a.company, lang))}</h3>${items.map((i) => `<div style="padding:6px 10px;margin-bottom:4px;background:#F8F9FC;border-${align}:4px solid ${i.tone === 'bad' ? '#DC2626' : i.tone === 'warn' ? '#D97706' : '#0369A1'};border-radius:6px;font-size:12.5px">${e(lang === 'ar' ? i.ar : i.en)}</div>`).join('')}`;
    })
    .join('')}
  ${attachments.length ? `<p style="font-size:12px;color:#64748B;margin-top:18px">📎 ${attachments.map(e).join(' · ')}</p>` : ''}
  </td></tr>
  <tr><td style="background:#F8F9FC;padding:12px 22px;font-size:11px;color:#94A3B8">${e(L('footer'))}</td></tr>
  </table></td></tr></table></body></html>`;
}
