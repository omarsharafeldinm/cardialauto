import { Hourglass } from 'lucide-react';
import { STAGES, type StuckData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { DataTable, Kpi, StackBar, fmtNum } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, ShipmentTable, stageColor, useLabels } from './kit';

export function StuckPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<StuckData> screen="stuck" api="stuck" icon={<Hourglass className="size-5" />} description={t('Open shipments with no status update for longer than the stuck limit — right now, whatever the period. Click a shipment for its full history.', 'الشحنات المفتوحة بدون تحديث لأكثر من حد التعطل — الآن بغض النظر عن الفترة. اضغط على الشحنة لرؤية سجلها كاملاً.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: StuckData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const total = d.rows.reduce((a, r) => a + r.total, 0);
  const shown = STAGES.filter((s) => d.rows.some((r) => r.byStage[s.id]));
  type Row = StuckData['rows'][number];
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi testId="stuck-total" label={t('Stuck shipments', 'الشحنات المتعطلة')} value={fmtNum(total)} tone={total ? 'critical' : 'good'} sub={t(`no update for ${d.targets.stuckHours}h+`, `بدون تحديث ${d.targets.stuckHours} ساعة فأكثر`)} />
        {d.stages.filter((s) => s.count).slice(0, 3).map((s) => <Kpi key={s.stage} label={L.stage(s.stage)} value={fmtNum(s.count)} />)}
      </div>
      {total > 0 && (
        <Section title={t('Where they are stuck', 'أين تعطلت')}>
          <StackBar parts={d.stages.filter((s) => s.count).map((s) => ({ key: s.stage, label: L.stage(s.stage), value: s.count, color: stageColor(s.stage) }))} />
        </Section>
      )}
      <Section title={t('By delivery company', 'حسب شركة الشحن')}>
        <DataTable<Row>
          testId="stuck-table"
          rows={d.rows}
          rowKey={(r) => r.company.id}
          columns={[
            { key: 'c', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            { key: 'n', label: t('Stuck', 'متعطلة'), render: (r) => fmtNum(r.total), sort: (r) => r.total, align: 'end' },
            ...shown.map((s) => ({ key: s.id, label: t(s.en, s.ar), render: (r: Row) => fmtNum(r.byStage[s.id] ?? 0), sort: (r: Row) => r.byStage[s.id] ?? 0, align: 'end' as const })),
            { key: 'old', label: t('Oldest', 'الأقدم'), render: (r) => L.h(r.oldestH), sort: (r) => r.oldestH, align: 'end' },
          ]}
        />
      </Section>
      <Section title={t('Stuck shipments', 'الشحنات المتعطلة')} description={t('Longest without an update first', 'الأطول بدون تحديث أولاً')}>
        <ShipmentTable rows={d.list} base={d} testId="stuck-list" show={['company', 'store', 'city', 'stage', 'update', 'idle', 'attempts']} />
      </Section>
    </>
  );
}
