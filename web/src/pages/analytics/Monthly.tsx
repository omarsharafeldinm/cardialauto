import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Download } from 'lucide-react';
import type { MonthlyData } from '@shared/analytics';
import { api, errMsg } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Input, Loading, Select } from '../../components/ui';
import { DataTable, Swatch, companyColors, fmtNum } from '../../components/charts';

type Row = MonthlyData['rows'][number];
type Measure = 'created' | 'delivered' | 'canceled';

function thisMonth() {
  return new Date().toLocaleDateString('sv-SE').slice(0, 7);
}

/**
 * Shipments per delivery company per month, with a month picker (the last month shown) and
 * how many months to show. `filterQs` passes the page's other filters (store, region, …).
 */
export function MonthlyCompanies({ filterQs = '' }: { filterQs?: string }) {
  const { t, lang } = useI18n();
  const [month, setMonth] = useState(thisMonth());
  const [months, setMonths] = useState(6);
  const [measure, setMeasure] = useState<Measure>('created');
  const qs = [filterQs.split('&').filter((p) => p && !/^(from|to)=/.test(p)).join('&'), `month=${month}`, `months=${months}`].filter(Boolean).join('&');
  const { data, isLoading, error, isFetching } = useQuery({ queryKey: ['analytics', 'monthly', qs], queryFn: () => api.get<MonthlyData>(`/analytics/monthly?${qs}`), placeholderData: (p) => p });
  const color = companyColors((data?.companies ?? []).map((c) => c.id));
  const name = (r: Row) => (lang === 'ar' && r.company.nameAr ? r.company.nameAr : r.company.name);
  const label = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'short', year: 'numeric' });
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return (
    <section className="card" data-testid="monthly-companies">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays className="size-4" />{t('Shipments per company per month', 'الشحنات لكل شركة شحن شهرياً')}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('By the month the shipment was created.', 'حسب شهر إنشاء الشحنة.')}
            {data?.dataFrom && ` ${t('Stored data covers', 'البيانات المخزنة من')} ${data.dataFrom} → ${data.dataTo}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="month" className="h-9 w-40" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('Month', 'الشهر')} data-testid="monthly-month" />
          <Select className="h-9 w-36 py-0 text-sm" value={String(months)} onChange={(e) => setMonths(Number(e.target.value))} aria-label={t('Months', 'الأشهر')} data-testid="monthly-count">
            {[1, 3, 6, 12, 24].map((n) => <option key={n} value={n}>{n === 1 ? t('This month only', 'هذا الشهر فقط') : t(`Last ${n} months`, `آخر ${n} أشهر`)}</option>)}
          </Select>
          <Select className="h-9 w-36 py-0 text-sm" value={measure} onChange={(e) => setMeasure(e.target.value as Measure)} aria-label={t('Count', 'العدد')} data-testid="monthly-measure">
            <option value="created">{t('All shipments', 'كل الشحنات')}</option>
            <option value="delivered">{t('Delivered', 'المسلّمة')}</option>
            <option value="canceled">{t('Cancelled', 'الملغاة')}</option>
          </Select>
          <a href={`/api/analytics/monthly/export.xlsx?${qs}&lang=${lang}`} download className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" data-testid="monthly-export">
            <Download className="size-3.5" />Excel
          </a>
        </div>
      </header>
      <div className={`p-5 ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <Loading />
        ) : error ? (
          <p className="text-sm text-red-600">{errMsg(error)}</p>
        ) : data ? (
          <DataTable<Row>
            testId="monthly-table"
            rows={data.rows}
            rowKey={(r) => r.company.id}
            empty={t('No shipments in these months', 'لا توجد شحنات في هذه الأشهر')}
            columns={[
              { key: 'company', label: t('Company', 'الشركة'), render: (r) => <span className="inline-flex items-center gap-2 font-medium text-slate-800"><Swatch color={color(r.company.id)} />{name(r)}</span>, sort: (r) => name(r) },
              ...data.months.map((m, i) => ({ key: m, label: label(m), render: (r: Row) => fmtNum(r[measure][i]), sort: (r: Row) => r[measure][i], align: 'end' as const })),
              { key: 'total', label: t('Total', 'الإجمالي'), render: (r) => <b>{fmtNum(sum(r[measure]))}</b>, sort: (r) => sum(r[measure]), align: 'end' },
            ]}
          />
        ) : null}
        {data && data.rows.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-end gap-x-4 gap-y-1 text-xs text-slate-500" data-testid="monthly-totals">
            {data.months.map((m, i) => <span key={m}>{label(m)}: <b className="text-slate-800 tabular-nums">{fmtNum(data.totals[measure][i])}</b></span>)}
          </div>
        )}
      </div>
    </section>
  );
}
