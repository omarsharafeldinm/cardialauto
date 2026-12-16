/**
 * Small SVG / HTML chart kit for the analytics screens.
 * Colour rules: categorical hues come from a validated palette in a fixed order and follow the
 * entity (a company keeps its colour whatever the filter); magnitude uses one blue ramp; grades use
 * the status colours, always next to their letter. Text never wears a series colour.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ArrowUpDown, Star } from 'lucide-react';

/* ------------------------------------------------------------------ colour */

/** Validated categorical palette (adjacent-pair CVD ΔE ≥ 11.8 on white). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const OTHER = '#a3a3a3';
/** Sequential blue ramp, light → dark. */
export const BLUE = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
export const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' } as const;

/** Colour of each company: fixed slot by company id order, so a filter never repaints a company. */
export function companyColors(ids: number[]): (id: number) => string {
  const order = [...new Set(ids)].sort((a, b) => a - b);
  return (id) => {
    const i = order.indexOf(id);
    return i >= 0 && i < SERIES.length ? SERIES[i] : OTHER;
  };
}

export function gradeColor(grade: string): string {
  if (grade === 'A' || grade === 'B') return STATUS.good;
  if (grade === 'C') return STATUS.warning;
  if (grade === 'D') return STATUS.serious;
  if (grade === 'E') return STATUS.critical;
  return '#cbd5e1';
}

export function scoreColor(score: number | null): string {
  if (score === null) return '#cbd5e1';
  return score >= 80 ? STATUS.good : score >= 70 ? STATUS.warning : score >= 60 ? STATUS.serious : STATUS.critical;
}

/* ------------------------------------------------------------------ format */

export const fmtNum = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: digits }));
export const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${fmtNum(n, 1)}%`);
export function fmtHours(h: number | null | undefined, ar = false): string {
  if (h === null || h === undefined) return '—';
  if (h >= 48) return `${fmtNum(h / 24, 1)} ${ar ? 'يوم' : 'd'}`;
  return `${fmtNum(h, 1)} ${ar ? 'س' : 'h'}`;
}
const compact = (n: number) => (Math.abs(n) >= 10_000 ? `${fmtNum(n / 1000, 0)}K` : fmtNum(n));

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/* ------------------------------------------------------------------ tooltip */

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function useTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (e: { clientX: number; clientY: number }, content: ReactNode) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content });
  };
  const node = tip ? (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 max-w-64 -translate-x-1/2 -translate-y-full rounded-lg bg-navy-950 px-3 py-2 text-xs text-white shadow-lg"
      style={{ left: tip.x, top: tip.y - 10 }}
    >
      {tip.content}
    </div>
  ) : null;
  return { ref, show, hide: () => setTip(null), node };
}

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={clsx('inline-block size-2.5 shrink-0 rounded-sm', className)} style={{ background: color }} />;
}

export function Legend({ items }: { items: { label: ReactNode; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i, k) => (
        <li key={k} className="flex items-center gap-1.5">
          <Swatch color={i.color} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ bars */

export interface BarRow {
  key: string | number;
  label: ReactNode;
  value: number | null;
  color?: string;
  display?: ReactNode;
  tip?: ReactNode;
  onClick?: () => void;
}

/** Horizontal bars from one baseline, value at the tip. */
export function Bars({ rows, max, unit, testId }: { rows: BarRow[]; max?: number; unit?: (v: number) => ReactNode; testId?: string }) {
  const { ref, show, hide, node } = useTip();
  const top = max ?? niceMax(Math.max(0, ...rows.map((r) => r.value ?? 0)));
  return (
    <div ref={ref} className="relative space-y-2" data-testid={testId}>
      {rows.map((r) => {
        const w = r.value === null ? 0 : Math.max(0, Math.min(100, (r.value / top) * 100));
        return (
          <div
            key={r.key}
            className={clsx('group grid grid-cols-[minmax(6rem,11rem)_1fr] items-center gap-3 text-sm', r.onClick && 'cursor-pointer')}
            onMouseMove={(e) => show(e, r.tip ?? <>{r.label}: {r.display ?? (r.value === null ? '—' : unit ? unit(r.value) : fmtNum(r.value, 1))}</>)}
            onMouseLeave={hide}
            onClick={r.onClick}
          >
            <div className="truncate text-slate-700 group-hover:text-navy-900">{r.label}</div>
            <div className="flex items-center gap-2">
              <div className="h-4 flex-1">
                <div className="h-4 rounded-e-[4px] transition-[width] group-hover:opacity-85" style={{ width: `${w}%`, background: r.color ?? SERIES[0], minWidth: r.value ? 2 : 0 }} />
              </div>
              <span className="w-16 shrink-0 text-end text-xs font-medium text-slate-700 tabular-nums">{r.display ?? (r.value === null ? '—' : unit ? unit(r.value) : fmtNum(r.value, 1))}</span>
            </div>
          </div>
        );
      })}
      {node}
    </div>
  );
}

/** One horizontal bar split into parts (2px surface gaps), with a legend. */
export function StackBar({ parts, testId }: { parts: { key: string; label: ReactNode; value: number; color: string }[]; testId?: string }) {
  const { ref, show, hide, node } = useTip();
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div ref={ref} className="relative" data-testid={testId}>
      <div className="flex h-6 w-full gap-[2px] overflow-hidden rounded-[4px] bg-slate-100">
        {parts.filter((p) => p.value > 0).map((p) => (
          <div
            key={p.key}
            className="h-full hover:opacity-85"
            style={{ width: `${(p.value / Math.max(1, total)) * 100}%`, background: p.color }}
            onMouseMove={(e) => show(e, <>{p.label}: <b>{fmtNum(p.value)}</b> ({fmtPct((p.value / Math.max(1, total)) * 100)})</>)}
            onMouseLeave={hide}
          />
        ))}
      </div>
      <div className="mt-3">
        <Legend items={parts.map((p) => ({ label: <>{p.label} <span className="font-medium text-slate-800 tabular-nums">{fmtNum(p.value)}</span></>, color: p.color }))} />
      </div>
      {node}
    </div>
  );
}

/* ------------------------------------------------------------------ line chart */

export interface Series {
  key: string | number;
  label: string;
  color: string;
  values: (number | null)[];
}

/** Lines over days with a crosshair tooltip. One y-axis only. */
export function LineChart({ labels, series, height = 220, unit, testId, refLine }: { labels: string[]; series: Series[]; height?: number; unit?: (v: number) => string; testId?: string; refLine?: { value: number; label: string } }) {
  const { ref, show, hide, node } = useTip();
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const pad = { l: 44, r: 16, t: 12, b: 26 };
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const top = niceMax(Math.max(refLine?.value ?? 0, ...all, 0));
  const x = (i: number) => pad.l + (labels.length <= 1 ? 0 : (i / (labels.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
  const every = Math.max(1, Math.ceil(labels.length / 8));
  const fmt = unit ?? ((v: number) => compact(v));
  return (
    <div ref={ref} className="relative" data-testid={testId}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ direction: 'ltr' }} role="img" aria-label={series.map((s) => s.label).join(', ')} onMouseLeave={() => { setHover(null); hide(); }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth={1} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="fill-slate-400 text-[10px]">{fmt(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => (i % every === 0 || i === labels.length - 1 ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="fill-slate-400 text-[10px]">{/^\d{4}-\d\d-\d\d$/.test(l) ? l.slice(5) : l}</text> : null))}
        {refLine && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(refLine.value)} y2={y(refLine.value)} stroke="#64748b" strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={W - pad.r} y={y(refLine.value) - 4} textAnchor="end" className="fill-slate-500 text-[10px]">{refLine.label} {fmt(refLine.value)}</text>
          </g>
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="#94a3b8" strokeWidth={1} />}
        {series.map((s) => {
          let d = '';
          s.values.forEach((v, i) => {
            if (v === null) return;
            d += `${d && s.values[i - 1] !== null ? 'L' : 'M'}${x(i)},${y(v)}`;
          });
          return <path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
        })}
        {hover !== null &&
          series.map((s) => (s.values[hover] === null ? null : <circle key={s.key} cx={x(hover)} cy={y(s.values[hover]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />))}
        <rect
          x={pad.l}
          y={pad.t}
          width={W - pad.l - pad.r}
          height={H - pad.t - pad.b}
          fill="transparent"
          onMouseMove={(e) => {
            const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - box.left) / box.width) * W;
            const i = Math.max(0, Math.min(labels.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (labels.length - 1))));
            setHover(i);
            show(e, (
              <div className="space-y-0.5">
                <div className="font-semibold">{labels[i]}</div>
                {series.map((s) => (
                  <div key={s.key} className="flex items-center gap-1.5"><Swatch color={s.color} />{s.label}: <b className="tabular-nums">{s.values[i] === null ? '—' : fmt(s.values[i]!)}</b></div>
                ))}
              </div>
            ));
          }}
        />
      </svg>
      {series.length > 1 && <div className="mt-2"><Legend items={series.map((s) => ({ label: s.label, color: s.color }))} /></div>}
      {node}
    </div>
  );
}

/* ------------------------------------------------------------------ heatmap */

export function Heatmap({ rows, cols, values, testId }: { rows: string[]; cols: string[]; values: number[][]; testId?: string }) {
  const { ref, show, hide, node } = useTip();
  const max = Math.max(1, ...values.flat());
  const step = (v: number) => (v <= 0 ? '#f1f5f9' : BLUE[Math.min(BLUE.length - 1, Math.floor((v / max) * (BLUE.length - 1)))]);
  return (
    <div ref={ref} className="relative overflow-x-auto" data-testid={testId}>
      <table className="border-separate border-spacing-[2px] text-[10px]">
        <thead>
          <tr>
            <th />
            {cols.map((c) => <th key={c} className="w-6 font-normal text-slate-400">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r}>
              <th className="pe-2 text-end font-normal whitespace-nowrap text-slate-500">{r}</th>
              {cols.map((c, j) => (
                <td key={c} className="size-6 rounded-[3px] hover:ring-2 hover:ring-navy-900" style={{ background: step(values[i][j]) }} onMouseMove={(e) => show(e, <>{r} {c}: <b>{fmtNum(values[i][j])}</b></>)} onMouseLeave={hide} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500">
        0 <div className="h-2 w-32 rounded" style={{ background: `linear-gradient(to right, ${BLUE[0]}, ${BLUE[BLUE.length - 1]})` }} /> {fmtNum(max)}
      </div>
      {node}
    </div>
  );
}

/* ------------------------------------------------------------------ figures */

export function Kpi({ label, value, sub, tone, testId }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warning' | 'serious' | 'critical'; testId?: string }) {
  return (
    <div className="card p-4" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
        {tone && <span aria-hidden className="size-2 rounded-full" style={{ background: STATUS[tone] }} />}
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function ScoreRing({ score, grade, size = 88 }: { score: number | null; grade: string; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${score ?? '—'}/100 ${grade}`}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth={7} />
        {score !== null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={scoreColor(score)} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-xl font-bold text-navy-900 tabular-nums">{score ?? '—'}</span>
        <span className="mt-0.5 text-[11px] font-semibold text-slate-500">{grade}</span>
      </div>
    </div>
  );
}

export function GradeBadge({ grade }: { grade: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-0.5 text-xs font-bold text-slate-800 ring-1 ring-slate-200 ring-inset">
      <span aria-hidden className="size-2 rounded-full" style={{ background: gradeColor(grade) }} />
      {grade}
    </span>
  );
}

export function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} / 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className="relative inline-block size-4">
          <Star className="absolute size-4 text-slate-200" fill="currentColor" strokeWidth={0} />
          <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${Math.max(0, Math.min(1, value - i + 1)) * 100}%` }}>
            <Star className="size-4 text-gold-500" fill="currentColor" strokeWidth={0} />
          </span>
        </span>
      ))}
    </span>
  );
}

/** A thin progress bar for a 0–100 value inside a table cell. */
export function Meter({ value, color }: { value: number | null; color?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 rounded-full bg-slate-100">
        <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%`, background: color ?? scoreColor(value) }} />
      </div>
      <span className="text-xs tabular-nums text-slate-700">{value === null ? '—' : fmtNum(value, 1)}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ table */

export interface Column<T> {
  key: string;
  label: ReactNode;
  render: (r: T) => ReactNode;
  sort?: (r: T) => number | string | null;
  align?: 'end' | 'start';
  className?: string;
}

export function DataTable<T>({ rows, columns, rowKey, onRowClick, empty, initialSort, maxRows = 300, testId }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string | number; onRowClick?: (r: T) => void; empty?: ReactNode; initialSort?: { key: string; dir: 'asc' | 'desc' }; maxRows?: number; testId?: string }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const val = col.sort;
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      const r = x < y ? -1 : 1;
      return sort.dir === 'asc' ? r : -r;
    });
  }, [rows, columns, sort]);
  if (!rows.length) return <div className="py-8 text-center text-sm text-slate-400">{empty ?? '—'}</div>;
  return (
    <div className="max-h-[560px] overflow-auto" data-testid={testId}>
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-white">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={clsx('th whitespace-nowrap', c.align === 'end' && 'text-end')}>
                {c.sort ? (
                  <button type="button" className="inline-flex items-center gap-1 hover:text-navy-900" onClick={() => setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'desc' })}>
                    {c.label}
                    {sort?.key === c.key ? (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ArrowUpDown className="size-3 opacity-30" />}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, maxRows).map((r) => (
            <tr key={rowKey(r)} className={clsx('border-b border-slate-50 hover:bg-slate-50/80', onRowClick && 'cursor-pointer')} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={clsx('td', c.align === 'end' && 'text-end tabular-nums', c.className)}>{c.render(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > maxRows && <p className="py-2 text-center text-xs text-slate-400">{maxRows} / {rows.length} — Excel export has every row</p>}
    </div>
  );
}
