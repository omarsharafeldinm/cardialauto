import { BarChart3 } from 'lucide-react';
import type { DemandData } from '@shared/analytics';
import { DAYS, useI18n } from '../../lib/i18n';
import { Bars, Heatmap, Kpi, LineChart, SERIES, fmtNum } from '../../components/charts';
import { ScreenPage, Section, useLabels } from './kit';

export function DemandPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<DemandData> screen="demand" api="demand" icon={<BarChart3 className="size-5" />} description={t('When and where customers order: orders per day, the busiest hours and weekdays, cities, stores, services and companies.', 'متى وأين يطلب العملاء: الطلبات يومياً، أكثر الساعات والأيام ازدحاماً، المدن والفروع والخدمات والشركات.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: DemandData }) {
  const { t, lang } = useI18n();
  const L = useLabels(d);
  const day = (i: number | null) => (i === null ? '—' : DAYS[i][lang === 'ar' ? 1 : 0]);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label={t('Orders', 'الطلبات')} value={fmtNum(d.orders)} />
        <Kpi label={t('Order value', 'قيمة الطلبات')} value={fmtNum(d.amount)} sub="SAR" />
        <Kpi label={t('Average order', 'متوسط الطلب')} value={fmtNum(d.avgOrderValue, 1)} sub="SAR" />
        <Kpi label={t('Packages per order', 'طرود لكل طلب')} value={fmtNum(d.avgPackages, 2)} />
        <Kpi label={t('Busiest hour', 'أكثر ساعة')} value={d.peakHour === null ? '—' : `${String(d.peakHour).padStart(2, '0')}:00`} />
        <Kpi label={t('Busiest day', 'أكثر يوم')} value={day(d.peakDay)} />
      </div>
      <Section title={t('Orders per day', 'الطلبات يومياً')}>
        <LineChart testId="demand-daily" labels={d.daily.map((p) => p.date.slice(5))} series={[{ key: 'o', label: t('Orders', 'الطلبات'), color: SERIES[0], values: d.daily.map((p) => p.orders) }]} />
      </Section>
      <Section title={t('Orders by weekday and hour', 'الطلبات حسب اليوم والساعة')} description={t('Darker = more orders. Use it to plan staff and pickup times.', 'الأغمق = طلبات أكثر. استخدمه لتخطيط الموظفين وأوقات الاستلام.')}>
        <Heatmap testId="demand-heat" rows={DAYS.map((x) => x[lang === 'ar' ? 1 : 0])} cols={Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'))} values={d.heat} />
      </Section>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Top cities', 'أكثر المدن')}>
          <Bars rows={d.byCity.slice(0, 15).map((c) => ({ key: c.name, label: c.name, value: c.count }))} />
        </Section>
        <Section title={t('Top stores', 'أكثر الفروع')}>
          <Bars rows={d.byStore.slice(0, 15).map((c) => ({ key: c.code, label: `${c.code} ${c.name}`, value: c.count }))} />
        </Section>
        <Section title={t('Delivery companies', 'شركات الشحن')}>
          <Bars rows={d.byCompany.map((c) => ({ key: c.companyId, label: L.companyById(c.companyId), value: c.count, color: L.color(c.companyId) }))} />
        </Section>
        <Section title={t('Delivery services', 'خدمات التوصيل')}>
          <Bars rows={d.byService.slice(0, 15).map((c) => ({ key: c.name, label: c.name || '—', value: c.count }))} />
        </Section>
      </div>
    </>
  );
}
