import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import type { GroupScore, SupervisorsData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Tabs } from '../../components/ui';
import { Bars, DataTable, GradeBadge, Meter, fmtNum, fmtPct, scoreColor } from '../../components/charts';
import { ScreenPage, Section, useLabels } from './kit';

export function SupervisorsBoardPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<SupervisorsData> screen="supervisorsBoard" api="supervisors" icon={<UsersRound className="size-5" />} description={t('Store scores rolled up per supervisor and per region, weighted by orders, with the weakest stores of each.', 'تقييم الفروع مجمعاً لكل مشرف ولكل إقليم، موزوناً بعدد الطلبات، مع أضعف الفروع لكل منهم.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: SupervisorsData }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'supervisors' | 'regions'>('supervisors');
  const list = tab === 'supervisors' ? d.supervisors : d.regions;
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'supervisors', label: `${t('Supervisors', 'المشرفون')} (${d.supervisors.length})` }, { id: 'regions', label: `${t('Regions', 'الأقاليم')} (${d.regions.length})` }]} />
      <Group list={list} kind={tab} />
    </>
  );
}

function Group({ list, kind }: { list: GroupScore[]; kind: 'supervisors' | 'regions' }) {
  const { t } = useI18n();
  const L = useLabels();
  return (
    <div className="space-y-6">
      <Section title={t('Score', 'التقييم')}>
        <Bars testId={`${kind}-bars`} max={100} rows={list.filter((g) => g.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).map((g) => ({ key: g.name, label: g.name || t('Not set', 'غير محدد'), value: g.score, color: scoreColor(g.score), display: <span className="inline-flex items-center gap-1.5">{fmtNum(g.score, 1)} <GradeBadge grade={g.grade} /></span> }))} />
      </Section>
      <Section title={kind === 'supervisors' ? t('Supervisors', 'المشرفون') : t('Regions', 'الأقاليم')}>
        <DataTable<GroupScore>
          testId={`${kind}-table`}
          rows={list}
          rowKey={(r) => r.name}
          initialSort={{ key: 'score', dir: 'desc' }}
          columns={[
            { key: 'name', label: t('Name', 'الاسم'), render: (r) => <span className="font-medium text-slate-800">{r.name || t('Not set', 'غير محدد')}</span>, sort: (r) => r.name },
            { key: 'score', label: t('Score', 'التقييم'), render: (r) => <span className="inline-flex items-center gap-2"><GradeBadge grade={r.grade} /><Meter value={r.score} /></span>, sort: (r) => r.score },
            { key: 'stores', label: t('Stores', 'الفروع'), render: (r) => fmtNum(r.stores), sort: (r) => r.stores, align: 'end' },
            { key: 'orders', label: t('Orders', 'الطلبات'), render: (r) => fmtNum(r.orders), sort: (r) => r.orders, align: 'end' },
            { key: 'prep', label: t('Preparation', 'التجهيز'), render: (r) => L.h(r.prepMedianH), sort: (r) => r.prepMedianH, align: 'end' },
            { key: 'na', label: t('Not available', 'غير متوفر'), render: (r) => fmtPct(r.notAvailablePct), sort: (r) => r.notAvailablePct, align: 'end' },
            { key: 'ho', label: t('Handed over', 'سُلّمت'), render: (r) => fmtPct(r.handoverPct), sort: (r) => r.handoverPct, align: 'end' },
            { key: 'missed', label: t('Missed days', 'أيام بلا زيارة'), render: (r) => fmtNum(r.missedDays), sort: (r) => r.missedDays, align: 'end' },
            { key: 'over', label: t('Overdue now', 'متأخرة الآن'), render: (r) => fmtNum(r.overdueNow), sort: (r) => r.overdueNow, align: 'end' },
            { key: 'worst', label: t('Weakest stores', 'أضعف الفروع'), render: (r) => <span className="text-xs text-slate-600">{r.worstStores.map((s) => `${s.name} (${fmtNum(s.score)})`).join('، ') || '—'}</span> },
          ]}
        />
      </Section>
    </div>
  );
}
