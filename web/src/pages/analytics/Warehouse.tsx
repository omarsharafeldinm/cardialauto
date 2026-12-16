import { Warehouse } from 'lucide-react';
import type { WarehouseData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Bars, DataTable, Kpi, LineChart, SERIES, fmtNum, fmtPct } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, ShipmentTable, useLabels } from './kit';

export function WarehousePage() {
  const { t } = useI18n();
  return (
    <ScreenPage<WarehouseData> screen="warehouse" api="warehouse" icon={<Warehouse className="size-5" />} description={t('Orders shipped from the warehouse (any pickup location that is not a store), orders moved from stores to the warehouse, splits, holds and transfers.', 'الطلبات المشحونة من المستودع (أي موقع استلام ليس فرعاً)، والطلبات المحوّلة من الفروع للمستودع، والتقسيم والتعليق والنقل بين المستودعات.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: WarehouseData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const x = d.totals;
  type Loc = WarehouseData['locations'][number];
  type Row = WarehouseData['rows'][number];
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6" data-testid="warehouse-kpis">
        <Kpi label={t('Warehouse orders', 'طلبات المستودع')} value={fmtNum(x.orders)} />
        <Kpi label={t('Sent to warehouse', 'محوّلة للمستودع')} value={fmtNum(x.sentToWarehouse)} sub={`${fmtNum(x.fromStores)} ${t('from stores', 'من الفروع')}`} />
        <Kpi label={t('Preparation (median)', 'التجهيز (الوسيط)')} value={L.h(x.prepMedianH)} sub={t('assignment → shipment', 'الإسناد ← الشحنة')} />
        <Kpi label={t('Pickup wait (median)', 'انتظار الاستلام (الوسيط)')} value={L.h(x.pickupMedianH)} />
        <Kpi label={t('Waiting pickup now', 'بانتظار الاستلام الآن')} value={fmtNum(x.waitingNow)} tone={x.waitingNow ? 'warning' : undefined} />
        <Kpi label={t('Split orders', 'طلبات مقسّمة')} value={fmtNum(x.splits)} />
        <Kpi label={t('On hold at warehouse', 'معلقة بالمستودع')} value={fmtNum(x.holds)} tone={x.holds ? 'serious' : undefined} />
        <Kpi label={t('Not available at warehouse', 'غير متوفر بالمستودع')} value={fmtNum(x.notAvailable)} tone={x.notAvailable ? 'serious' : undefined} />
        <Kpi label={t('Inter-depot transfers', 'نقل بين المستودعات')} value={fmtNum(x.transfers)} />
        <Kpi label={t('Shipments', 'الشحنات')} value={fmtNum(x.shipments)} />
      </div>

      <Section title={t('Warehouse flow per day', 'حركة المستودع يومياً')}>
        <LineChart testId="warehouse-daily" labels={d.daily.map((p) => p.date.slice(5))} series={[
          { key: 'o', label: t('Orders in', 'طلبات واردة'), color: SERIES[0], values: d.daily.map((p) => p.orders) },
          { key: 's', label: t('Shipments created', 'شحنات منشأة'), color: SERIES[1], values: d.daily.map((p) => p.shipped) },
          { key: 'p', label: t('Picked up', 'مستلمة'), color: SERIES[2], values: d.daily.map((p) => p.picked) },
        ]} />
      </Section>

      <Section title={t('Warehouse locations', 'مواقع المستودعات')}>
        <DataTable<Loc>
          testId="warehouse-locations"
          rows={d.locations}
          rowKey={(r) => r.code}
          columns={[
            { key: 'loc', label: t('Location', 'الموقع'), render: (r) => <span><span className="text-slate-400">{r.code}</span> {r.name}</span>, sort: (r) => r.code },
            { key: 'orders', label: t('Orders', 'الطلبات'), render: (r) => fmtNum(r.orders), sort: (r) => r.orders, align: 'end' },
            { key: 'prep', label: t('Preparation', 'التجهيز'), render: (r) => L.h(r.prepMedianH), sort: (r) => r.prepMedianH, align: 'end' },
            { key: 'pm', label: t('Pickup wait', 'انتظار الاستلام'), render: (r) => L.h(r.pickupMedianH), sort: (r) => r.pickupMedianH, align: 'end' },
            { key: 'pot', label: t('Pickup on time', 'استلام في الموعد'), render: (r) => fmtPct(r.pickupOnTimePct), sort: (r) => r.pickupOnTimePct, align: 'end' },
            { key: 'dm', label: t('Delivery median', 'وسيط التسليم'), render: (r) => L.h(r.deliveryMedianH), sort: (r) => r.deliveryMedianH, align: 'end' },
            { key: 'wait', label: t('Waiting now', 'بانتظار الآن'), render: (r) => fmtNum(r.waitingNow), sort: (r) => r.waitingNow, align: 'end' },
            { key: 'over', label: t('Overdue', 'متأخرة'), render: (r) => fmtNum(r.overdueNow), sort: (r) => r.overdueNow, align: 'end' },
            { key: 'sp', label: t('Splits', 'تقسيم'), render: (r) => fmtNum(r.splits), sort: (r) => r.splits, align: 'end' },
            { key: 'h', label: t('Holds', 'تعليق'), render: (r) => fmtNum(r.holds), sort: (r) => r.holds, align: 'end' },
            { key: 'tr', label: t('Transfers', 'نقل'), render: (r) => fmtNum(r.transfers), sort: (r) => r.transfers, align: 'end' },
            { key: 'miss', label: t('Missed days', 'أيام بلا زيارة'), render: (r) => fmtNum(r.missedDays), sort: (r) => r.missedDays, align: 'end' },
          ]}
        />
      </Section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Warehouse pickups by company', 'استلام المستودع حسب الشركة')}>
          <DataTable<Row>
            rows={d.rows}
            rowKey={(r) => r.company.id}
            columns={[
              { key: 'c', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
              { key: 'n', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.shipments), sort: (r) => r.shipments, align: 'end' },
              { key: 'm', label: t('Median wait', 'وسيط الانتظار'), render: (r) => L.h(r.pickupMedianH), sort: (r) => r.pickupMedianH, align: 'end' },
              { key: 'ot', label: t('On time', 'في الموعد'), render: (r) => fmtPct(r.pickupOnTimePct), sort: (r) => r.pickupOnTimePct, align: 'end' },
              { key: 'w', label: t('Waiting', 'بانتظار'), render: (r) => fmtNum(r.waitingNow), sort: (r) => r.waitingNow, align: 'end' },
            ]}
          />
        </Section>
        <Section title={t('Median pickup wait', 'وسيط انتظار الاستلام')}>
          <Bars unit={(v) => L.h(v)} rows={d.rows.map((r) => ({ key: r.company.id, label: L.company(r.company), value: r.pickupMedianH, color: L.color(r.company.id), display: L.h(r.pickupMedianH) }))} />
        </Section>
      </div>

      <Section title={t('Held or not available, not yet delivered', 'معلقة أو غير متوفرة ولم تُسلّم')}>
        <ShipmentTable rows={d.held} base={d} testId="warehouse-held" show={['company', 'store', 'stage', 'update', 'age']} />
      </Section>
    </>
  );
}
