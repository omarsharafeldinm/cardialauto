import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarRange, Download, ExternalLink, Filter, RotateCcw, X } from 'lucide-react';
import { STAGES, type AnalyticsFilter, type Base, type CompanyRef, type ShipmentDetail, type ShipmentLite } from '@shared/analytics';
import { FAIL_REASONS } from '@shared/carrier';
import { SCREENS } from '@shared/screens';
import { api, errMsg } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useRegions, useSupervisors } from '../../lib/hooks';
import { Badge, Button, EmptyState, Input, Loading, Modal, PageHeader, Select } from '../../components/ui';
import { companyColors, DataTable, fmtHours, fmtNum, OTHER, SERIES, Swatch, type Column } from '../../components/charts';

/* ------------------------------------------------------------------ filter (kept in the URL) */

const KEYS = ['from', 'to', 'companyIds', 'region', 'supervisor', 'branch', 'city'] as const;

export function useFilter() {
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of KEYS) {
      const v = params.get(k);
      if (v) f[k] = v;
    }
    return f;
  }, [params]);
  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const qs = new URLSearchParams(filter).toString();
  return { filter, set, qs, params };
}

export function useScreenData<T extends Base>(screen: string, extra = '') {
  const { qs } = useFilter();
  const q = [qs, extra].filter(Boolean).join('&');
  return useQuery({ queryKey: ['analytics', screen, q], queryFn: () => api.get<T>(`/analytics/${screen}${q ? `?${q}` : ''}`), placeholderData: (p) => p, staleTime: 60_000 });
}

function isoDay(d: Date) {
  return d.toLocaleDateString('sv-SE');
}

export function FilterBar({ base, showCity = true }: { base?: Base; showCity?: boolean }) {
  const { t, lang } = useI18n();
  const { filter, set } = useFilter();
  const { data: regions = [] } = useRegions();
  const { data: sups = [] } = useSupervisors();
  const { data: options } = useQuery({ queryKey: ['analytics-options'], queryFn: () => api.get<{ cities: string[] }>('/analytics/options'), staleTime: 300_000 });
  const today = new Date();
  const preset = (days: number) => {
    const from = new Date(today);
    from.setDate(from.getDate() - (days - 1));
    set({ from: isoDay(from), to: isoDay(today) });
  };
  const yesterday = () => {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    set({ from: isoDay(y), to: isoDay(y) });
  };
  const from = filter.from ?? base?.filter.from ?? '';
  const to = filter.to ?? base?.filter.to ?? '';
  const ids = (filter.companyIds ?? '').split(',').filter(Boolean).map(Number);
  const color = companyColors((base?.companies ?? []).map((c) => c.id));
  const toggle = (id: number) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    set({ companyIds: next.join(',') || undefined });
  };
  const active = KEYS.some((k) => filter[k]);
  return (
    <div className="card mb-6 space-y-3 p-4" data-testid="filter-bar">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarRange className="size-4 text-slate-400" />
        <Input type="date" className="h-9 w-40" value={from} onChange={(e) => set({ from: e.target.value })} aria-label={t('From', 'من')} data-testid="filter-from" />
        <span className="text-slate-400">→</span>
        <Input type="date" className="h-9 w-40" value={to} onChange={(e) => set({ to: e.target.value })} aria-label={t('To', 'إلى')} data-testid="filter-to" />
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={yesterday}>{t('Yesterday', 'أمس')}</Button>
          <Button size="sm" variant="ghost" onClick={() => preset(7)}>{t('7 days', '7 أيام')}</Button>
          <Button size="sm" variant="ghost" onClick={() => preset(14)}>{t('14 days', '14 يوم')}</Button>
          <Button size="sm" variant="ghost" onClick={() => preset(30)}>{t('30 days', '30 يوم')}</Button>
        </div>
        <span className="mx-1 hidden h-6 w-px bg-slate-200 lg:block" />
        <Filter className="size-4 text-slate-400" />
        <Select className="h-9 w-40 py-0 text-sm" value={filter.region ?? ''} onChange={(e) => set({ region: e.target.value })} aria-label={t('Region', 'الإقليم')}>
          <option value="">{t('All regions', 'كل الأقاليم')}</option>
          {regions.map((r) => {
            const name = lang === 'en' && r.nameEn ? r.nameEn : r.name;
            return <option key={r.id} value={name}>{name}</option>;
          })}
        </Select>
        <Select className="h-9 w-44 py-0 text-sm" value={filter.supervisor ?? ''} onChange={(e) => set({ supervisor: e.target.value })} aria-label={t('Supervisor', 'المشرف')}>
          <option value="">{t('All supervisors', 'كل المشرفين')}</option>
          {sups.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
        </Select>
        <Input className="h-9 w-28" placeholder={t('Store code', 'رمز الفرع')} value={filter.branch ?? ''} onChange={(e) => set({ branch: e.target.value })} aria-label={t('Store code', 'رمز الفرع')} />
        {showCity && (
          <Select className="h-9 w-36 py-0 text-sm" value={filter.city ?? ''} onChange={(e) => set({ city: e.target.value })} aria-label={t('City', 'المدينة')}>
            <option value="">{t('All cities', 'كل المدن')}</option>
            {(options?.cities ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        )}
        {active && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => set(Object.fromEntries(KEYS.map((k) => [k, undefined])))}>{t('Reset', 'إعادة')}</Button>}
      </div>
      {!!base?.companies.length && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="company-filter">
          <span className="me-1 text-xs text-slate-500">{t('Companies', 'الشركات')}:</span>
          {base.companies.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              aria-pressed={ids.includes(c.id)}
              className={clsx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition', ids.includes(c.id) ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300')}
            >
              <Swatch color={color(c.id)} />
              {lang === 'ar' && c.nameAr ? c.nameAr : c.name}
            </button>
          ))}
          {!ids.length && <span className="text-xs text-slate-400">({t('all', 'الكل')})</span>}
        </div>
      )}
    </div>
  );
}

export function ExportButton({ screen, extra = '' }: { screen: string; extra?: string }) {
  const { t, lang } = useI18n();
  const { qs } = useFilter();
  const q = [qs, extra, `lang=${lang}`].filter(Boolean).join('&');
  return (
    <a href={`/api/analytics/${screen}/export.xlsx?${q}`} download className="btn btn-gold inline-flex h-10 items-center gap-2 rounded-xl bg-gold-500 px-4 text-sm font-semibold text-white shadow-sm hover:bg-gold-600" data-testid="export-xlsx">
      <Download className="size-4" />
      {t('Excel', 'Excel')}
    </a>
  );
}

/** Page frame shared by every analytics screen: header, filters, export, loading and errors. */
export function ScreenPage<T extends Base>({ screen, api: apiName, icon, description, children, extra = '', showCity, actions }: { screen: string; api: string; icon: ReactNode; description: ReactNode; children: (d: T) => ReactNode; extra?: string; showCity?: boolean; actions?: ReactNode }) {
  const { t } = useI18n();
  const info = SCREENS.find((s) => s.id === screen);
  const q = useScreenData<T>(apiName, extra);
  return (
    <div data-testid={`screen-${screen}`}>
      <PageHeader icon={icon} title={info ? t(info.en, info.ar) : screen} description={description} actions={<>{actions}<ExportButton screen={apiName} extra={extra} /></>} />
      <FilterBar base={q.data} showCity={showCity} />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <div className="card"><EmptyState title={t('Cannot load the analysis', 'تعذر تحميل التحليل')} description={errMsg(q.error)} /></div>
      ) : q.data ? (
        <div className={clsx('space-y-6 transition-opacity', q.isFetching && 'opacity-60')}>{children(q.data)}</div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ labels */

export function useLabels(base?: Base) {
  const { t, lang } = useI18n();
  const ar = lang === 'ar';
  const color = companyColors((base?.companies ?? []).map((c) => c.id));
  return {
    ar,
    h: (v: number | null | undefined) => fmtHours(v, ar),
    company: (c: CompanyRef) => (ar && c.nameAr ? c.nameAr : c.name),
    companyById: (id: number | null) => {
      const c = base?.companies.find((x) => x.id === id);
      return c ? (ar && c.nameAr ? c.nameAr : c.name) : '—';
    },
    color,
    stage: (id: string) => {
      const s = STAGES.find((x) => x.id === id);
      return s ? t(s.en, s.ar) : id;
    },
    reason: (id: string) => {
      const r = FAIL_REASONS.find((x) => x.id === id);
      return r ? t(r.en, r.ar) : id || '—';
    },
  };
}

export function CompanyCell({ c, base }: { c: CompanyRef; base: Base }) {
  const L = useLabels(base);
  return (
    <span className="inline-flex items-center gap-2 font-medium text-slate-800">
      <Swatch color={L.color(c.id)} />
      {L.company(c)}
    </span>
  );
}

export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('card', className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
        </div>
        {actions}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ shipments */

const stageTone = (s: string) => (s === 'delivered' ? 'green' : s === 'onHold' || s === 'returning' ? 'red' : s === 'awaitingPickup' ? 'amber' : s === 'canceled' || s === 'returned' ? 'slate' : 'blue') as 'green' | 'red' | 'amber' | 'slate' | 'blue';

export function ShipmentTable({ rows, base, testId, show = ['company', 'store', 'stage', 'update', 'age', 'attempts'] }: { rows: ShipmentLite[]; base: Base; testId?: string; show?: string[] }) {
  const { t, fmtDateTime } = useI18n();
  const L = useLabels(base);
  const [open, setOpen] = useState<string | null>(null);
  const all: Column<ShipmentLite>[] = [
    { key: 'order', label: t('Order', 'الطلب'), render: (r) => <span className="font-medium text-navy-800">{r.orderId}</span>, sort: (r) => r.orderId },
    { key: 'company', label: t('Company', 'الشركة'), render: (r) => <span className="inline-flex items-center gap-1.5"><Swatch color={L.color(r.companyId ?? -1)} />{r.company}</span>, sort: (r) => r.company },
    { key: 'store', label: t('Store', 'الفرع'), render: (r) => <span><span className="text-slate-400">{r.branchCode}</span> {r.branchName}</span>, sort: (r) => r.branchCode },
    { key: 'supervisor', label: t('Supervisor', 'المشرف'), render: (r) => r.supervisor || '—', sort: (r) => r.supervisor },
    { key: 'city', label: t('City', 'المدينة'), render: (r) => r.city || '—', sort: (r) => r.city },
    { key: 'stage', label: t('Stage', 'المرحلة'), render: (r) => <Badge tone={stageTone(r.stage)}>{L.stage(r.stage)}</Badge>, sort: (r) => r.stage },
    { key: 'update', label: t('Last update', 'آخر تحديث'), render: (r) => <span className="text-xs text-slate-500">{r.statusAt ? fmtDateTime(new Date(r.statusAt).toISOString()) : '—'}</span>, sort: (r) => r.statusAt },
    { key: 'idle', label: t('No update for', 'بدون تحديث'), render: (r) => L.h(r.hoursSinceUpdate), sort: (r) => r.hoursSinceUpdate, align: 'end' },
    { key: 'age', label: t('Age', 'العمر'), render: (r) => L.h(r.ageHours), sort: (r) => r.ageHours, align: 'end' },
    { key: 'attempts', label: t('Failed attempts', 'محاولات فاشلة'), render: (r) => (r.attempts ? <span title={r.failText}>{r.attempts} · {L.reason(r.failReason)}</span> : '—'), sort: (r) => r.attempts },
  ];
  return (
    <>
      <DataTable rows={rows} rowKey={(r) => r.orderId} columns={all.filter((c) => c.key === 'order' || show.includes(c.key))} onRowClick={(r) => setOpen(r.orderId)} testId={testId} empty={t('No shipments', 'لا توجد شحنات')} />
      {open && <ShipmentModal orderId={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function ShipmentModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { t, fmtDateTime } = useI18n();
  const { data, isLoading, error } = useQuery({ queryKey: ['shipment', orderId], queryFn: () => api.get<ShipmentDetail>(`/analytics/shipments/${encodeURIComponent(orderId)}`) });
  const L = useLabels();
  const s = data?.shipment;
  return (
    <Modal open size="lg" onClose={onClose} title={`${t('Shipment', 'الشحنة')} ${orderId}`} footer={<Button onClick={onClose} icon={<X className="size-4" />}>{t('Close', 'إغلاق')}</Button>}>
      {isLoading ? <Loading /> : error ? <p className="text-sm text-red-600">{errMsg(error)}</p> : s && (
        <div className="space-y-5" data-testid="shipment-detail">
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <Info label={t('Company', 'الشركة')} value={s.company} />
            <Info label={t('Store', 'الفرع')} value={`${s.branchCode} ${s.branchName}`} />
            <Info label={t('Stage', 'المرحلة')} value={L.stage(s.stage)} />
            <Info label={t('Shipment no.', 'رقم الشحنة')} value={s.shipmentNumber || '—'} />
            <Info label={t('City', 'المدينة')} value={s.city || '—'} />
            <Info label={t('Supervisor', 'المشرف')} value={s.supervisor || '—'} />
          </div>
          {s.trackingUrl && <a className="inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline" href={s.trackingUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" />{t('Track with the delivery company', 'التتبع لدى شركة الشحن')}</a>}
          <ol className="relative space-y-3 border-s-2 border-slate-100 ps-5">
            {data!.events.map((e, i) => (
              <li key={i} className="relative">
                <span className="absolute -start-[27px] top-1 size-3 rounded-full border-2 border-white bg-navy-700" />
                <div className="text-xs text-slate-400">{fmtDateTime(new Date(e.at).toISOString())}{e.city ? ` · ${e.city}` : ''}</div>
                <div className="text-sm font-medium text-slate-800">{e.status}</div>
                {e.description && <div className="text-xs text-slate-500">{e.description}</div>}
              </li>
            ))}
            {!data!.events.length && <li className="text-sm text-slate-400">{t('No status history stored yet', 'لا يوجد سجل حالات بعد')}</li>}
          </ol>
        </div>
      )}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="font-medium text-slate-800">{value}</div>
    </div>
  );
}

export const n = fmtNum;
export type { AnalyticsFilter };

/** Colour of a stage: fixed per stage (never by rank), "other" in grey. */
export function stageColor(stage: string): string {
  const i = STAGES.findIndex((s) => s.id === stage);
  return i < 0 || i >= SERIES.length || stage === 'other' ? OTHER : SERIES[i];
}
