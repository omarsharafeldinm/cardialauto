import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, LayoutDashboard, XCircle } from 'lucide-react';
import { type CompanyRow, type OverviewData, type StoreScore } from '@shared/analytics';
import { SCREENS, canSee } from '@shared/screens';
import { useI18n } from '../../lib/i18n';
import { useMe } from '../../lib/hooks';
import { DataTable, GradeBadge, Kpi, LineChart, Meter, SERIES, StackBar, Stars, fmtNum, fmtPct, scoreColor } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, stageColor, useLabels } from './kit';

const ICON = { good: <CheckCircle2 className="size-4 text-[#0aac23]" />, info: <Info className="size-4 text-navy-500" />, warn: <AlertTriangle className="size-4 text-[#d99a00]" />, bad: <XCircle className="size-4 text-[#dc3c3d]" /> };

export function AnalyticsOverviewPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<OverviewData> screen="analytics" api="overview" icon={<LayoutDashboard className="size-5" />} description={t('Every delivery company, store and shipment in one view. Figures cover shipments created in the chosen period.', 'كل شركات الشحن والفروع والشحنات في شاشة واحدة. الأرقام للشحنات المنشأة خلال الفترة المختارة.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: OverviewData }) {
  const { t } = useI18n();
  const me = useMe();
  const L = useLabels(d);
  const m = d.totals;
  const link = (id?: string) => SCREENS.find((s) => s.id === id && canSee(me, s.id))?.path;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-8" data-testid="overview-kpis">
        <Kpi label={t('Orders', 'الطلبات')} value={fmtNum(d.orders)} />
        <Kpi label={t('Shipments', 'الشحنات')} value={fmtNum(m.shipments)} sub={`${fmtNum(m.canceled)} ${t('cancelled', 'ملغاة')}`} />
        <Kpi label={t('Delivered', 'المسلّمة')} value={fmtNum(m.delivered)} sub={fmtPct(m.successPct) + ' ' + t('success', 'نجاح')} />
        <Kpi label={t('Pickup on time', 'الاستلام في الموعد')} value={fmtPct(m.pickupOnTimePct)} sub={`${t('median', 'الوسيط')} ${L.h(m.pickupMedianH)}`} />
        <Kpi label={t('Delivery on time', 'التسليم في الموعد')} value={fmtPct(m.deliveryOnTimePct)} sub={`${t('median', 'الوسيط')} ${L.h(m.deliveryMedianH)}`} />
        <Kpi label={t('First attempt', 'أول محاولة')} value={fmtPct(m.firstAttemptPct)} />
        <Kpi label={t('Returned to origin', 'إرجاع للمصدر')} value={fmtPct(m.rtoPct)} sub={`${fmtNum(m.rto)} ${t('shipments', 'شحنة')}`} tone={(m.rtoPct ?? 0) > 5 ? 'serious' : undefined} />
        <Kpi label={t('Stuck now', 'متعطلة الآن')} value={fmtNum(m.stuck)} tone={m.stuck > 0 ? 'warning' : 'good'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Section title={t('What needs attention', 'ما يحتاج انتباهاً')} className="xl:col-span-1">
          <ul className="space-y-2.5" data-testid="insights">
            {d.insights.map((i, k) => {
              const to = link(i.screen);
              const body = <span className="text-sm text-slate-700">{t(i.en, i.ar)}</span>;
              return (
                <li key={k} className="flex items-start gap-2.5 rounded-lg bg-slate-50 px-3 py-2">
                  <span className="mt-0.5">{ICON[i.level]}</span>
                  {to ? <Link to={to} className="hover:underline">{body}</Link> : body}
                </li>
              );
            })}
            {!d.insights.length && <li className="text-sm text-slate-400">{t('Nothing unusual in this period', 'لا شيء غير عادي في هذه الفترة')}</li>}
          </ul>
        </Section>
        <Section title={t('Shipments per day', 'الشحنات يومياً')} description={t('Created, picked up and delivered, by the day each event happened', 'المنشأة والمستلمة والمسلّمة حسب يوم حدوثها')} className="xl:col-span-2">
          <LineChart
            testId="overview-daily"
            labels={d.daily.map((p) => p.date.slice(5))}
            series={[
              { key: 'c', label: t('Created', 'منشأة'), color: SERIES[0], values: d.daily.map((p) => p.created) },
              { key: 'p', label: t('Picked up', 'مستلمة'), color: SERIES[1], values: d.daily.map((p) => p.picked) },
              { key: 'd', label: t('Delivered', 'مسلّمة'), color: SERIES[2], values: d.daily.map((p) => p.delivered) },
            ]}
          />
        </Section>
      </div>

      <Section title={t('Where the shipments are', 'أين الشحنات')}>
        <StackBar testId="overview-stages" parts={d.stages.filter((s) => s.count).map((s) => ({ key: s.stage, label: L.stage(s.stage), value: s.count, color: stageColor(s.stage) }))} />
      </Section>

      <Section title={t('Delivery companies', 'شركات الشحن')} description={t('Rating, grade and the key figures of each company. Open "Company ratings" for the full method.', 'التقييم والدرجة وأهم الأرقام لكل شركة. افتح "تقييم شركات الشحن" لمعرفة الطريقة كاملة.')}>
        <DataTable<CompanyRow>
          testId="overview-companies"
          rows={d.rows}
          rowKey={(r) => r.company.id}
          initialSort={{ key: 'score', dir: 'desc' }}
          columns={[
            { key: 'company', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            { key: 'score', label: t('Score', 'التقييم'), render: (r) => (r.rating.insufficient ? <span className="text-xs text-slate-400">{t('Too few', 'عدد قليل')}</span> : <span className="inline-flex items-center gap-2"><GradeBadge grade={r.rating.grade} /><span className="tabular-nums">{fmtNum(r.rating.score)}</span><Stars value={r.rating.stars} /></span>), sort: (r) => (r.rating.insufficient ? -1 : r.rating.score) },
            { key: 'shipments', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.metrics.shipments), sort: (r) => r.metrics.shipments, align: 'end' },
            { key: 'pickup', label: t('Pickup on time', 'استلام في الموعد'), render: (r) => fmtPct(r.metrics.pickupOnTimePct), sort: (r) => r.metrics.pickupOnTimePct, align: 'end' },
            { key: 'delivery', label: t('Delivery on time', 'تسليم في الموعد'), render: (r) => fmtPct(r.metrics.deliveryOnTimePct), sort: (r) => r.metrics.deliveryOnTimePct, align: 'end' },
            { key: 'median', label: t('Median delivery', 'وسيط التسليم'), render: (r) => L.h(r.metrics.deliveryMedianH), sort: (r) => r.metrics.deliveryMedianH, align: 'end' },
            { key: 'first', label: t('First attempt', 'أول محاولة'), render: (r) => fmtPct(r.metrics.firstAttemptPct), sort: (r) => r.metrics.firstAttemptPct, align: 'end' },
            { key: 'rto', label: t('RTO', 'إرجاع'), render: (r) => fmtPct(r.metrics.rtoPct), sort: (r) => r.metrics.rtoPct, align: 'end' },
            { key: 'waiting', label: t('Awaiting pickup', 'بانتظار الاستلام'), render: (r) => fmtNum(r.metrics.waitingPickup), sort: (r) => r.metrics.waitingPickup, align: 'end' },
            { key: 'stuck', label: t('Stuck', 'متعطلة'), render: (r) => fmtNum(r.metrics.stuck), sort: (r) => r.metrics.stuck, align: 'end' },
          ]}
        />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <StoreList title={t('Best stores', 'أفضل الفروع')} rows={d.topStores} testId="top-stores" />
        <StoreList title={t('Stores that need help', 'فروع تحتاج دعماً')} rows={d.bottomStores} testId="bottom-stores" />
      </div>
    </>
  );
}

function StoreList({ title, rows, testId }: { title: string; rows: StoreScore[]; testId: string }) {
  const { t } = useI18n();
  return (
    <Section title={title}>
      <ul className="space-y-2" data-testid={testId}>
        {rows.map((s) => (
          <li key={s.code} className="grid grid-cols-[1fr_120px_48px] items-center gap-3 text-sm">
            <span className="truncate"><span className="text-slate-400">{s.code}</span> {s.name}</span>
            <Meter value={s.score} color={scoreColor(s.score)} />
            <span className="inline-flex justify-end"><GradeBadge grade={s.grade} /></span>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-slate-400">{t('No store data', 'لا توجد بيانات')}</li>}
      </ul>
    </Section>
  );
}
