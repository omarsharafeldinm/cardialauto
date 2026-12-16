import { Timer } from 'lucide-react';
import type { DeliveryData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { BLUE, Bars, DataTable, Kpi, Legend, LineChart, fmtNum, fmtPct } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, useLabels } from './kit';

type Row = DeliveryData['rows'][number];

export function DeliveryPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<DeliveryData> screen="delivery" api="delivery" icon={<Timer className="size-5" />} description={t('How fast each company picks up and delivers: medians, the slowest 10%, on-time rates and how delivery times are spread.', 'سرعة الاستلام والتسليم لكل شركة: الوسيط وأبطأ 10% ونسب الالتزام وتوزيع أزمنة التسليم.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: DeliveryData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const all = d.rows.reduce(
    (a, r) => ({ s: a.s + r.metrics.shipments, del: a.del + r.metrics.delivered, ot: a.ot + r.metrics.deliveredOnTime, f: a.f + r.metrics.firstAttemptOk, ofd: a.ofd + r.metrics.outForDelivery }),
    { s: 0, del: 0, ot: 0, f: 0, ofd: 0 },
  );
  const delivered = d.rows.filter((r) => r.metrics.delivered > 0);
  // Lines and time bands only for companies with enough deliveries to mean something.
  const big = delivered.filter((r) => r.metrics.delivered >= d.targets.minVolume);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label={t('Shipments', 'الشحنات')} value={fmtNum(all.s)} />
        <Kpi label={t('Delivered', 'المسلّمة')} value={fmtNum(all.del)} />
        <Kpi label={t('Delivered on time', 'في الموعد')} value={fmtPct(all.del ? (all.ot / all.del) * 100 : null)} sub={t(`target ${d.targets.deliveryHours}h`, `المستهدف ${d.targets.deliveryHours} ساعة`)} />
        <Kpi label={t('Out for delivery now', 'خرجت للتوصيل الآن')} value={fmtNum(all.ofd)} />
      </div>

      <Section title={t('Speed by company', 'السرعة حسب الشركة')} description={t('Hours from shipment creation. P90 = 9 in 10 shipments were faster.', 'الساعات من إنشاء الشحنة. P90 = 9 من كل 10 شحنات أسرع.')}>
        <DataTable<Row>
          testId="delivery-table"
          rows={d.rows}
          rowKey={(r) => r.company.id}
          initialSort={{ key: 'shipments', dir: 'desc' }}
          columns={[
            { key: 'company', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            { key: 'shipments', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.metrics.shipments), sort: (r) => r.metrics.shipments, align: 'end' },
            { key: 'pm', label: t('Pickup median', 'وسيط الاستلام'), render: (r) => L.h(r.metrics.pickupMedianH), sort: (r) => r.metrics.pickupMedianH, align: 'end' },
            { key: 'pot', label: t('Pickup on time', 'استلام في الموعد'), render: (r) => fmtPct(r.metrics.pickupOnTimePct), sort: (r) => r.metrics.pickupOnTimePct, align: 'end' },
            { key: 'dm', label: t('Delivery median', 'وسيط التسليم'), render: (r) => L.h(r.metrics.deliveryMedianH), sort: (r) => r.metrics.deliveryMedianH, align: 'end' },
            { key: 'dp', label: 'P90', render: (r) => L.h(r.metrics.deliveryP90H), sort: (r) => r.metrics.deliveryP90H, align: 'end' },
            { key: 'lm', label: t('Last mile', 'الميل الأخير'), render: (r) => L.h(r.metrics.lastMileMedianH), sort: (r) => r.metrics.lastMileMedianH, align: 'end' },
            { key: 'dot', label: t('Delivery on time', 'تسليم في الموعد'), render: (r) => fmtPct(r.metrics.deliveryOnTimePct), sort: (r) => r.metrics.deliveryOnTimePct, align: 'end' },
            { key: 'fa', label: t('First attempt', 'أول محاولة'), render: (r) => fmtPct(r.metrics.firstAttemptPct), sort: (r) => r.metrics.firstAttemptPct, align: 'end' },
            { key: 'ofd', label: t('Out for delivery', 'خرجت للتوصيل'), render: (r) => fmtNum(r.metrics.outForDelivery), sort: (r) => r.metrics.outForDelivery, align: 'end' },
          ]}
        />
      </Section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Median delivery hours', 'وسيط ساعات التسليم')}>
          <Bars testId="delivery-median" unit={(v) => L.h(v)} rows={delivered.map((r) => ({ key: r.company.id, label: L.company(r.company), value: r.metrics.deliveryMedianH, color: L.color(r.company.id), display: L.h(r.metrics.deliveryMedianH) }))} />
        </Section>
        <Section title={t('Delivery time per day', 'زمن التسليم يومياً')} description={t(`Median hours of the shipments delivered each day (companies with ${d.targets.minVolume}+ deliveries)`, `وسيط ساعات الشحنات المسلّمة كل يوم (الشركات التي سلّمت ${d.targets.minVolume} فأكثر)`)}>
          <LineChart testId="delivery-daily" labels={d.daily.map((p) => p.date.slice(5))} unit={(v) => L.h(v)} refLine={{ value: d.targets.deliveryHours, label: t('target', 'المستهدف') }} series={big.map((r) => ({ key: r.company.id, label: L.company(r.company), color: L.color(r.company.id), values: d.daily.map((p) => p.values[r.company.id] ?? null) }))} />
        </Section>
      </div>

      <Section title={t('How delivery times are spread', 'توزيع أزمنة التسليم')} description={t('Share of each company’s delivered shipments in each time band (darker = slower)', 'نسبة الشحنات المسلّمة لكل شركة في كل فترة (الأغمق = أبطأ)')}>
        <div className="space-y-3" data-testid="delivery-buckets">
          {big.map((r) => {
            const total = r.buckets.reduce((a, b) => a + b.count, 0) || 1;
            return (
              <div key={r.company.id} className="grid grid-cols-[160px_1fr] items-center gap-3 text-sm">
                <CompanyCell c={r.company} base={d} />
                <div className="flex h-5 gap-[2px] overflow-hidden rounded">
                  {r.buckets.map((b, i) => (
                    <div key={i} title={`${t(d.bucketLabels[i].en, d.bucketLabels[i].ar)}: ${fmtNum(b.count)} (${fmtPct((b.count / total) * 100)})`} style={{ width: `${(b.count / total) * 100}%`, background: BLUE[Math.round((i / Math.max(1, r.buckets.length - 1)) * (BLUE.length - 1))] }} />
                  ))}
                </div>
              </div>
            );
          })}
          <Legend items={d.bucketLabels.map((b, i) => ({ label: t(b.en, b.ar), color: BLUE[Math.round((i / Math.max(1, d.bucketLabels.length - 1)) * (BLUE.length - 1))] }))} />
        </div>
      </Section>
    </>
  );
}
