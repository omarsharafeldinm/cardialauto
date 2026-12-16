import { useState } from 'react';
import { MapPinned, Trophy } from 'lucide-react';
import type { AreaRow, AreasData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { Tabs } from '../../components/ui';
import { DataTable, Swatch, fmtNum, fmtPct, scoreColor } from '../../components/charts';
import { ScreenPage, Section, useLabels } from './kit';

export function AreasPage() {
  const { t } = useI18n();
  return (
    <ScreenPage<AreasData> screen="areas" api="areas" showCity={false} icon={<MapPinned className="size-5" />} description={t('Which delivery company performs best in each city and region. Area score: on-time delivery 50%, success 30%, first attempt 20%. A company needs 10+ shipments in an area to be recommended.', 'أي شركة شحن أفضل في كل مدينة وإقليم. تقييم المنطقة: التسليم في الموعد 50%، النجاح 30%، أول محاولة 20%. تحتاج الشركة 10 شحنات فأكثر في المنطقة لتُرشَّح.')}>
      {(d) => <Body d={d} />}
    </ScreenPage>
  );
}

function Body({ d }: { d: AreasData }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'cities' | 'regions'>('cities');
  const rows = tab === 'cities' ? d.cities : d.regions;
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'cities', label: `${t('Cities', 'المدن')} (${d.cities.length})` }, { id: 'regions', label: `${t('Regions', 'الأقاليم')} (${d.regions.length})` }]} />
      <Section title={t('Best company per area', 'أفضل شركة لكل منطقة')} description={t('Each cell: area score, then median delivery time. The trophy marks the recommended company.', 'كل خلية: تقييم المنطقة ثم وسيط زمن التسليم. الكأس للشركة المرشحة.')}>
        <AreaTable rows={rows} d={d} />
      </Section>
    </>
  );
}

function AreaTable({ rows, d }: { rows: AreaRow[]; d: AreasData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const ids = d.companies.filter((c) => rows.some((r) => r.companies.some((x) => x.companyId === c.id))).map((c) => c.id);
  return (
    <DataTable<AreaRow>
      testId="areas-table"
      rows={rows}
      rowKey={(r) => r.area}
      initialSort={{ key: 'total', dir: 'desc' }}
      columns={[
        { key: 'area', label: t('Area', 'المنطقة'), render: (r) => <span className="font-medium text-slate-800">{r.area}</span>, sort: (r) => r.area },
        { key: 'total', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.total), sort: (r) => r.total, align: 'end' },
        { key: 'best', label: t('Recommended', 'المرشحة'), render: (r) => (r.best === null ? <span className="text-xs text-slate-400">{t('Not enough data', 'بيانات غير كافية')}</span> : <span className="inline-flex items-center gap-1.5 font-medium"><Trophy className="size-3.5 text-gold-500" /><Swatch color={L.color(r.best)} />{L.companyById(r.best)}</span>), sort: (r) => (r.best === null ? '' : L.companyById(r.best)) },
        ...ids.map((id) => ({
          key: `c${id}`,
          label: <span className="inline-flex items-center gap-1.5"><Swatch color={L.color(id)} />{L.companyById(id)}</span>,
          render: (r: AreaRow) => {
            const x = r.companies.find((c) => c.companyId === id);
            if (!x) return <span className="text-slate-300">—</span>;
            return (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={`${t('Shipments', 'الشحنات')}: ${x.count} · ${t('on time', 'في الموعد')} ${fmtPct(x.onTimePct)} · ${t('success', 'نجاح')} ${fmtPct(x.successPct)} · ${t('first attempt', 'أول محاولة')} ${fmtPct(x.firstAttemptPct)}`}>
                {x.score !== null && <span className="size-2 rounded-full" style={{ background: scoreColor(x.score) }} />}
                <span className={r.best === id ? 'font-semibold text-slate-900' : 'text-slate-700'}>{fmtNum(x.score)}</span>
                <span className="text-xs text-slate-400">{L.h(x.deliveryMedianH)} · {x.count}</span>
              </span>
            );
          },
          sort: (r: AreaRow) => r.companies.find((c) => c.companyId === id)?.score ?? null,
        })),
      ]}
    />
  );
}
