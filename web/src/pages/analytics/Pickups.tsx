import { useState } from 'react';
import { PackageCheck, RotateCcw, Store, Warehouse } from 'lucide-react';
import type { LocationPickup, PickupsData, ReturnRow } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Tabs } from '../../components/ui';
import { DataTable, Kpi, fmtNum, fmtPct } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, ShipmentTable, useLabels } from './kit';

type Tab = 'carrier' | 'returns' | 'collection';

export function PickupsPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<PickupsData> screen="pickups" api="pickups" icon={<PackageCheck className="size-5" />} description={t('Every pickup and collection: drivers collecting from stores and warehouses, return pickups from customers, and customers collecting at the store.', 'كل عمليات الاستلام والتجميع: استلام المندوب من الفروع والمستودع، استلام المرتجعات من العملاء، واستلام العميل من الفرع.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: PickupsData }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('carrier');
  return (
    <>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'carrier', label: t('Driver pickups', 'استلام المندوب'), icon: <Store className="size-4" /> },
          { id: 'returns', label: t('Customer return pickups', 'استلام المرتجعات من العملاء'), icon: <RotateCcw className="size-4" /> },
          { id: 'collection', label: t('Customer collection', 'استلام العميل من الفرع'), icon: <PackageCheck className="size-4" /> },
        ]}
      />
      {tab === 'carrier' && <Carrier d={d} />}
      {tab === 'returns' && <Returns d={d} />}
      {tab === 'collection' && <Collection d={d} />}
    </>
  );
}

function SideCard({ title, icon, x }: { title: string; icon: React.ReactNode; x: LocationPickup }) {
  const { t } = useI18n();
  const L = useLabels();
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800">{icon}{title}</div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        <Fig label={t('Shipments', 'الشحنات')} value={fmtNum(x.shipments)} />
        <Fig label={t('Picked up', 'تم الاستلام')} value={fmtNum(x.picked)} />
        <Fig label={t('On time', 'في الموعد')} value={fmtPct(x.pickupOnTimePct)} />
        <Fig label={t('Median wait', 'وسيط الانتظار')} value={L.h(x.pickupMedianH)} />
        <Fig label={t('Waiting now', 'بانتظار الآن')} value={fmtNum(x.waitingNow)} />
        <Fig label={t('Overdue now', 'متأخرة الآن')} value={fmtNum(x.overdueNow)} warn={x.overdueNow > 0} />
        <Fig label={t('Partial visits', 'زيارات جزئية')} value={fmtNum(x.partialDays)} />
        <Fig label={t('Missed days', 'أيام بلا زيارة')} value={fmtNum(x.missedDays)} warn={x.missedDays > 0} />
      </div>
    </div>
  );
}

function Fig({ label, value, warn }: { label: string; value: React.ReactNode; warn?: boolean }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="inline-flex items-center gap-1.5 text-lg font-semibold tabular-nums text-navy-900">{warn && <span className="size-2 rounded-full bg-[#f18a59]" />}{value}</div>
    </div>
  );
}

function Carrier({ d }: { d: PickupsData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  type R = PickupsData['carrier']['rows'][number];
  const pair = (key: 'stores' | 'warehouses') => [
    { key: `${key}-n`, label: t('Shipments', 'الشحنات'), render: (r: R) => fmtNum(r[key].shipments), sort: (r: R) => r[key].shipments, align: 'end' as const },
    { key: `${key}-ot`, label: t('On time', 'في الموعد'), render: (r: R) => fmtPct(r[key].pickupOnTimePct), sort: (r: R) => r[key].pickupOnTimePct, align: 'end' as const },
    { key: `${key}-m`, label: t('Median', 'الوسيط'), render: (r: R) => L.h(r[key].pickupMedianH), sort: (r: R) => r[key].pickupMedianH, align: 'end' as const },
    { key: `${key}-w`, label: t('Waiting', 'بانتظار'), render: (r: R) => fmtNum(r[key].waitingNow), sort: (r: R) => r[key].waitingNow, align: 'end' as const },
    { key: `${key}-o`, label: t('Overdue', 'متأخرة'), render: (r: R) => fmtNum(r[key].overdueNow), sort: (r: R) => r[key].overdueNow, align: 'end' as const },
  ];
  return (
    <div className="space-y-6" data-testid="pickups-carrier">
      <div className="grid gap-6 xl:grid-cols-2">
        <SideCard title={t('From stores', 'من الفروع')} icon={<Store className="size-4" />} x={d.carrier.stores} />
        <SideCard title={t('From warehouses', 'من المستودعات')} icon={<Warehouse className="size-4" />} x={d.carrier.warehouses} />
      </div>
      <Section title={t('Pickups by delivery company', 'الاستلام حسب شركة الشحن')} description={t('Stores on the left half, warehouses on the right half of the table', 'الفروع ثم المستودعات')}>
        <DataTable<R>
          testId="pickups-table"
          rows={d.carrier.rows}
          rowKey={(r) => r.company.id}
          columns={[
            { key: 'company', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            ...pair('stores').map((c) => ({ ...c, label: <span>{t('Stores', 'الفروع')} · {c.label}</span> })),
            ...pair('warehouses').map((c) => ({ ...c, label: <span>{t('Warehouse', 'المستودع')} · {c.label}</span> })),
          ]}
        />
      </Section>
    </div>
  );
}

function Returns({ d }: { d: PickupsData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const x = d.returns.totals;
  return (
    <div className="space-y-6" data-testid="pickups-returns">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label={t('Return requests', 'طلبات الإرجاع')} value={fmtNum(x.created)} />
        <Kpi label={t('Picked from customer', 'استُلمت من العميل')} value={fmtNum(x.picked)} sub={fmtPct(x.pickupSuccessPct)} />
        <Kpi label={t('Failed pickup attempts', 'محاولات استلام فاشلة')} value={fmtNum(x.attempts)} tone={x.attempts ? 'warning' : undefined} />
        <Kpi label={t('Request → pickup', 'الطلب ← الاستلام')} value={L.h(x.pickupMedianH)} sub={t('median', 'الوسيط')} />
        <Kpi label={t('Back at store', 'عادت للفرع')} value={L.h(x.backMedianH)} sub={t('median from pickup', 'الوسيط من الاستلام')} />
        <Kpi label={t('Waiting store confirmation', 'بانتظار تأكيد الفرع')} value={fmtNum(x.open)} />
      </div>
      <Section title={t('Return pickups by company', 'استلام المرتجعات حسب الشركة')}>
        <DataTable<ReturnRow>
          testId="returns-pickup-table"
          rows={d.returns.rows}
          rowKey={(r) => r.company.id}
          columns={[
            { key: 'company', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
            { key: 'created', label: t('Requests', 'الطلبات'), render: (r) => fmtNum(r.created), sort: (r) => r.created, align: 'end' },
            { key: 'picked', label: t('Picked', 'مستلمة'), render: (r) => fmtNum(r.picked), sort: (r) => r.picked, align: 'end' },
            { key: 'ok', label: t('Pickup success', 'نجاح الاستلام'), render: (r) => fmtPct(r.pickupSuccessPct), sort: (r) => r.pickupSuccessPct, align: 'end' },
            { key: 'att', label: t('Failed attempts', 'محاولات فاشلة'), render: (r) => fmtNum(r.attempts), sort: (r) => r.attempts, align: 'end' },
            { key: 'pm', label: t('To pickup', 'حتى الاستلام'), render: (r) => L.h(r.pickupMedianH), sort: (r) => r.pickupMedianH, align: 'end' },
            { key: 'bm', label: t('Back at store', 'حتى العودة'), render: (r) => L.h(r.backMedianH), sort: (r) => r.backMedianH, align: 'end' },
            { key: 'cm', label: t('Store confirmed', 'تأكيد الفرع'), render: (r) => L.h(r.confirmMedianH), sort: (r) => r.confirmMedianH, align: 'end' },
            { key: 'open', label: t('Open', 'مفتوحة'), render: (r) => fmtNum(r.open), sort: (r) => r.open, align: 'end' },
            { key: 'cx', label: t('Cancelled', 'ملغاة'), render: (r) => fmtNum(r.canceled), sort: (r) => r.canceled, align: 'end' },
          ]}
        />
      </Section>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('Stores receiving returns', 'الفروع المستلمة للمرتجعات')} description={t('Returned items waiting for the store to confirm', 'مرتجعات بانتظار تأكيد الفرع')}>
          <DataTable
            rows={d.returns.stores}
            rowKey={(r) => r.code}
            maxRows={50}
            columns={[
              { key: 'store', label: t('Store', 'الفرع'), render: (r) => <span><span className="text-slate-400">{r.code}</span> {r.name}</span>, sort: (r) => r.code },
              { key: 'ret', label: t('Returned', 'عادت'), render: (r) => fmtNum(r.returned), sort: (r) => r.returned, align: 'end' },
              { key: 'conf', label: t('Confirmed', 'مؤكدة'), render: (r) => fmtNum(r.confirmed), sort: (r) => r.confirmed, align: 'end' },
              { key: 'wait', label: t('Waiting', 'بانتظار'), render: (r) => fmtNum(r.waitingConfirm), sort: (r) => r.waitingConfirm, align: 'end' },
              { key: 'm', label: t('Median to confirm', 'وسيط التأكيد'), render: (r) => L.h(r.confirmMedianH), sort: (r) => r.confirmMedianH, align: 'end' },
            ]}
          />
        </Section>
        <Section title={t('Returns not picked up yet', 'مرتجعات لم تُستلم بعد')} description={t('Age = hours since the return was requested', 'العمر = الساعات منذ طلب الإرجاع')}>
          <ShipmentTable rows={d.returns.waiting} base={d} show={['company', 'store', 'age', 'attempts']} testId="returns-waiting" />
        </Section>
      </div>
    </div>
  );
}

function Collection({ d }: { d: PickupsData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const c = d.collection;
  return (
    <div className="space-y-6" data-testid="pickups-collection">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Kpi label={t('Store-collection orders', 'طلبات الاستلام من الفرع')} value={fmtNum(c.orders)} />
        <Kpi label={t('Collected', 'تم الاستلام')} value={fmtNum(c.collected)} />
        <Kpi label={t('Waiting for the customer', 'بانتظار العميل')} value={fmtNum(c.waiting)} tone={c.waiting ? 'warning' : undefined} />
        <Kpi label={t('Order → ready', 'الطلب ← جاهز')} value={L.h(c.readyMedianH)} sub={t('median', 'الوسيط')} />
        <Kpi label={t('Ready → collected', 'جاهز ← مستلم')} value={L.h(c.collectMedianH)} sub={t('median', 'الوسيط')} />
      </div>
      <Section title={t('Stores', 'الفروع')}>
        {c.orders === 0 ? (
          <p className="text-sm text-slate-500">{t('No customer store-collection orders in this period. They appear here as soon as OTO reports "pickup from store" or "ready for collection".', 'لا توجد طلبات استلام من الفرع في هذه الفترة. تظهر هنا عندما يرسل OTO حالة "استلام من الفرع" أو "جاهز للاستلام".')}</p>
        ) : (
          <DataTable
            rows={c.stores}
            rowKey={(r) => r.code}
            columns={[
              { key: 'store', label: t('Store', 'الفرع'), render: (r) => <span><span className="text-slate-400">{r.code}</span> {r.name}</span>, sort: (r) => r.code },
              { key: 'o', label: t('Orders', 'الطلبات'), render: (r) => fmtNum(r.orders), sort: (r) => r.orders, align: 'end' },
              { key: 'c', label: t('Collected', 'مستلمة'), render: (r) => fmtNum(r.collected), sort: (r) => r.collected, align: 'end' },
              { key: 'w', label: t('Waiting', 'بانتظار'), render: (r) => fmtNum(r.waiting), sort: (r) => r.waiting, align: 'end' },
            ]}
          />
        )}
      </Section>
    </div>
  );
}
