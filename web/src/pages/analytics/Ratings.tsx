import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Medal, SlidersHorizontal } from 'lucide-react';
import { GRADES, RATING_COMPONENTS, type CompanyRating, type RatingComponentId, type RatingsData } from '@shared/analytics';
import { useI18n } from '../../lib/i18n';
import { useIsAdmin, useSettingsForm } from '../../lib/hooks';
import { Button, Field, Input, Modal } from '../../components/ui';
import { DataTable, GradeBadge, LineChart, Meter, ScoreRing, Stars, fmtNum, fmtPct, gradeColor, type Column } from '../../components/charts';
import { CompanyCell, ScreenPage, Section, useLabels } from './kit';

export function RatingsPage() {
  const { t } = useI18n();
  const admin = useIsAdmin();
  const [edit, setEdit] = useState(false);
  return (
    <>
      <ScreenPage<RatingsData>
        screen="ratings"
        api="ratings"
        icon={<Medal className="size-5" />}
        description={t('A 0–100 score for every delivery company, built from eight measured components. Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, E below.', 'درجة من 0 إلى 100 لكل شركة شحن من ثمانية مكونات مقاسة. الدرجات: A ≥ 90، B ≥ 80، C ≥ 70، D ≥ 60، E أقل.')}
        actions={admin && <Button icon={<SlidersHorizontal className="size-4" />} onClick={() => setEdit(true)} data-testid="edit-weights">{t('Weights & targets', 'الأوزان والمستهدفات')}</Button>}
      >
        {(d) => <Body d={d} />}
      </ScreenPage>
      {edit && <WeightsModal onClose={() => setEdit(false)} />}
    </>
  );
}

function Body({ d }: { d: RatingsData }) {
  const { t } = useI18n();
  const L = useLabels(d);
  const rated = d.ratings.filter((r) => !r.insufficient);
  const weeks = d.ratings[0]?.weekly.map((w) => w.week) ?? [];
  const compLabel = (id: RatingComponentId) => {
    const c = RATING_COMPONENTS.find((x) => x.id === id)!;
    return t(c.en, c.ar);
  };
  const cols: Column<CompanyRating>[] = [
    { key: 'rank', label: '#', render: (r) => r.rank ?? '—', sort: (r) => r.rank ?? 999 },
    { key: 'company', label: t('Company', 'الشركة'), render: (r) => <CompanyCell c={r.company} base={d} />, sort: (r) => r.company.name },
    { key: 'score', label: t('Score', 'التقييم'), render: (r) => (r.insufficient ? <span className="text-xs text-slate-400">{t(`Under ${d.targets.minVolume} shipments`, `أقل من ${d.targets.minVolume} شحنة`)}</span> : <span className="inline-flex items-center gap-2"><GradeBadge grade={r.grade} /> <span className="font-semibold tabular-nums">{fmtNum(r.score, 1)}</span></span>), sort: (r) => (r.insufficient ? -1 : r.score) },
    { key: 'volume', label: t('Shipments', 'الشحنات'), render: (r) => fmtNum(r.volume), sort: (r) => r.volume, align: 'end' },
    ...RATING_COMPONENTS.map((c): Column<CompanyRating> => ({
      key: c.id,
      label: <span title={t(c.how.en, c.how.ar)}>{t(c.en, c.ar)}</span>,
      render: (r) => {
        const x = r.components.find((k) => k.id === c.id);
        return x ? <div title={x.value === null ? '' : x.unit === '%' ? fmtPct(x.value) : L.h(x.value)}><Meter value={x.score} /></div> : '—';
      },
      sort: (r) => r.components.find((k) => k.id === c.id)?.score ?? null,
    })),
  ];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="rating-cards">
        {d.ratings.map((r) => (
          <div key={r.company.id} className="card flex gap-4 p-5" data-testid="rating-card">
            <ScoreRing score={r.insufficient ? null : r.score} grade={r.insufficient ? '—' : r.grade} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <CompanyCell c={r.company} base={d} />
                {r.rank && <span className="text-xs font-semibold text-slate-400">#{r.rank}</span>}
              </div>
              {!r.insufficient && <Stars value={r.stars} />}
              <div className="text-xs text-slate-500">{fmtNum(r.volume)} {t('shipments', 'شحنة')}{r.insufficient && ` · ${t('not rated: too few shipments', 'بدون تقييم: عدد قليل')}`}</div>
              {!!r.strengths.length && <div className="text-xs text-slate-600"><span className="font-semibold text-[#0a8a1d]">+ </span>{r.strengths.map(compLabel).join('، ')}</div>}
              {!!r.weaknesses.length && <div className="text-xs text-slate-600"><span className="font-semibold text-[#c23030]">− </span>{r.weaknesses.map(compLabel).join('، ')}</div>}
            </div>
          </div>
        ))}
      </div>

      <Section title={t('Score by component', 'التقييم حسب المكوّن')} description={t('Each component scores 0–100; hover a bar to see the measured value. Missing components are left out and the other weights rescaled.', 'كل مكوّن من 0 إلى 100؛ مرّر فوق الشريط لرؤية القيمة. المكونات غير المتاحة تُستبعد ويُعاد توزيع الأوزان.')}>
        <DataTable rows={d.ratings} columns={cols} rowKey={(r) => r.company.id} initialSort={{ key: 'rank', dir: 'asc' }} testId="rating-table" />
      </Section>

      {rated.length > 0 && weeks.length > 1 && (
        <Section title={t('Weekly trend', 'الاتجاه الأسبوعي')} description={t('Score of each week (Sunday to Saturday) for the last 8 weeks', 'تقييم كل أسبوع خلال آخر 8 أسابيع')}>
          <LineChart testId="rating-trend" labels={weeks} series={rated.map((r) => ({ key: r.company.id, label: L.company(r.company), color: L.color(r.company.id), values: r.weekly.map((w) => w.score) }))} refLine={{ value: 80, label: 'B' }} />
        </Section>
      )}

      <Section title={<span className="inline-flex items-center gap-2"><BookOpen className="size-4" />{t('How the rating works', 'طريقة احتساب التقييم')}</span>}>
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]" data-testid="methodology">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-start text-xs text-slate-500">
                <th className="py-2 text-start">{t('Component', 'المكوّن')}</th>
                <th className="py-2 text-start">{t('How it is measured', 'طريقة القياس')}</th>
                <th className="py-2 text-end">{t('Weight', 'الوزن')}</th>
              </tr>
            </thead>
            <tbody>
              {RATING_COMPONENTS.map((c) => (
                <tr key={c.id} className="border-b border-slate-50 align-top">
                  <td className="py-2 pe-4 font-medium text-slate-800">{t(c.en, c.ar)}</td>
                  <td className="py-2 pe-4 text-slate-600">{t(c.how.en, c.how.ar)}</td>
                  <td className="py-2 text-end tabular-nums">{d.weights[c.id]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="space-y-3 text-sm text-slate-600">
            <p>{t(`Targets: pickup within ${d.targets.pickupHours}h (or the company's own SLA), delivery within ${d.targets.deliveryHours}h, stuck after ${d.targets.stuckHours}h without an update.`, `المستهدفات: الاستلام خلال ${d.targets.pickupHours} ساعة (أو اتفاقية الشركة)، التسليم خلال ${d.targets.deliveryHours} ساعة، والشحنة متعطلة بعد ${d.targets.stuckHours} ساعة بدون تحديث.`)}</p>
            <p>{t(`Score = Σ (component × weight) ÷ Σ weights. Stars = score ÷ 20. Companies with fewer than ${d.targets.minVolume} shipments are not ranked.`, `التقييم = مجموع (المكوّن × الوزن) ÷ مجموع الأوزان. النجوم = التقييم ÷ 20. الشركات بأقل من ${d.targets.minVolume} شحنة لا تُرتّب.`)}</p>
            <ul className="space-y-1">
              {GRADES.map((g) => (
                <li key={g.grade} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: gradeColor(g.grade) }} />
                  <b>{g.grade}</b> {t(g.en, g.ar)} — {g.min > 0 ? `≥ ${g.min}` : t('below 60', 'أقل من 60')}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>
    </>
  );
}

const KEYS = ['analytics.ratingWeights', 'analytics.deliveryTargetHours', 'analytics.stuckHours', 'analytics.prepTargetHours', 'analytics.minVolume'] as const;

function WeightsModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const form = useSettingsForm(KEYS);
  const w = form.value('analytics.ratingWeights');
  const total = w ? Object.values(w).reduce((a, b) => a + (Number(b) || 0), 0) : 0;
  const num = (k: (typeof KEYS)[number], label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input type="number" min={1} value={String(form.value(k) ?? '')} onChange={(e) => form.set(k, Number(e.target.value) as never)} data-testid={`setting-${k}`} />
    </Field>
  );
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Rating weights & targets', 'أوزان التقييم والمستهدفات')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('Cancel', 'إلغاء')}</Button>
          <Button
            variant="primary"
            loading={form.saving}
            disabled={!form.dirty || total <= 0}
            data-testid="save-weights"
            onClick={async () => {
              if (await form.save(t('Saved', 'تم الحفظ'))) {
                qc.invalidateQueries({ queryKey: ['analytics'] });
                onClose();
              }
            }}
          >
            {t('Save', 'حفظ')}
          </Button>
        </>
      }
    >
      {form.loading || !w ? null : (
        <div className="space-y-5">
          <div>
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-semibold text-slate-800">{t('Weights', 'الأوزان')}</span>
              <span className="text-xs text-slate-500">{t('Total', 'المجموع')}: {total} · {t('shares are weight ÷ total', 'الحصة = الوزن ÷ المجموع')}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {RATING_COMPONENTS.map((c) => (
                <label key={c.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span>{t(c.en, c.ar)}</span>
                  <span className="flex items-center gap-2">
                    <Input type="number" min={0} max={100} className="h-8 w-20" value={String(w[c.id])} data-testid={`weight-${c.id}`} onChange={(e) => form.set('analytics.ratingWeights', { ...w, [c.id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
                    <span className="w-10 text-end text-xs text-slate-500 tabular-nums">{total ? Math.round((w[c.id] / total) * 100) : 0}%</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {num('analytics.deliveryTargetHours', t('Delivery target (hours)', 'مستهدف التسليم (ساعات)'), t('From shipment creation to delivery', 'من إنشاء الشحنة حتى التسليم'))}
            {num('analytics.stuckHours', t('Stuck after (hours without update)', 'متعطلة بعد (ساعات بدون تحديث)'))}
            {num('analytics.prepTargetHours', t('Store preparation target (hours)', 'مستهدف تجهيز الفرع (ساعات)'), t('From order assignment to shipment creation', 'من إسناد الطلب حتى إنشاء الشحنة'))}
            {num('analytics.minVolume', t('Minimum shipments to rate', 'أقل عدد شحنات للتقييم'))}
          </div>
          <p className="text-xs text-slate-500">{t('The pickup target is the SLA set for each company on the Delivery companies screen.', 'مستهدف الاستلام هو اتفاقية مستوى الخدمة لكل شركة في شاشة شركات الشحن.')}</p>
        </div>
      )}
    </Modal>
  );
}
