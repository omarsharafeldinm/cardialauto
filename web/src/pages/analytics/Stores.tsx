import { useState } from 'react';
import { Store } from 'lucide-react';
import type { StoreScore, StoresData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Input } from '../../components/ui';
import { DataTable, GradeBadge, Kpi, Meter, fmtNum, fmtPct, type Column } from '../../components/charts';
import { ScreenPage, Section, useLabels } from './kit';

export function StoresPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<StoresData> screen="stores" api="stores" icon={<Store className="size-5" />} description={t('A 0–100 score for each store: preparation speed 35%, stock availability 25%, hand-over to the driver 30%, open backlog 10%. Warehouses are on their own screen.', 'درجة من 0 إلى 100 لكل فرع: سرعة التجهيز 35%، توفر المخزون 25%، التسليم للمندوب 30%، الطلبات المتراكمة 10%. المستودعات في شاشة مستقلة.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

export function storeColumns(t: (en: string, ar: string) => string, h: (v: number | null) => string): Column<StoreScore>[] {
  return [
    { key: 'rank', label: '#', render: (r) => r.rank ?? '—', sort: (r) => r.rank ?? 9999 },
    { key: 'store', label: t('Store', 'الفرع'), render: (r) => <span><span className="text-slate-400">{r.code}</span> <span className="font-medium text-slate-800">{r.name}</span></span>, sort: (r) => r.code },
    { key: 'region', label: t('Region', 'الإقليم'), render: (r) => r.region || '—', sort: (r) => r.region },
    { key: 'supervisor', label: t('Supervisor', 'المشرف'), render: (r) => r.supervisor || '—', sort: (r) => r.supervisor },
    { key: 'score', label: t('Score', 'التقييم'), render: (r) => <span className="inline-flex items-center gap-2"><GradeBadge grade={r.grade} /><Meter value={r.score} /></span>, sort: (r) => r.score },
    { key: 'orders', label: t('Orders', 'الطلبات'), render: (r) => fmtNum(r.orders), sort: (r) => r.orders, align: 'end' },
    { key: 'prep', label: t('Preparation', 'التجهيز'), render: (r) => h(r.prepMedianH), sort: (r) => r.prepMedianH, align: 'end' },
    { key: 'na', label: t('Not available', 'غير متوفر'), render: (r) => `${fmtNum(r.notAvailable)} · ${fmtPct(r.notAvailablePct)}`, sort: (r) => r.notAvailablePct, align: 'end' },
    { key: 'ho', label: t('Handed over', 'سُلّمت للمندوب'), render: (r) => fmtPct(r.handoverPct), sort: (r) => r.handoverPct, align: 'end' },
    { key: 'left', label: t('Left behind', 'متروكة'), render: (r) => fmtNum(r.leftBehind), sort: (r) => r.leftBehind, align: 'end' },
    { key: 'missed', label: t('Missed days', 'أيام بلا زيارة'), render: (r) => fmtNum(r.missedDays), sort: (r) => r.missedDays, align: 'end' },
    { key: 'wait', label: t('Waiting now', 'بانتظار الآن'), render: (r) => fmtNum(r.waitingNow), sort: (r) => r.waitingNow, align: 'end' },
    { key: 'over', label: t('Overdue now', 'متأخرة الآن'), render: (r) => fmtNum(r.overdueNow), sort: (r) => r.overdueNow, align: 'end' },
    { key: 'rev', label: t('Returns', 'مرتجعات'), render: (r) => fmtNum(r.reverse + r.rto), sort: (r) => r.reverse + r.rto, align: 'end' },
  ];
}

function Body({ d }: { d: StoresData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const [q, setQ] = useState('');
  const rated = d.stores.filter((s) => s.score !== null);
  const avg = rated.length ? rated.reduce((a, s) => a + (s.score ?? 0), 0) / rated.length : null;
  const below = rated.filter((s) => (s.score ?? 0) < 70).length;
  const rows = q ? d.stores.filter((s) => `${s.code} ${s.name} ${s.region} ${s.supervisor}`.toLowerCase().includes(q.toLowerCase())) : d.stores;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label={t('Stores', 'الفروع')} value={fmtNum(d.stores.length)} />
        <Kpi label={t('Average score', 'متوسط التقييم')} value={fmtNum(avg, 1)} />
        <Kpi label={t('Below C (under 70)', 'أقل من C (تحت 70)')} value={fmtNum(below)} tone={below ? 'serious' : 'good'} />
        <Kpi label={t('Overdue pickups now', 'استلام متأخر الآن')} value={fmtNum(d.stores.reduce((a, s) => a + s.overdueNow, 0))} />
      </div>
      <Section title={t('Store scorecards', 'بطاقات أداء الفروع')} actions={<Input className="h-9 w-56" placeholder={t('Search store, region, supervisor', 'ابحث عن فرع أو إقليم أو مشرف')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="store-search" />}>
        <DataTable testId="stores-table" rows={rows} rowKey={(r) => r.code} columns={storeColumns(t, L.h)} initialSort={{ key: 'rank', dir: 'asc' }} />
      </Section>
    </>
  );
}
