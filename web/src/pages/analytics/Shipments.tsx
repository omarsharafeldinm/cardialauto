import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { STAGES, type ShipmentsData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Input, Select } from '../../components/ui';
import { fmtNum } from '../../components/charts';
import { ScreenPage, Section, ShipmentTable, useFilter } from './kit';
import { MonthlyCompanies } from './Monthly';

const FLAGS = [
  { id: 'stuck', en: 'Stuck', ar: 'متعطلة' },
  { id: 'overdue', en: 'Pickup overdue', ar: 'استلام متأخر' },
  { id: 'failed', en: 'Failed attempt', ar: 'محاولة فاشلة' },
  { id: 'rto', en: 'Returned to origin', ar: 'إرجاع للمصدر' },
  { id: 'reverse', en: 'Customer return', ar: 'مرتجع عميل' },
  { id: 'warehouse', en: 'From warehouse', ar: 'من المستودع' },
];

export function ShipmentsPage() {
  const { t } = useI18n();
  const { params, set, qs } = useFilter();
  const [text, setText] = useState(params.get('q') ?? '');
  useEffect(() => {
    const h = setTimeout(() => set({ q: text.trim() || undefined }), 350);
    return () => clearTimeout(h);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const stage = params.get('stage') ?? '';
  const flag = params.get('flag') ?? '';
  const extra = new URLSearchParams(Object.entries({ q: params.get('q') ?? '', stage, flag }).filter(([, v]) => v)).toString();
  return (
    <ScreenPage<ShipmentsData>
      screen="shipments"
      api="shipments"
      extra={extra}
      icon={<Search className="size-5" />}
      description={t('Find any shipment by order, shipment number, store or city, filter by stage or problem, and open its full status history.', 'ابحث عن أي شحنة برقم الطلب أو الشحنة أو الفرع أو المدينة، وفلتر حسب المرحلة أو المشكلة، وافتح سجل حالاتها كاملاً.')}
    >
      {(d) => (
        <>
        <MonthlyCompanies filterQs={qs} />
        <Section
          title={`${fmtNum(d.total)} ${t('shipments', 'شحنة')}${d.total > d.rows.length ? ` · ${t('showing', 'المعروض')} ${fmtNum(d.rows.length)}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Input className="h-9 w-56" placeholder={t('Order, shipment no., store, city…', 'الطلب، رقم الشحنة، الفرع، المدينة…')} value={text} onChange={(e) => setText(e.target.value)} data-testid="shipment-search" />
              <Select className="h-9 w-44 py-0 text-sm" value={stage} onChange={(e) => set({ stage: e.target.value || undefined })} data-testid="shipment-stage">
                <option value="">{t('All stages', 'كل المراحل')}</option>
                {STAGES.map((s) => <option key={s.id} value={s.id}>{t(s.en, s.ar)}</option>)}
              </Select>
              <Select className="h-9 w-44 py-0 text-sm" value={flag} onChange={(e) => set({ flag: e.target.value || undefined })} data-testid="shipment-flag">
                <option value="">{t('Any problem', 'أي مشكلة')}</option>
                {FLAGS.map((f) => <option key={f.id} value={f.id}>{t(f.en, f.ar)}</option>)}
              </Select>
            </div>
          }
        >
          <ShipmentTable rows={d.rows} base={d} testId="shipments-table" show={['company', 'store', 'supervisor', 'city', 'stage', 'update', 'age', 'attempts']} />
        </Section>
        </>
      )}
    </ScreenPage>
  );
}
