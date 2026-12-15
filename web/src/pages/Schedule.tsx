import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarClock, Clock, Pause, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { daySlots, fmtMinutes, hm, type HoldPeriod } from '@shared/schedule';
import { api } from '../lib/api';
import { DAYS, useI18n } from '../lib/i18n';
import { useSettingsForm } from '../lib/hooks';
import { Button, Card, Field, IconButton, Input, Loading, PageHeader, Select, Switch } from '../components/ui';
import { RegionOrder } from '../components/Sequence';

const KEYS = [
  'schedule.enabled', 'schedule.intervalMinutes', 'schedule.minuteOffset', 'schedule.activeFrom', 'schedule.activeTo', 'schedule.days',
  'schedule.holdPeriods', 'schedule.catchupMinutes', 'schedule.refreshBeforeRun', 'report.summaryPosition',
] as const;

const INTERVALS = [15, 30, 60, 90, 120, 180, 240];

export function SchedulePage() {
  const { t, fmtDateTime } = useI18n();
  const form = useSettingsForm(KEYS);
  const { data: status } = useQuery({ queryKey: ['scheduler-status'], queryFn: () => api.get<{ nextReportAt: string | null; running: boolean }>('/scheduler/status'), refetchInterval: 30_000 });

  if (form.loading) return <Loading />;
  const holds = (form.value('schedule.holdPeriods') ?? []) as HoldPeriod[];
  const days = form.value('schedule.days') ?? [];
  const rules = {
    enabled: form.value('schedule.enabled'),
    intervalMinutes: form.value('schedule.intervalMinutes'),
    minuteOffset: form.value('schedule.minuteOffset'),
    activeFrom: form.value('schedule.activeFrom'),
    activeTo: form.value('schedule.activeTo'),
    days,
    holds,
  };
  const slots = daySlots(rules);
  const sends = slots.filter((s) => s.state === 'send');
  const setHold = (i: number, patch: Partial<HoldPeriod>) => form.set('schedule.holdPeriods', holds.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const interval = form.value('schedule.intervalMinutes');

  return (
    <div>
      <PageHeader
        icon={<CalendarClock className="size-5" />}
        title={t('Schedule & sequence', 'الجدولة والتسلسل')}
        description={t('When reports are issued, when they are on hold, and in what order the images are sent.', 'متى تصدر التقارير، ومتى تتوقف، وبأي ترتيب تُرسل الصور.')}
        actions={
          <>
            <Button onClick={form.reset} disabled={!form.dirty} icon={<RotateCcw className="size-4" />}>{t('Discard', 'تراجع')}</Button>
            <Button variant="primary" onClick={() => form.save(t('Schedule saved', 'تم حفظ الجدولة'))} disabled={!form.dirty} loading={form.saving} icon={<Save className="size-4" />} data-testid="save-schedule">
              {t('Save', 'حفظ')}
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <Switch
                name="schedule-enabled"
                checked={form.value('schedule.enabled')}
                onChange={(v) => form.set('schedule.enabled', v)}
                label={t('Send reports automatically', 'إرسال التقارير تلقائياً')}
                description={form.value('schedule.enabled') ? t('The scheduler issues each report on time.', 'يصدر المجدول كل تقرير في وقته.') : t('Paused. Reports are only sent manually.', 'متوقف. يُرسل التقرير يدوياً فقط.')}
              />
              {status?.nextReportAt && form.value('schedule.enabled') && !form.dirty && (
                <div className="inline-flex items-center gap-2 rounded-xl bg-navy-50 px-3 py-2 text-sm text-navy-800">
                  <Clock className="size-4" /> {t('Next report', 'التقرير القادم')}: <b>{fmtDateTime(status.nextReportAt, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</b>
                </div>
              )}
            </div>
          </Card>

          <Card title={t('Frequency', 'التكرار')}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label={t('Every', 'كل')}>
                <Select value={INTERVALS.includes(interval) ? interval : 'custom'} onChange={(e) => e.target.value !== 'custom' && form.set('schedule.intervalMinutes', Number(e.target.value))} data-testid="interval">
                  {INTERVALS.map((m) => <option key={m} value={m}>{m % 60 === 0 ? t(`${m / 60} hour${m > 60 ? 's' : ''}`, m === 60 ? 'ساعة' : `${m / 60} ساعات`) : t(`${m} minutes`, `${m} دقيقة`)}</option>)}
                  {!INTERVALS.includes(interval) && <option value="custom">{t(`${interval} minutes`, `${interval} دقيقة`)}</option>}
                </Select>
              </Field>
              <Field label={t('At minute', 'عند الدقيقة')} hint={t('0 = on the hour', '0 = رأس الساعة')}>
                <Input type="number" min={0} max={59} value={form.value('schedule.minuteOffset')} onChange={(e) => form.set('schedule.minuteOffset', Number(e.target.value))} />
              </Field>
              <Field label={t('First report', 'أول تقرير')}>
                <Input type="time" value={form.value('schedule.activeFrom')} onChange={(e) => form.set('schedule.activeFrom', e.target.value)} data-testid="active-from" />
              </Field>
              <Field label={t('Last report', 'آخر تقرير')} hint={t('Can be after midnight, e.g. 00:00', 'يمكن أن يكون بعد منتصف الليل، مثل 00:00')}>
                <Input type="time" value={form.value('schedule.activeTo')} onChange={(e) => form.set('schedule.activeTo', e.target.value)} data-testid="active-to" />
              </Field>
            </div>
            <div className="mt-5">
              <p className="label">{t('Days', 'الأيام')}</p>
              <div className="flex flex-wrap gap-2">
                {DAYS.map(([en, ar], i) => {
                  const on = days.includes(i);
                  return (
                    <button key={i} type="button" aria-pressed={on} onClick={() => form.set('schedule.days', on ? days.filter((d) => d !== i) : [...days, i].sort())} className={clsx('rounded-xl px-3.5 py-2 text-sm font-medium transition', on ? 'bg-navy-900 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50')}>
                      {t(en, ar)}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card
            title={t('Hold times', 'أوقات الإيقاف')}
            description={t('No report is issued inside these periods (e.g. a midday break). Overnight periods like 23:00–07:00 work too.', 'لا يصدر أي تقرير خلال هذه الفترات (مثل استراحة الظهر). الفترات الليلية مثل 23:00–07:00 مدعومة.')}
            actions={<Button size="sm" variant="subtle" icon={<Plus className="size-3.5" />} onClick={() => form.set('schedule.holdPeriods', [...holds, { from: '13:00', to: '16:00' }])} data-testid="add-hold">{t('Add hold', 'إضافة إيقاف')}</Button>}
          >
            {holds.length ? (
              <ul className="space-y-2" data-testid="holds">
                {holds.map((h, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50/60 px-3 py-2 ring-1 ring-amber-200/70">
                    <Pause className="size-4 text-amber-600" />
                    <span className="text-sm text-slate-600">{t('From', 'من')}</span>
                    <Input type="time" className="w-32" value={h.from} onChange={(e) => setHold(i, { from: e.target.value })} aria-label={t('Hold from', 'الإيقاف من')} />
                    <span className="text-sm text-slate-600">{t('to', 'إلى')}</span>
                    <Input type="time" className="w-32" value={h.to} onChange={(e) => setHold(i, { to: e.target.value })} aria-label={t('Hold to', 'الإيقاف إلى')} />
                    <span className="text-xs text-slate-500">{hm(h.from) > hm(h.to) ? t('(overnight)', '(ليلي)') : ''}</span>
                    <IconButton label={t('Remove', 'إزالة')} className="ms-auto hover:text-red-600" onClick={() => form.set('schedule.holdPeriods', holds.filter((_, j) => j !== i))}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">{t('No hold times — reports run through the whole active window.', 'لا توجد أوقات إيقاف — تصدر التقارير طوال الفترة النشطة.')}</p>
            )}
          </Card>

          {form.value('schedule.enabled') && (sends.length === 0 || days.length === 0) && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {t('With these settings no report will ever be sent. Check the first/last report times, the days and the hold times.', 'بهذه الإعدادات لن يُرسل أي تقرير. راجع وقت أول وآخر تقرير والأيام وأوقات الإيقاف.')}
            </div>
          )}
          <Card title={t('Today’s timeline', 'الجدول اليومي')} description={t(`${sends.length} reports per active day`, `${sends.length} تقرير في كل يوم نشط`)}>
            <Timeline slots={slots} holds={holds} />
            <div className="mt-4 flex flex-wrap gap-1.5" data-testid="send-times">
              {slots.filter((s) => s.state !== 'outside').map((s) => (
                <span key={s.minute} className={clsx('rounded-lg px-2 py-1 text-xs font-semibold tabular-nums ltr', s.state === 'send' ? 'bg-navy-900 text-white' : 'bg-amber-100 text-amber-700 line-through')}>
                  {fmtMinutes(s.minute)}
                </span>
              ))}
            </div>
          </Card>

          <Card title={t('Reliability', 'الموثوقية')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('Catch-up window (minutes)', 'نافذة التعويض (دقائق)')} hint={t('If the server was down at report time, send the missed report when it is back within this window.', 'إذا توقف الخادم وقت التقرير، يُرسل التقرير الفائت عند عودته خلال هذه المدة.')}>
                <Input type="number" min={0} max={720} value={form.value('schedule.catchupMinutes')} onChange={(e) => form.set('schedule.catchupMinutes', Number(e.target.value))} />
              </Field>
              <div className="pt-7">
                <Switch checked={form.value('schedule.refreshBeforeRun')} onChange={(v) => form.set('schedule.refreshBeforeRun', v)} label={t('Sync OTO right before each report', 'مزامنة OTO قبل كل تقرير')} description={t('Recommended: numbers are fresh to the minute.', 'موصى به: أرقام محدثة للدقيقة.')} />
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={t('Send sequence', 'تسلسل الإرسال')} description={t('Each report is sent as these images, in this order.', 'يُرسل كل تقرير بهذه الصور وبهذا الترتيب.')}>
            <Field label={t('Summary image', 'صورة الملخص')} className="mb-4">
              <Select value={form.value('report.summaryPosition')} onChange={(e) => form.set('report.summaryPosition', e.target.value as 'first' | 'last' | 'none')} data-testid="summary-position">
                <option value="first">{t('First, before the regions', 'أولاً، قبل الأقاليم')}</option>
                <option value="last">{t('Last, after the regions', 'أخيراً، بعد الأقاليم')}</option>
                <option value="none">{t('Do not send', 'لا تُرسل')}</option>
              </Select>
            </Field>
            <RegionOrder summaryPosition={form.value('report.summaryPosition')} />
            <p className="hint mt-3">{t('Region order is saved as soon as you move it. The summary position is saved with “Save”.', 'يُحفظ ترتيب الأقاليم فور تحريكه. موضع الملخص يُحفظ بزر "حفظ".')}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Timeline({ slots, holds }: { slots: { minute: number; state: string }[]; holds: HoldPeriod[] }) {
  const { t } = useI18n();
  const pct = (m: number) => `${(m / 1440) * 100}%`;
  const ranges = holds.flatMap((h) => {
    const a = hm(h.from);
    const b = hm(h.to);
    if (a === b) return [];
    return a < b ? [[a, b]] : [[a, 1440], [0, b]];
  });
  return (
    <div>
      <div className="relative h-12 overflow-hidden rounded-xl bg-slate-100 ltr" dir="ltr">
        {ranges.map(([a, b], i) => <div key={i} className="absolute inset-y-0 bg-[repeating-linear-gradient(45deg,#fde68a_0,#fde68a_6px,#fef3c7_6px,#fef3c7_12px)]" style={{ left: pct(a), width: pct(b - a) }} />)}
        {slots.map((s) => (
          <div key={s.minute} title={fmtMinutes(s.minute)} className={clsx('absolute top-2 bottom-2 w-1 -translate-x-1/2 rounded-full', s.state === 'send' ? 'bg-navy-900' : s.state === 'hold' ? 'bg-amber-500/60' : 'bg-slate-300')} style={{ left: pct(s.minute) }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-400 tabular-nums" dir="ltr">
        {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => <span key={h}>{String(h).padStart(2, '0')}</span>)}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-1 rounded bg-navy-900" />{t('Report sent', 'يُرسل تقرير')}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-amber-200" />{t('Hold', 'إيقاف')}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-1 rounded bg-slate-300" />{t('Outside active hours', 'خارج الفترة النشطة')}</span>
      </div>
    </div>
  );
}
