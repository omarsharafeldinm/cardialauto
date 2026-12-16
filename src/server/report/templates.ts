import type { ReportColors, ReportLabels } from '../../shared/settings.js';
import type { BranchRow, RegionReport, ReportData, TemplateInfo, Totals } from '../../shared/types.js';
import { escapeHtml, fillTemplate } from '../lib/util.js';
import { fontFaceCss, logoDataUri, type LogoVariant } from './assets.js';

export interface TemplateOptions {
  templateId: string;
  fontId: string;
  showLogo: boolean;
  showSupervisor: boolean;
  emptyMessage: string;
  summaryTitle: string;
  regionTitle: string;
  footerText: string;
  labels: ReportLabels;
  colors: Partial<ReportColors>;
  /** Make every text in the image bold. */
  boldText?: boolean;
}

interface TemplateDef extends TemplateInfo {
  width: number;
  /** Merge consecutive supervisor cells with rowspan. */
  mergeSupervisor: boolean;
  /** KPI cards above the table. */
  kpis: boolean;
  /** Numbers rendered as coloured pills instead of bold text. */
  pills: boolean;
  brandBand: boolean;
  logo: LogoVariant;
  css: (c: ReportColors, font: string) => string;
}

const base = (c: ReportColors, font: string) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:${c.pageBg}}
body{font-family:'${font}',sans-serif;color:${c.text};-webkit-font-smoothing:antialiased}
#report{background:${c.pageBg};padding:28px 0 24px}
table{width:100%;border-collapse:collapse;table-layout:fixed}
td,th{text-align:center;vertical-align:middle}
.num{font-weight:700;font-variant-numeric:tabular-nums}
.c-at{color:${c.atBranch}}.c-done{color:${c.completed}}.c-rej{color:${c.rejected}}
.empty{padding:48px 0;text-align:center;font-size:22px;opacity:.7}
.footer{margin-top:14px;font-size:14px;opacity:.6;display:flex;justify-content:space-between;padding:0 6px}
`;

const cardialCss = (c: ReportColors, f: string) => `${base(c, f)}
      #report{padding:0 0 26px}
      .band{background:${c.headerBg};color:#fff;padding:26px 40px;display:flex;align-items:center;justify-content:space-between;border-bottom:6px solid ${c.accent}}
      .band .logo{height:30px}
      .band .mark{height:46px;margin-inline-start:14px}
      .band h1{font-size:30px;font-weight:700}
      .band .sub{font-size:16px;color:${c.accent};margin-top:4px;font-weight:500}
      .body{padding:26px 34px 0}
      .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:22px}
      .kpi{background:#fff;border-radius:14px;padding:16px 20px;border:1px solid ${c.border};border-top:4px solid var(--k)}
      .kpi .v{font-size:34px;font-weight:700;color:var(--k)}
      .kpi .l{font-size:15px;opacity:.75}
      .card{background:#fff;border-radius:16px;overflow:hidden;border:1px solid ${c.border};box-shadow:0 6px 18px rgba(29,33,59,.06)}
      th{background:#F0EBDF;color:${c.headerBg};font-size:17px;font-weight:700;height:56px;border-bottom:2px solid ${c.accent}}
      td{height:56px;font-size:19px;border-bottom:1px solid ${c.border}}
      tr:nth-child(even) td{background:#FAFAFD}
      td.sup{background:#fff!important;font-weight:500;border-inline-start:1px solid ${c.border}}
      tr.total td{background:${c.totalBg};color:#fff;font-weight:700;border:none}
      tr.total .num{color:#fff}
      .num{font-size:22px}
      .footer{padding:0 40px}`;

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'classic',
    name: 'Classic',
    nameAr: 'كلاسيكي',
    description: 'The familiar layout of the current manual report: green header, bold coloured numbers.',
    width: 1005,
    mergeSupervisor: false,
    kpis: false,
    pills: false,
    brandBand: false,
    logo: 'wordmark-navy',
    colors: {
      headerBg: '#2E5E4E', headerText: '#FFFFFF', atBranch: '#111111', completed: '#1E6B3A', rejected: '#C62828',
      totalBg: '#DCE4EE', border: '#222222', pageBg: '#FFFFFF', text: '#111111', accent: '#2E5E4E',
    },
    css: (c, f) => `${base(c, f)}
      .title{font-size:34px;font-weight:700;text-align:center;margin-bottom:22px;position:relative}
      .title .logo{position:absolute;left:18px;top:50%;transform:translateY(-50%);height:24px}
      table{border:4px solid ${c.border}}
      th,td{border:4px solid ${c.border};height:62px;font-size:21px}
      th{background:${c.headerBg};color:${c.headerText};font-weight:700;font-size:19px}
      td.name{font-weight:400}
      tr.total td{background:${c.totalBg};font-weight:700}
      .num{font-size:23px}`,
  },
  {
    id: 'cardial',
    name: 'Cardial Brand',
    nameAr: 'هوية كارديال',
    description: 'Navy and gold Cardial identity with a logo band and grouped supervisors.',
    width: 1080,
    mergeSupervisor: true,
    kpis: true,
    pills: false,
    brandBand: true,
    logo: 'wordmark-white',
    colors: {
      headerBg: '#1D213B', headerText: '#FFFFFF', atBranch: '#1D213B', completed: '#1B7A4B', rejected: '#C0392B',
      totalBg: '#1D213B', border: '#E4E6EF', pageBg: '#F4F5FA', text: '#1D213B', accent: '#B99755',
    },
    css: (c, f) => cardialCss(c, f),
  },
  {
    id: 'cardial-pills',
    name: 'Cardial Pills',
    nameAr: 'كارديال بالدوائر',
    description: 'The Cardial Brand layout with numbers in grey, green and red pills.',
    width: 1080,
    mergeSupervisor: true,
    kpis: true,
    pills: true,
    brandBand: true,
    logo: 'wordmark-white',
    colors: {
      headerBg: '#1D213B', headerText: '#FFFFFF', atBranch: '#1D213B', completed: '#15803D', rejected: '#DC2626',
      totalBg: '#1D213B', border: '#E4E6EF', pageBg: '#F4F5FA', text: '#1D213B', accent: '#B99755',
    },
    css: (c, f) => `${cardialCss(c, f)}
      .pill{display:inline-block;min-width:46px;padding:5px 14px;border-radius:999px;font-size:20px;font-weight:700;line-height:1.35}
      .pill.c-at{background:#E2E8F0}.pill.c-done{background:#DCFCE7}.pill.c-rej{background:#FEE2E2}
      tr.total .pill{background:rgba(255,255,255,.14);color:#fff}`,
  },
  {
    id: 'modern',
    name: 'Modern Cards',
    nameAr: 'حديث',
    description: 'Soft card layout with KPI tiles and coloured number pills.',
    width: 1080,
    mergeSupervisor: true,
    kpis: true,
    pills: true,
    brandBand: false,
    logo: 'wordmark-navy',
    colors: {
      headerBg: '#F1F5F9', headerText: '#334155', atBranch: '#334155', completed: '#15803D', rejected: '#DC2626',
      totalBg: '#0F172A', border: '#E2E8F0', pageBg: '#F8FAFC', text: '#0F172A', accent: '#6366F1',
    },
    css: (c, f) => `${base(c, f)}
      #report{padding:30px 34px}
      .head{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}
      .head h1{font-size:30px;font-weight:700}
      .head .sub{font-size:16px;opacity:.6;margin-top:4px}
      .head .logo{height:26px}
      .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:20px}
      .kpi{background:#fff;border-radius:18px;padding:18px 22px;box-shadow:0 1px 3px rgba(15,23,42,.08)}
      .kpi .v{font-size:36px;font-weight:700;color:var(--k)}
      .kpi .l{font-size:15px;opacity:.65}
      .card{background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,.08)}
      th{background:${c.headerBg};color:${c.headerText};font-size:16px;font-weight:700;height:54px}
      td{height:56px;font-size:19px;border-top:1px solid ${c.border}}
      td.sup{font-weight:500;color:#475569;border-inline-start:1px solid ${c.border}}
      .pill{display:inline-block;min-width:44px;padding:4px 12px;border-radius:999px;font-size:20px;font-weight:700}
      .pill.c-at{background:#E2E8F0}.pill.c-done{background:#DCFCE7}.pill.c-rej{background:#FEE2E2}
      tr.total td{background:${c.totalBg};color:#fff;font-weight:700}
      tr.total .pill{background:rgba(255,255,255,.12);color:#fff}`,
  },
  {
    id: 'minimal',
    name: 'Minimal',
    nameAr: 'بسيط',
    description: 'Clean, print-friendly black and white with thin rules.',
    width: 1005,
    mergeSupervisor: false,
    kpis: false,
    pills: false,
    brandBand: false,
    logo: 'wordmark-navy',
    colors: {
      headerBg: '#FFFFFF', headerText: '#111827', atBranch: '#111827', completed: '#047857', rejected: '#B91C1C',
      totalBg: '#F3F4F6', border: '#D1D5DB', pageBg: '#FFFFFF', text: '#111827', accent: '#111827',
    },
    css: (c, f) => `${base(c, f)}
      #report{padding:34px 36px}
      .title{font-size:30px;font-weight:700;padding-bottom:14px;margin-bottom:8px;border-bottom:3px solid ${c.accent};display:flex;justify-content:space-between;align-items:flex-end}
      .title .logo{height:22px;margin-bottom:6px}
      th{color:${c.headerText};font-size:16px;font-weight:700;height:52px;border-bottom:2px solid ${c.accent}}
      td{height:54px;font-size:19px;border-bottom:1px solid ${c.border}}
      tr.total td{background:${c.totalBg};font-weight:700;border-bottom:2px solid ${c.accent}}
      .num{font-size:21px}`,
  },
  {
    id: 'midnight',
    name: 'Midnight',
    nameAr: 'ليلي',
    description: 'Dark navy theme with gold accents, easy to read on phones at night.',
    width: 1080,
    mergeSupervisor: true,
    kpis: true,
    pills: true,
    brandBand: false,
    logo: 'wordmark-gold',
    colors: {
      headerBg: '#262B4D', headerText: '#E6D3A8', atBranch: '#E5E7EB', completed: '#4ADE80', rejected: '#F87171',
      totalBg: '#B99755', border: '#2F3560', pageBg: '#12152B', text: '#F3F4F6', accent: '#B99755',
    },
    css: (c, f) => `${base(c, f)}
      #report{padding:30px 34px}
      .head{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}
      .head h1{font-size:30px;font-weight:700}
      .head .sub{font-size:16px;color:${c.accent};margin-top:4px}
      .head .logo{height:26px}
      .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:20px}
      .kpi{background:#1D213B;border:1px solid ${c.border};border-radius:16px;padding:16px 22px}
      .kpi .v{font-size:34px;font-weight:700;color:var(--k)}
      .kpi .l{font-size:15px;opacity:.7}
      .card{background:#1D213B;border-radius:18px;overflow:hidden;border:1px solid ${c.border}}
      th{background:${c.headerBg};color:${c.headerText};font-size:16px;font-weight:700;height:54px}
      td{height:56px;font-size:19px;border-top:1px solid ${c.border}}
      td.sup{color:#C7CBE0;border-inline-start:1px solid ${c.border}}
      .pill{display:inline-block;min-width:44px;padding:4px 12px;border-radius:999px;font-size:20px;font-weight:700;background:rgba(255,255,255,.06)}
      tr.total td{background:${c.totalBg};color:#12152B;font-weight:700}
      tr.total .pill{color:#12152B;background:rgba(18,21,43,.12)}`,
  },
];

export function templateInfo(): TemplateInfo[] {
  return TEMPLATES.map(({ id, name, nameAr, description, colors }) => ({ id, name, nameAr, description, colors }));
}

export function getTemplate(id: string): TemplateDef {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
}

const vars = (d: ReportData) => ({ time: d.time, date: d.date, completedStart: d.completedStart, rejectedStart: d.rejectedStart });

function numCell(value: number, cls: string, pills: boolean): string {
  if (!value) return '<td></td>';
  return pills ? `<td><span class="pill num ${cls}">${value}</span></td>` : `<td class="num ${cls}">${value}</td>`;
}

function page(t: TemplateDef, opts: TemplateOptions, colors: ReportColors, inner: string): string {
  const { css, family } = fontFaceCss(opts.fontId);
  // Bold mode also draws the table's inner lines thicker and darker (the classic grid is already 4px).
  const line = `color-mix(in srgb, ${colors.border} 35%, ${colors.text})`;
  const boldCss = `#report.bold,#report.bold *{font-weight:700!important}` +
    (t.id === 'classic' ? '' : `\n#report.bold th,#report.bold td{border:2.5px solid ${line}!important}`);
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${css}\n${t.css(colors, family)}\n${boldCss}</style></head>
<body><div id="report"${opts.boldText ? ' class="bold"' : ''} style="width:${t.width}px">${inner}</div></body></html>`;
}

function header(t: TemplateDef, opts: TemplateOptions, colors: ReportColors, title: string, sub: string): string {
  const logo = opts.showLogo ? `<img class="logo" src="${logoDataUri(t.logo)}" alt="Cardial">` : '';
  if (t.brandBand) {
    const mark = opts.showLogo ? `<img class="mark" src="${logoDataUri('mark-gold')}" alt="">` : '';
    return `<div class="band"><div><h1>${escapeHtml(title)}</h1><div class="sub">${escapeHtml(sub)}</div></div><div style="display:flex;align-items:center">${logo}${mark}</div></div><div class="body">`;
  }
  if (t.id === 'modern' || t.id === 'midnight') {
    return `<div class="head"><div><h1>${escapeHtml(title)}</h1><div class="sub">${escapeHtml(sub)}</div></div>${logo}</div>`;
  }
  return `<div class="title"><span>${escapeHtml(title)}</span>${logo}</div>`;
}

function kpis(t: TemplateDef, opts: TemplateOptions, colors: ReportColors, totals: Totals, time: string): string {
  if (!t.kpis) return '';
  const l = opts.labels;
  const item = (v: number, label: string, color: string) => `<div class="kpi" style="--k:${color}"><div class="v">${v}</div><div class="l">${escapeHtml(label)}</div></div>`;
  return `<div class="kpis">${item(totals.atBranch, fillTemplate(l.atBranch, { time }), colors.atBranch === '#E5E7EB' ? colors.accent : colors.atBranch)}${item(totals.completed, l.completed, colors.completed)}${item(totals.rejected, l.rejected, colors.rejected)}</div>`;
}

function footer(t: TemplateDef, opts: TemplateOptions, d: ReportData): string {
  const text = fillTemplate(opts.footerText, vars(d));
  if (!text.trim()) return t.brandBand ? '</div>' : '';
  return `${t.brandBand ? '</div>' : ''}<div class="footer"><span>${escapeHtml(text)}</span><span>Cardial SCM Automation</span></div>`;
}

function wrapTable(t: TemplateDef, table: string): string {
  return t.id === 'classic' || t.id === 'minimal' ? table : `<div class="card">${table}</div>`;
}

export function renderSummaryHtml(d: ReportData, opts: TemplateOptions): string {
  const t = getTemplate(opts.templateId);
  const colors: ReportColors = { ...t.colors, ...stripEmpty(opts.colors) };
  const l = opts.labels;
  const title = fillTemplate(opts.summaryTitle, vars(d));
  const rows = d.regions
    .map((r) => `<tr><td class="name">${escapeHtml(r.name)}</td>${numCell(r.totals.atBranch, 'c-at', t.pills)}${numCell(r.totals.completed, 'c-done', t.pills)}${numCell(r.totals.rejected, 'c-rej', t.pills)}</tr>`)
    .join('');
  const total = `<tr class="total"><td>${escapeHtml(l.total)}</td>${numCell(d.totals.atBranch, 'c-at', t.pills)}${numCell(d.totals.completed, 'c-done', t.pills)}${numCell(d.totals.rejected, 'c-rej', t.pills)}</tr>`;
  const table = `<table><colgroup><col style="width:40%"><col><col><col></colgroup><thead><tr><th>${escapeHtml(l.region)}</th><th>${escapeHtml(fillTemplate(l.atBranch, vars(d)))}</th><th>${escapeHtml(l.completed)}</th><th>${escapeHtml(l.rejected)}</th></tr></thead><tbody>${rows}${total}</tbody></table>`;
  const sub = `${d.date} · ${d.time}`;
  return page(t, opts, colors, header(t, opts, colors, title, sub) + kpis(t, opts, colors, d.totals, d.time) + wrapTable(t, table) + footer(t, opts, d));
}

export function renderRegionHtml(d: ReportData, region: RegionReport, opts: TemplateOptions): string {
  const t = getTemplate(opts.templateId);
  const colors: ReportColors = { ...t.colors, ...stripEmpty(opts.colors) };
  const l = opts.labels;
  const title = fillTemplate(opts.regionTitle, { ...vars(d), region: region.name });
  const showSup = opts.showSupervisor;
  const rows = region.rows;
  let body = '';
  if (!rows.length) {
    body = `<tr><td colspan="${showSup ? 5 : 4}" class="empty">${escapeHtml(opts.emptyMessage)}</td></tr>`;
  } else {
    rows.forEach((row: BranchRow, i) => {
      let sup = '';
      if (showSup) {
        if (t.mergeSupervisor) {
          if (i === 0 || rows[i - 1].supervisor !== row.supervisor) {
            let span = 1;
            while (i + span < rows.length && rows[i + span].supervisor === row.supervisor) span++;
            sup = `<td class="sup" rowspan="${span}">${escapeHtml(row.supervisor)}</td>`;
          }
        } else sup = `<td class="sup">${escapeHtml(row.supervisor)}</td>`;
      }
      body += `<tr><td class="name">${escapeHtml(row.name)} ${escapeHtml(row.code)}</td>${numCell(row.atBranch, 'c-at', t.pills)}${numCell(row.completed, 'c-done', t.pills)}${numCell(row.rejected, 'c-rej', t.pills)}${sup}</tr>`;
    });
  }
  const tot = region.totals;
  const total = `<tr class="total"><td>${escapeHtml(l.total)}</td>${numCell(tot.atBranch, 'c-at', t.pills)}${numCell(tot.completed, 'c-done', t.pills)}${numCell(tot.rejected, 'c-rej', t.pills)}${showSup ? '<td></td>' : ''}</tr>`;
  const cols = showSup
    ? '<colgroup><col style="width:30%"><col style="width:15%"><col style="width:17.5%"><col style="width:17.5%"><col style="width:20%"></colgroup>'
    : '<colgroup><col style="width:40%"><col><col><col></colgroup>';
  const table = `<table>${cols}<thead><tr><th>${escapeHtml(l.branch)}</th><th>${escapeHtml(fillTemplate(l.atBranch, vars(d)))}</th><th>${escapeHtml(l.completed)}</th><th>${escapeHtml(l.rejected)}</th>${showSup ? `<th>${escapeHtml(l.supervisor)}</th>` : ''}</tr></thead><tbody>${body}${total}</tbody></table>`;
  const sub = `${fillTemplate(opts.summaryTitle, vars(d))}`;
  return page(t, opts, colors, header(t, opts, colors, title, sub) + kpis(t, opts, colors, tot, d.time) + wrapTable(t, table) + footer(t, opts, d));
}

function stripEmpty(c: Partial<ReportColors>): Partial<ReportColors> {
  return Object.fromEntries(Object.entries(c ?? {}).filter(([, v]) => typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v)));
}
