import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, Palette, RotateCcw, Save, Type, Wand2 } from 'lucide-react';
import type { ReportColors, ReportLabels } from '@shared/settings';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMeta, useRegions, useSettingsForm } from '../lib/hooks';
import { Button, Card, Field, Input, Loading, PageHeader, Select, Spinner, Switch, Tabs, Textarea } from '../components/ui';

const KEYS = [
  'report.templateId', 'report.font', 'report.showLogo', 'report.showSupervisor', 'report.boldText', 'report.hideZeroRows', 'report.includeEmptyRegions',
  'report.emptyMessage', 'report.summaryTitle', 'report.regionTitle', 'report.footerText', 'report.sendCaption', 'report.captionTemplate',
  'report.colors', 'report.labels',
] as const;

const COLOR_FIELDS: [keyof ReportColors, string, string][] = [
  ['headerBg', 'Header background', 'خلفية الرأس'],
  ['headerText', 'Header text', 'نص الرأس'],
  ['atBranch', 'At branch number', 'رقم في الفرع'],
  ['completed', 'Completed number', 'رقم المنجز'],
  ['rejected', 'Rejected number', 'رقم المرفوض'],
  ['totalBg', 'Total row', 'صف الإجمالي'],
  ['border', 'Borders', 'الحدود'],
  ['pageBg', 'Page background', 'خلفية الصفحة'],
  ['text', 'Text', 'النص'],
  ['accent', 'Accent', 'لون مميز'],
];

const LABEL_FIELDS: [keyof ReportLabels, string, string][] = [
  ['branch', 'Branch column', 'عمود الفرع'],
  ['region', 'Region column', 'عمود الإقليم'],
  ['atBranch', 'At-branch column', 'عمود في الفرع'],
  ['completed', 'Completed column', 'عمود المنجز'],
  ['rejected', 'Rejected column', 'عمود المرفوض'],
  ['supervisor', 'Supervisor column', 'عمود المشرف'],
  ['total', 'Total row', 'صف الإجمالي'],
];

export function DesignerPage() {
  const { t } = useI18n();
  const form = useSettingsForm(KEYS);
  const { data: meta } = useMeta();
  const { data: regions } = useRegions();
  const [tab, setTab] = useState<'template' | 'text' | 'colors'>('template');
  const [imageKey, setImageKey] = useState('summary');
  const [source, setSource] = useState<'sample' | 'live'>('sample');
  const [preview, setPreview] = useState<{ src: string; loading: boolean; error: string }>({ src: '', loading: false, error: '' });
  const seq = useRef(0);

  const template = meta?.templates.find((x) => x.id === form.value('report.templateId'));
  const colors = form.value('report.colors') ?? {};
  const labels = form.value('report.labels');

  const overrides = useMemo(
    () =>
      form.loading
        ? null
        : {
            templateId: form.value('report.templateId'),
            fontId: form.value('report.font'),
            showLogo: form.value('report.showLogo'),
            showSupervisor: form.value('report.showSupervisor'),
            boldText: form.value('report.boldText'),
            emptyMessage: form.value('report.emptyMessage'),
            summaryTitle: form.value('report.summaryTitle'),
            regionTitle: form.value('report.regionTitle'),
            footerText: form.value('report.footerText'),
            labels,
            colors,
          },
    [form.draft], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Debounced live preview: re-render whenever the design, the image or the data source changes.
  useEffect(() => {
    if (!overrides) return;
    const id = ++seq.current;
    setPreview((p) => ({ ...p, loading: true, error: '' }));
    const timer = setTimeout(async () => {
      try {
        const r = await api.post<{ images: { key: string; dataUrl: string }[] }>('/reports/preview', {
          source,
          keys: [imageKey],
          overrides,
          hideZeroRows: form.value('report.hideZeroRows'),
        });
        if (id === seq.current) setPreview({ src: r.images[0]?.dataUrl ?? '', loading: false, error: r.images.length ? '' : t('Nothing to show', 'لا يوجد ما يُعرض') });
      } catch (e) {
        if (id === seq.current) setPreview((p) => ({ ...p, loading: false, error: errMsg(e) }));
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [overrides, imageKey, source]); // eslint-disable-line react-hooks/exhaustive-deps

  if (form.loading || !meta) return <Loading />;

  const setColor = (k: keyof ReportColors, v: string | null) => {
    const next = { ...colors };
    if (v === null) delete next[k];
    else next[k] = v;
    form.set('report.colors', next);
  };

  return (
    <div>
      <PageHeader
        icon={<Palette className="size-5" />}
        title={t('Report designer', 'تصميم التقرير')}
        description={t('Pick a template and adjust it. The preview updates as you type; nothing changes until you save.', 'اختر قالباً وعدّله. تتحدث المعاينة مباشرة؛ لا يتغير شيء حتى تحفظ.')}
        actions={
          <>
            <Button onClick={form.reset} disabled={!form.dirty} icon={<RotateCcw className="size-4" />}>{t('Discard', 'تراجع')}</Button>
            <Button variant="primary" onClick={() => form.save(t('Design saved', 'تم حفظ التصميم'))} disabled={!form.dirty} loading={form.saving} icon={<Save className="size-4" />} data-testid="save-design">
              {t('Save design', 'حفظ التصميم')}
            </Button>
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'template', label: t('Template', 'القالب'), icon: <Wand2 className="size-4" /> },
              { id: 'text', label: t('Text', 'النصوص'), icon: <Type className="size-4" /> },
              { id: 'colors', label: t('Colours', 'الألوان'), icon: <Palette className="size-4" /> },
            ]}
          />
          {tab === 'template' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3" role="radiogroup">
                {meta.templates.map((tp) => {
                  const active = tp.id === form.value('report.templateId');
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`template-${tp.id}`}
                      onClick={() => form.set('report.templateId', tp.id)}
                      className={clsx('relative rounded-2xl border bg-white p-3 text-start transition', active ? 'border-gold-500 ring-4 ring-gold-500/15' : 'border-slate-200 hover:border-slate-300')}
                    >
                      <div className="mb-3 overflow-hidden rounded-lg border border-slate-100" style={{ background: tp.colors.pageBg }}>
                        <div className="h-5" style={{ background: tp.colors.headerBg }} />
                        <div className="space-y-1 p-2">
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="flex gap-1">
                              <div className="h-1.5 flex-1 rounded" style={{ background: tp.colors.border }} />
                              <div className="h-1.5 w-3 rounded" style={{ background: tp.colors.atBranch }} />
                              <div className="h-1.5 w-3 rounded" style={{ background: tp.colors.completed }} />
                              <div className="h-1.5 w-3 rounded" style={{ background: tp.colors.rejected }} />
                            </div>
                          ))}
                          <div className="h-2 rounded" style={{ background: tp.colors.totalBg }} />
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-slate-800">{t(tp.name, tp.nameAr)}</div>
                      <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">{tp.description}</div>
                      {active && <Check className="absolute top-2 end-2 size-5 rounded-full bg-gold-500 p-0.5 text-white" />}
                    </button>
                  );
                })}
              </div>
              <Field label={t('Font', 'الخط')}>
                <Select value={form.value('report.font')} onChange={(e) => form.set('report.font', e.target.value)}>
                  {meta.fonts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </Field>
              <Card>
                <div className="space-y-4">
                  <Switch checked={form.value('report.showLogo')} onChange={(v) => form.set('report.showLogo', v)} label={t('Show the Cardial logo', 'إظهار شعار كارديال')} />
                  <Switch checked={form.value('report.boldText')} onChange={(v) => form.set('report.boldText', v)} label={t('Bold text', 'خط عريض')} description={t('All text in the images in bold — easier to read on phones.', 'كل نصوص الصور بخط عريض — أوضح على الجوال.')} data-testid="bold-text" />
                  <Switch checked={form.value('report.showSupervisor')} onChange={(v) => form.set('report.showSupervisor', v)} label={t('Show the supervisor column', 'إظهار عمود المشرف')} />
                  <Switch checked={form.value('report.hideZeroRows')} onChange={(v) => form.set('report.hideZeroRows', v)} label={t('Hide branches with no activity', 'إخفاء الفروع بدون حركة')} />
                  <Switch checked={form.value('report.includeEmptyRegions')} onChange={(v) => form.set('report.includeEmptyRegions', v)} label={t('Send regions with no activity', 'إرسال الأقاليم بدون حركة')} description={t('Shows the “no activity” message instead of skipping the image.', 'تظهر رسالة "لا توجد حركة" بدلاً من تخطي الصورة.')} />
                </div>
              </Card>
            </div>
          )}
          {tab === 'text' && (
            <div className="space-y-4">
              <p className="rounded-xl bg-navy-50 px-3 py-2 text-xs text-navy-700">
                {t('Placeholders: ', 'المتغيرات: ')}
                <code className="ltr">{'{time} {date} {region} {completedStart} {rejectedStart}'}</code>
              </p>
              <Field label={t('Summary title', 'عنوان الملخص')}>
                <Input value={form.value('report.summaryTitle')} onChange={(e) => form.set('report.summaryTitle', e.target.value)} data-testid="summary-title" />
              </Field>
              <Field label={t('Region title', 'عنوان الإقليم')}>
                <Input value={form.value('report.regionTitle')} onChange={(e) => form.set('report.regionTitle', e.target.value)} />
              </Field>
              <Field label={t('Footer', 'التذييل')}>
                <Input value={form.value('report.footerText')} onChange={(e) => form.set('report.footerText', e.target.value)} />
              </Field>
              <Field label={t('Message when a region has no activity', 'رسالة عدم وجود حركة')}>
                <Input value={form.value('report.emptyMessage')} onChange={(e) => form.set('report.emptyMessage', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {LABEL_FIELDS.map(([k, en, ar]) => (
                  <Field key={k} label={t(en, ar)}>
                    <Input value={labels?.[k] ?? ''} onChange={(e) => form.set('report.labels', { ...labels, [k]: e.target.value })} />
                  </Field>
                ))}
              </div>
              <Card>
                <div className="space-y-3">
                  <Switch checked={form.value('report.sendCaption')} onChange={(v) => form.set('report.sendCaption', v)} label={t('Send a caption with each image', 'إرسال تعليق مع كل صورة')} />
                  <Field label={t('Caption', 'التعليق')} hint={<code className="ltr">{'{title} {time} {date} {atBranch} {completed} {rejected}'}</code>}>
                    <Textarea rows={3} value={form.value('report.captionTemplate')} onChange={(e) => form.set('report.captionTemplate', e.target.value)} disabled={!form.value('report.sendCaption')} />
                  </Field>
                </div>
              </Card>
            </div>
          )}
          {tab === 'colors' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-500">{t('Colours start from the template. Change any of them; reset to go back to the template colour.', 'الألوان تبدأ من القالب. غيّر ما تريد، أو أعده إلى لون القالب.')}</p>
              <div className="card divide-y divide-slate-100">
                {COLOR_FIELDS.map(([k, en, ar]) => {
                  const custom = colors[k];
                  const effective = custom ?? template?.colors[k] ?? '#000000';
                  return (
                    <div key={k} className="flex items-center gap-3 px-4 py-2.5">
                      <input type="color" value={effective} onChange={(e) => setColor(k, e.target.value)} className="size-9 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5" aria-label={t(en, ar)} />
                      <div className="flex-1">
                        <div className="text-sm font-medium">{t(en, ar)}</div>
                        <div className="text-xs text-slate-400 ltr">{effective}{custom ? '' : ` · ${t('template', 'القالب')}`}</div>
                      </div>
                      {custom && <Button size="sm" variant="ghost" onClick={() => setColor(k, null)}>{t('Reset', 'إعادة')}</Button>}
                    </div>
                  );
                })}
              </div>
              {Object.keys(colors).length > 0 && (
                <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => form.set('report.colors', {})}>{t('Reset all colours', 'إعادة كل الألوان')}</Button>
              )}
            </div>
          )}
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <Card
            title={t('Preview', 'معاينة')}
            actions={
              <>
                <Select value={imageKey} onChange={(e) => setImageKey(e.target.value)} className="w-auto" data-testid="preview-image">
                  <option value="summary">{t('Summary', 'الملخص')}</option>
                  {(regions ?? []).map((r) => <option key={r.id} value={`region:${r.id}`}>{r.name}</option>)}
                </Select>
                <Select value={source} onChange={(e) => setSource(e.target.value as 'sample' | 'live')} className="w-auto">
                  <option value="sample">{t('Sample data', 'بيانات تجريبية')}</option>
                  <option value="live">{t('Live data', 'بيانات مباشرة')}</option>
                </Select>
              </>
            }
          >
            <div className="relative flex min-h-80 items-start justify-center rounded-xl bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:20px_20px] p-3">
              {preview.src && <img src={preview.src} alt={t('Report preview', 'معاينة التقرير')} className={clsx('w-full max-w-[640px] rounded shadow-lg transition', preview.loading && 'opacity-60')} data-testid="preview-img" />}
              {preview.loading && <div className="absolute inset-0 flex items-center justify-center"><Spinner className="size-8 text-navy-700" /></div>}
              {preview.error && <p className="absolute inset-x-4 top-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{preview.error}</p>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
