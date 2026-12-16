import { Undo2 } from 'lucide-react';
import type { ReturnsData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Bars, DataTable, Kpi, fmtNum, fmtPct } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, ShipmentTable, useLabels } from './kit';

export function ReturnsPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<ReturnsData> screen="returns" api="returns" icon={<Undo2 className="size-5" />} description={t('Failed delivery attempts and why they happened, returns to origin, customer returns, and the stores and cities with the most problems.', 'محاولات التسليم الفاشلة وأسبابها، والإرجاع للمصدر، ومرتجعات العملاء، والفروع والمدن الأكثر مشاكل.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: ReturnsData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const m = d.totals;
  type Row = ReturnsData['rows'][number];
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label={t('Failed attempts', 'محاولات فاشلة')} value={fmtNum(m.failedAttempts)} />
        <Kpi label={t('Shipments with a failure', 'شحنات بها فشل')} value={fmtNum(m.shipmentsWithFailures)} />
        <Kpi label={t('First attempt', 'أول محاولة')} value={fmtPct(m.firstAttemptPct)} />
        <Kpi label={t('Returned to origin', 'إرجاع للمصدر')} value={fmtNum(m.rto)} sub={fmtPct(m.rtoPct)} tone={(m.rtoPct ?? 0) > 5 ? 'serious' : undefined} />
        <Kpi label={t('Customer returns', 'مرتجعات العملاء')} value={fmtNum(m.reverse)} sub={fmtPct(m.reversePct)} />
        <Kpi label={t('Delivery success', 'نجاح التسليم')} value={fmtPct(m.successPct)} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Why deliveries fail', 'أسباب فشل التسليم')} description={t('Failed attempts by the reason the delivery company gave', 'المحاولات الفاشلة حسب السبب المذكور من شركة الشحن')}>
          <Bars testId="fail-reasons" rows={d.reasons.map((r) => ({ key: r.reason, label: L.reason(r.reason), value: r.count, tip: Object.entries(r.byCompany).map(([id, n]) => `${L.companyById(Number(id))}: ${fmtNum(n)}`).join(' · ') }))} />
        </Section>
        <Section title={t('Cities with most failures', 'المدن الأعلى فشلاً')} description={t('Cities with at least 5 shipments', 'المدن التي بها 5 شحنات فأكثر')}>
          <DataTable
            rows={d.cities}
            rowKey={(r) => r.city}
            maxRows={40}
            columns={[
              { key: 'city', label: t('City', 'المدينة'), render: (r) => r.city, sort: (r) => r.city },
              { key: 'n', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.shipments), sort: (r) => r.shipments, align: 'end' },
              { key: 'f', label: t('Failed', 'فشل'), render: (r) => fmtPct(r.failPct), sort: (r) => r.failPct, align: 'end' },
              { key: 'r', label: t('RTO', 'إرجاع'), render: (r) => fmtPct(r.rtoPct), sort: (r) => r.rtoPct, align: 'end' },
            ]}
          />
        </Section>
      </div>

      <Section title={t('By delivery company', 'حسب شركة الشحن')}>
        <DataTable<Row>
          testId="returns-table"
          rows={d.rows}
          rowKey={(r) => r.company.id}
          columns={[
            { key: 'c', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            { key: 'n', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.metrics.shipments), sort: (r) => r.metrics.shipments, align: 'end' },
            { key: 'fa', label: t('Failed attempts', 'محاولات فاشلة'), render: (r) => fmtNum(r.metrics.failedAttempts), sort: (r) => r.metrics.failedAttempts, align: 'end' },
            { key: 'aps', label: t('Attempts per delivery', 'محاولات لكل تسليم'), render: (r) => fmtNum(r.attemptsPerShipment, 2), sort: (r) => r.attemptsPerShipment, align: 'end' },
            { key: 'first', label: t('First attempt', 'أول محاولة'), render: (r) => fmtPct(r.metrics.firstAttemptPct), sort: (r) => r.metrics.firstAttemptPct, align: 'end' },
            { key: 'top', label: t('Main reason', 'السبب الأكثر'), render: (r) => (r.topReason ? L.reason(r.topReason) : '—'), sort: (r) => r.topReason },
            { key: 'rto', label: t('RTO', 'إرجاع للمصدر'), render: (r) => `${fmtNum(r.metrics.rto)} · ${fmtPct(r.metrics.rtoPct)}`, sort: (r) => r.metrics.rtoPct, align: 'end' },
            { key: 'rev', label: t('Customer returns', 'مرتجعات العملاء'), render: (r) => `${fmtNum(r.metrics.reverse)} · ${fmtPct(r.metrics.reversePct)}`, sort: (r) => r.metrics.reversePct, align: 'end' },
          ]}
        />
      </Section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Stores with most returns', 'الفروع الأكثر مرتجعات')}>
          <DataTable
            testId="returns-stores"
            rows={d.stores}
            rowKey={(r) => r.code}
            maxRows={50}
            columns={[
              { key: 's', label: t('Store', 'الفرع'), render: (r) => <span><span className="text-slate-400">{r.code}</span> {r.name}</span>, sort: (r) => r.code },
              { key: 'n', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.shipments), sort: (r) => r.shipments, align: 'end' },
              { key: 'f', label: t('With failures', 'بها فشل'), render: (r) => fmtNum(r.failed), sort: (r) => r.failed, align: 'end' },
              { key: 'r', label: t('RTO', 'إرجاع للمصدر'), render: (r) => fmtPct(r.rtoPct), sort: (r) => r.rtoPct, align: 'end' },
              { key: 'v', label: t('Customer returns', 'مرتجعات العملاء'), render: (r) => fmtPct(r.reversePct), sort: (r) => r.reversePct, align: 'end' },
            ]}
          />
        </Section>
        <Section title={t('Open shipments with 2+ failed attempts', 'شحنات مفتوحة بمحاولتين فاشلتين فأكثر')} description={t('Call the customer before the next attempt', 'تواصل مع العميل قبل المحاولة التالية')}>
          <ShipmentTable rows={d.repeated} base={d} testId="returns-repeated" show={['company', 'city', 'stage', 'attempts']} />
        </Section>
      </div>
    </>
  );
}
