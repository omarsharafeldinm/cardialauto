import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import {
  ArrowDown, ArrowUp, BookmarkPlus, ChevronDown, ChevronRight, Download, FileSpreadsheet, FileText, History, LayoutTemplate, Mail, Pencil, Play, RotateCcw, Save, Send, Settings2, Sheet, Trash2,
} from 'lucide-react';
import {
  CARRIER_SECTIONS, CARRIER_SHEETS, SHEET_COLUMNS, normalizeDesign, type Audience, type CarrierDesign, type CarrierProfile, type CarrierRun, type CarrierSheetId, type DeliveryCompany,
} from '@shared/carrier';
import type { PublicSettings } from '@shared/settings';
import { api, downloadFile, errMsg } from '../lib/api';
import { DAYS, useI18n } from '../lib/i18n';
import { useIsAdmin, useSettings, useSettingsForm } from '../lib/hooks';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Switch, Tabs, Textarea, useConfirm } from '../components/ui';
import { StatusPicker } from './Settings';
import { ExtractBar, useCompanies } from './Carriers';

type Tab = 'builder' | 'layouts' | 'history' | 'settings';

export function CarrierReportsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = ((params.get('tab') as Tab) || 'builder') as Tab;
  const [opened, setOpened] = useState<CarrierProfile | null>(null);
  return (
    <div>
      <PageHeader
        icon={<FileSpreadsheet className="size-5" />}
        title={t('Delivery company reports', 'تقارير شركات الشحن')}
        description={t('Daily pickup analysis per delivery company: awaiting pickup, collection times and partial collections — as Excel, by e-mail every morning.', 'تحليل يومي للاستلام لكل شركة شحن: الشحنات المنتظرة ومدد الاستلام والاستلام الجزئي — بملف Excel يُرسل بالبريد كل صباح.')}
      />
      <ExtractBar />
      <Tabs
        value={tab}
        onChange={(v) => setParams({ tab: v })}
        tabs={[
          { id: 'builder', label: t('Excel builder', 'مصمم Excel'), icon: <Sheet className="size-4" /> },
          { id: 'layouts', label: t('Saved layouts', 'القوالب المحفوظة'), icon: <LayoutTemplate className="size-4" /> },
          { id: 'history', label: t('Sent reports', 'التقارير المرسلة'), icon: <History className="size-4" /> },
          { id: 'settings', label: t('Daily schedule & rules', 'الجدولة والقواعد'), icon: <Settings2 className="size-4" /> },
        ]}
      />
      {tab === 'builder' && <Builder profile={opened} onProfileSaved={setOpened} />}
      {tab === 'layouts' && (
        <Layouts
          onOpen={(p) => {
            setOpened(p);
            setParams({ tab: 'builder' });
          }}
        />
      )}
      {tab === 'history' && <RunHistory />}
      {tab === 'settings' && <CarrierSettings />}
    </div>
  );
}

/* ------------------------------------------------------------------ builder */

function savedDesign(settings: PublicSettings | undefined, audience: Audience): CarrierDesign {
  const key = audience === 'internal' ? 'carrier.internalDesign' : 'carrier.externalDesign';
  return normalizeDesign((settings?.[key] as CarrierDesign | undefined) ?? null, audience);
}

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function Builder({ profile, onProfileSaved }: { profile: CarrierProfile | null; onProfileSaved: (p: CarrierProfile) => void }) {
  const { t, lang } = useI18n();
  const admin = useIsAdmin();
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const { data: companies = [] } = useCompanies();
  const [audience, setAudience] = useState<Audience>(profile?.audience ?? 'external');
  const [companyId, setCompanyId] = useState<number | ''>('');
  const [reportDate, setReportDate] = useState('');
  const [design, setDesign] = useState<CarrierDesign | null>(profile?.design ?? null);
  const [notes, setNotes] = useState('');
  const [openSheet, setOpenSheet] = useState<CarrierSheetId | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [testTo, setTestTo] = useState('');
  const [saveOpen, setSaveOpen] = useState(false);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    if (profile) {
      setAudience(profile.audience);
      setDesign(profile.design);
    }
  }, [profile]);
  useEffect(() => {
    if (settings && !design) setDesign(savedDesign(settings, audience));
  }, [settings, design, audience]);
  const active = companies.filter((c) => c.active);
  useEffect(() => {
    if (companyId === '' && active.length) setCompanyId([...active].sort((a, b) => (b.awaiting ?? 0) - (a.awaiting ?? 0))[0].id);
  }, [active, companyId]);

  const body = useMemo(() => ({ audience, companyId: audience === 'external' ? companyId || undefined : undefined, reportDate: reportDate || undefined, design, notes }), [audience, companyId, reportDate, design, notes]);
  const debounced = useDebounced(body, 500);
  const preview = useQuery({
    queryKey: ['carrier-preview', debounced],
    queryFn: () => api.post<{ html: string; reportDate: string }>('/carriers/preview', debounced),
    enabled: !!design && (audience === 'internal' || !!companyId),
    placeholderData: (prev) => prev,
  });

  if (!design || !settings) return <Loading />;
  const d = design;
  const set = (patch: Partial<CarrierDesign>) => setDesign({ ...d, ...patch });
  const company = companies.find((c) => c.id === companyId);
  const isDefault = JSON.stringify(d) === JSON.stringify(savedDesign(settings, audience));

  function switchAudience(a: Audience) {
    setAudience(a);
    setDesign(savedDesign(settings, a));
    setOpenSheet(null);
  }

  async function download(format: 'xlsx' | 'pdf') {
    setBusy(format);
    try {
      const name = await downloadFile('/carriers/export', { ...body, format }, `report.${format}`);
      toast.success(t(`Downloaded ${name}`, `تم تنزيل ${name}`));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function send(test: boolean) {
    if (!test) {
      const to = audience === 'external' ? (company?.emails ?? []) : String(settings?.['carrier.internalEmails'] ?? '').split(/[\s,;]+/).filter(Boolean);
      if (!to.length) {
        toast.error(audience === 'external' ? t('Add report e-mails to this company first (Delivery companies page).', 'أضف بريد التقرير لهذه الشركة أولاً (صفحة شركات الشحن).') : t('Add internal report recipients in "Daily schedule & rules".', 'أضف مستلمي التقرير الداخلي في "الجدولة والقواعد".'));
        return;
      }
      if (!(await confirm(<>{t('Send this report now to:', 'إرسال هذا التقرير الآن إلى:')}<div className="mt-2 font-medium ltr">{to.join(', ')}</div></>, false))) return;
    }
    setBusy(test ? 'test' : 'send');
    try {
      const run = await api.post<CarrierRun>('/carriers/send', { ...body, audiences: [audience], companyIds: audience === 'external' && companyId ? [companyId] : undefined, testTo: test ? testTo : undefined, send: true });
      const item = run.items[0];
      if (item?.status === 'sent') toast.success(t(`Sent to ${item.emailTo.join(', ')}`, `أُرسل إلى ${item.emailTo.join(', ')}`));
      else toast.error(item?.error || t('Not sent — check Brevo settings', 'لم يُرسل — راجع إعدادات Brevo'));
      qc.invalidateQueries({ queryKey: ['carrier-runs'] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function saveDefault() {
    setBusy('default');
    try {
      const data = await api.put<PublicSettings>('/settings', { [audience === 'internal' ? 'carrier.internalDesign' : 'carrier.externalDesign']: d });
      qc.setQueryData(['settings'], data);
      toast.success(t('Saved as the daily report layout', 'تم الحفظ كتصميم التقرير اليومي'));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  const sheetLabel = (id: CarrierSheetId) => {
    const c = CARRIER_SHEETS.find((x) => x.id === id)!;
    return t(c.en, c.ar);
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
      {dialog}
      <div className="space-y-5">
        {profile && (
          <div className="flex items-center gap-2 rounded-xl border border-gold-200 bg-gold-50 px-3 py-2 text-sm text-gold-800">
            <LayoutTemplate className="size-4" />
            {t('Editing saved layout', 'تعديل القالب المحفوظ')}: <b>{profile.name}</b>
          </div>
        )}
        <Card title={t('Report', 'التقرير')}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(['external', 'internal'] as Audience[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={audience === a}
                  data-testid={`audience-${a}`}
                  onClick={() => switchAudience(a)}
                  className={clsx('rounded-xl border px-3 py-2.5 text-start transition', audience === a ? 'border-gold-400 bg-gold-50 ring-2 ring-gold-200' : 'border-slate-200 hover:bg-slate-50')}
                >
                  <div className="text-sm font-semibold text-navy-900">{a === 'external' ? t('External', 'خارجي') : t('Internal', 'داخلي')}</div>
                  <div className="text-xs text-slate-500">{a === 'external' ? t('One per delivery company', 'لكل شركة شحن') : t('Cardial — all companies', 'كارديال — كل الشركات')}</div>
                </button>
              ))}
            </div>
            {audience === 'external' && (
              <Field label={t('Delivery company', 'شركة الشحن')}>
                <Select data-testid="company-select" value={companyId} onChange={(e) => setCompanyId(e.target.value ? Number(e.target.value) : '')}>
                  {!active.length && <option value="">{t('No companies — extract OTO data first', 'لا توجد شركات — استخرج بيانات OTO')}</option>}
                  {active.map((c: DeliveryCompany) => <option key={c.id} value={c.id}>{lang === 'ar' && c.nameAr ? c.nameAr : c.name} ({c.awaiting ?? 0})</option>)}
                </Select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Day analysed', 'اليوم المحلل')} hint={t('Empty = yesterday', 'فارغ = أمس')}>
                <Input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} data-testid="report-date" />
              </Field>
              <Field label={t('Language', 'اللغة')}>
                <Select value={d.language} onChange={(e) => set({ language: e.target.value as 'ar' | 'en' })} data-testid="design-language">
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </Select>
              </Field>
            </div>
            <Field label={t('Title', 'العنوان')} hint={t('{company} and {date} are replaced.', 'يُستبدل {company} و {date}.')}>
              <Input value={d.title} onChange={(e) => set({ title: e.target.value })} data-testid="design-title" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Accent colour', 'لون التمييز')}><Input type="color" className="h-10 p-1" value={d.accent} onChange={(e) => set({ accent: e.target.value })} /></Field>
              <Field label={t('Rows in PDF lists', 'عدد الصفوف في PDF')}><Input type="number" min={5} max={500} value={d.maxRows} onChange={(e) => set({ maxRows: Number(e.target.value) || 40 })} /></Field>
            </div>
            <Switch checked={d.compareColors} onChange={(v) => set({ compareColors: v })} label={t('Today vs previous report colours', 'ألوان المقارنة بالتقرير السابق')} description={t('Store and shipment rows: green better / collected, yellow unchanged / waiting, red worse / over target.', 'صفوف الفروع والشحنات: أخضر تحسّن/استُلمت، أصفر بدون تغيير/منتظرة، أحمر تراجع/متأخرة.')} />
            <Switch checked={d.boldText} onChange={(v) => set({ boldText: v })} label={t('Bold text', 'خط عريض')} />
          </div>
        </Card>

        <Card title={t('Excel sheets', 'أوراق Excel')} description={t('Tick, rename and order the sheets; open one to choose and order its columns.', 'اختر الأوراق وأعد تسميتها ورتبها؛ افتح الورقة لاختيار أعمدتها وترتيبها.')}>
          <ul className="space-y-2" data-testid="sheet-list">
            {d.sheets.map((s, i) => {
              const cat = SHEET_COLUMNS[s.id as keyof typeof SHEET_COLUMNS];
              const internalOnly = s.id === 'overview' && audience === 'external';
              return (
                <li key={s.id} className={clsx('rounded-xl border', s.enabled ? 'border-slate-200' : 'border-dashed border-slate-200 opacity-70')} data-testid={`sheet-${s.id}`}>
                  <div className="flex items-center gap-2 p-2">
                    <input type="checkbox" className="size-4 accent-gold-500" aria-label={sheetLabel(s.id)} checked={s.enabled} disabled={internalOnly} onChange={() => set({ sheets: d.sheets.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)) })} />
                    <Input className="h-8 flex-1 text-sm" value={s.name} maxLength={31} onChange={(e) => set({ sheets: d.sheets.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)) })} aria-label={t('Sheet name', 'اسم الورقة')} />
                    <IconButton label={t('Move up', 'لأعلى')} disabled={i === 0} onClick={() => set({ sheets: move(d.sheets, i, -1) })}><ArrowUp className="size-4" /></IconButton>
                    <IconButton label={t('Move down', 'لأسفل')} disabled={i === d.sheets.length - 1} onClick={() => set({ sheets: move(d.sheets, i, 1) })}><ArrowDown className="size-4" /></IconButton>
                    {cat && (
                      <IconButton label={t('Columns', 'الأعمدة')} onClick={() => setOpenSheet(openSheet === s.id ? null : s.id)} data-testid={`columns-${s.id}`}>
                        {openSheet === s.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4 rtl:-scale-x-100" />}
                      </IconButton>
                    )}
                  </div>
                  {internalOnly && <p className="px-3 pb-2 text-[11px] text-slate-400">{t('Internal report only', 'للتقرير الداخلي فقط')}</p>}
                  {cat && openSheet === s.id && (
                    <div className="border-t border-slate-100 p-2">
                      <ColumnEditor
                        catalog={cat}
                        value={s.columns}
                        onChange={(columns) => set({ sheets: d.sheets.map((x) => (x.id === s.id ? { ...x, columns } : x)) })}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={t('Report sections (PDF, preview & e-mail)', 'أقسام التقرير (PDF والمعاينة والبريد)')}>
          <ul className="space-y-1.5">
            {d.sections.map((s, i) => {
              const c = CARRIER_SECTIONS.find((x) => x.id === s.id)!;
              return (
                <li key={s.id} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
                  <input type="checkbox" className="size-4 accent-gold-500" checked={s.enabled} onChange={() => set({ sections: d.sections.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)) })} aria-label={t(c.en, c.ar)} />
                  <span className="flex-1 text-sm">{t(c.en, c.ar)}</span>
                  <IconButton label={t('Move up', 'لأعلى')} disabled={i === 0} onClick={() => set({ sections: move(d.sections, i, -1) })}><ArrowUp className="size-4" /></IconButton>
                  <IconButton label={t('Move down', 'لأسفل')} disabled={i === d.sections.length - 1} onClick={() => set({ sections: move(d.sections, i, 1) })}><ArrowDown className="size-4" /></IconButton>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={t('Analyst notes', 'ملاحظات وتحليل')} description={t('Your own analysis, added at the top of the report and the e-mail.', 'تحليلك الخاص، يُضاف أعلى التقرير والبريد.')}>
          <Textarea data-testid="report-notes" className="min-h-28" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('e.g. Store 110 left 3 shipments twice this week — please follow up.', 'مثال: فرع 110 لم يسلّم 3 شحنات مرتين هذا الأسبوع — يرجى المتابعة.')} />
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <input type="checkbox" className="accent-gold-500" checked={d.notes === notes && !!notes} onChange={(e) => set({ notes: e.target.checked ? notes : '' })} />
            {t('Keep this note in the saved layout', 'احفظ الملاحظة مع التصميم')}
          </label>
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <div className="card sticky top-4 z-10 flex flex-wrap items-center gap-2 p-3">
          <Button variant="gold" loading={busy === 'xlsx'} onClick={() => download('xlsx')} icon={<FileSpreadsheet className="size-4" />} data-testid="download-xlsx" disabled={audience === 'external' && !companyId}>{t('Download Excel', 'تنزيل Excel')}</Button>
          <Button loading={busy === 'pdf'} onClick={() => download('pdf')} icon={<FileText className="size-4" />} data-testid="download-pdf" disabled={audience === 'external' && !companyId}>{t('PDF', 'PDF')}</Button>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <Input className="h-10 w-52 ltr" type="email" placeholder={t('test@cardial.sa', 'test@cardial.sa')} value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label={t('Test e-mail', 'بريد تجريبي')} data-testid="test-email" />
          <Button loading={busy === 'test'} disabled={!testTo} onClick={() => send(true)} icon={<Mail className="size-4" />} data-testid="send-test">{t('Send test', 'إرسال تجريبي')}</Button>
          {admin && <Button variant="primary" loading={busy === 'send'} onClick={() => send(false)} icon={<Send className="size-4" />} data-testid="send-now">{t('Send now', 'إرسال الآن')}</Button>}
          <div className="ms-auto flex flex-wrap gap-2">
            {admin && <Button size="sm" variant="subtle" onClick={() => setSaveOpen(true)} icon={<BookmarkPlus className="size-4" />} data-testid="save-layout">{profile ? t('Update layout', 'تحديث القالب') : t('Save as layout', 'حفظ كقالب')}</Button>}
            {admin && <Button size="sm" variant="subtle" disabled={isDefault} loading={busy === 'default'} onClick={saveDefault} icon={<Save className="size-4" />} data-testid="save-default">{t('Use for daily report', 'اعتماد للتقرير اليومي')}</Button>}
            <Button size="sm" variant="ghost" onClick={() => setDesign(savedDesign(settings, audience))} icon={<RotateCcw className="size-4" />}>{t('Reset', 'استعادة')}</Button>
          </div>
        </div>
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
            <span>{t('Live preview', 'معاينة مباشرة')}{preview.data ? ` · ${preview.data.reportDate}` : ''}</span>
            {preview.isFetching && <span>{t('Updating…', 'جارٍ التحديث…')}</span>}
          </div>
          {preview.error ? (
            <EmptyState title={t('Cannot build the preview', 'تعذر إنشاء المعاينة')} description={errMsg(preview.error)} />
          ) : preview.data ? (
            <div className="overflow-auto bg-slate-100 p-4">
              <iframe title="preview" data-testid="report-preview" srcDoc={preview.data.html} className="mx-auto block h-[1200px] w-[794px] max-w-none rounded-lg bg-white shadow" />
            </div>
          ) : (
            <Loading />
          )}
        </div>
      </div>
      {saveOpen && (
        <SaveLayoutModal
          profile={profile}
          audience={audience}
          design={{ ...d }}
          companyId={audience === 'external' && companyId ? companyId : undefined}
          onClose={() => setSaveOpen(false)}
          onSaved={(p) => {
            onProfileSaved(p);
            qc.invalidateQueries({ queryKey: ['carrier-profiles'] });
          }}
        />
      )}
    </div>
  );
}

function ColumnEditor({ catalog, value, onChange }: { catalog: { id: string; en: string; ar: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useI18n();
  const unused = catalog.filter((c) => !value.includes(c.id));
  const label = (id: string) => {
    const c = catalog.find((x) => x.id === id);
    return c ? t(c.en, c.ar) : id;
  };
  return (
    <div className="space-y-2" data-testid="column-editor">
      <ul className="space-y-1">
        {value.map((id, i) => (
          <li key={id} className="flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 text-xs">
            <span className="w-5 text-center text-slate-400 tabular-nums">{i + 1}</span>
            <span className="flex-1 font-medium text-slate-700">{label(id)}</span>
            <IconButton label={t('Move up', 'لأعلى')} disabled={i === 0} onClick={() => onChange(move(value, i, -1))} className="size-6"><ArrowUp className="size-3.5" /></IconButton>
            <IconButton label={t('Move down', 'لأسفل')} disabled={i === value.length - 1} onClick={() => onChange(move(value, i, 1))} className="size-6"><ArrowDown className="size-3.5" /></IconButton>
            <IconButton label={t('Remove column', 'إزالة العمود')} disabled={value.length <= 1} onClick={() => onChange(value.filter((c) => c !== id))} className="size-6 hover:text-red-600"><Trash2 className="size-3.5" /></IconButton>
          </li>
        ))}
      </ul>
      {unused.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {unused.map((c) => (
            <button key={c.id} type="button" onClick={() => onChange([...value, c.id])} className="rounded-full border border-dashed border-slate-300 px-2.5 py-0.5 text-xs text-slate-600 hover:border-gold-400 hover:bg-gold-50" data-testid={`add-col-${c.id}`}>
              + {t(c.en, c.ar)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SaveLayoutModal({ profile, audience, design, companyId, onClose, onSaved }: { profile: CarrierProfile | null; audience: Audience; design: CarrierDesign; companyId?: number; onClose: () => void; onSaved: (p: CarrierProfile) => void }) {
  const { t } = useI18n();
  const { data: companies = [] } = useCompanies();
  const [form, setForm] = useState({
    name: profile?.name ?? '',
    emails: (profile?.emails ?? []).join(', '),
    daily: profile?.daily ?? true,
    perCompany: profile?.perCompany ?? audience === 'external',
    subject: profile?.subject ?? '',
    companyIds: profile?.companyIds ?? (companyId ? [companyId] : []),
  });
  const [busy, setBusy] = useState(false);
  async function save(asNew: boolean) {
    setBusy(true);
    try {
      const payload = { ...form, audience, design };
      const p = profile && !asNew ? await api.put<CarrierProfile>(`/carriers/profiles/${profile.id}`, payload) : await api.post<CarrierProfile>('/carriers/profiles', payload);
      toast.success(t(`Layout "${p.name}" saved`, `تم حفظ القالب "${p.name}"`));
      onSaved(p);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const ids = form.companyIds;
  return (
    <Modal
      open
      onClose={onClose}
      title={profile ? t('Update saved layout', 'تحديث القالب المحفوظ') : t('Save layout', 'حفظ القالب')}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button>
          {profile && <Button loading={busy} onClick={() => save(true)}>{t('Save as new', 'حفظ كقالب جديد')}</Button>}
          <Button variant="primary" loading={busy} onClick={() => save(false)} data-testid="confirm-save-layout">{t('Save', 'حفظ')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('Layout name', 'اسم القالب')}><Input name="layout-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('e.g. Operations daily pickup sheet', 'مثال: ملف الاستلام اليومي للعمليات')} /></Field>
        <Field label={t('Send to (e-mails)', 'إرسال إلى (البريد)')} hint={t('Separate with commas.', 'افصل بفاصلة.')}>
          <Textarea name="layout-emails" className="ltr min-h-14" value={form.emails} onChange={(e) => setForm({ ...form, emails: e.target.value })} placeholder="ops@cardial.sa, manager@cardial.sa" />
        </Field>
        <Field label={t('E-mail subject (optional)', 'عنوان البريد (اختياري)')} hint={t('{company} and {date} are replaced.', 'يُستبدل {company} و {date}.')}>
          <Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder={`${form.name || 'Layout'} — {date}`} />
        </Field>
        <div>
          <p className="label">{t('Companies', 'الشركات')}</p>
          <p className="hint mb-2">{t('None ticked = every active company.', 'بدون تحديد = كل الشركات النشطة.')}</p>
          <div className="flex flex-wrap gap-2">
            {companies.filter((c) => c.active).map((c) => (
              <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${ids.includes(c.id) ? 'border-gold-400 bg-gold-50' : 'border-slate-200'}`}>
                <input type="checkbox" className="size-3.5 accent-gold-500" checked={ids.includes(c.id)} onChange={() => setForm({ ...form, companyIds: ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id] })} />
                {c.name}
              </label>
            ))}
          </div>
        </div>
        <Switch checked={form.perCompany} onChange={(v) => setForm({ ...form, perCompany: v })} label={t('One file per company', 'ملف لكل شركة')} description={t('Otherwise one workbook with every company and a Company column.', 'وإلا ملف واحد لكل الشركات مع عمود الشركة.')} />
        <Switch checked={form.daily} onChange={(v) => setForm({ ...form, daily: v })} label={t('Send every day with the daily report', 'إرسال يومي مع التقرير اليومي')} description={t('Sent at the daily report time (Daily schedule & rules).', 'يُرسل في وقت التقرير اليومي (الجدولة والقواعد).')} />
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          {audience === 'internal' ? t('Internal layout: includes supervisors and internal findings.', 'قالب داخلي: يشمل المشرفين والملاحظات الداخلية.') : t('External layout: without supervisors and internal findings.', 'قالب خارجي: بدون المشرفين والملاحظات الداخلية.')}
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ saved layouts */

function Layouts({ onOpen }: { onOpen: (p: CarrierProfile) => void }) {
  const { t, fmtDateTime } = useI18n();
  const admin = useIsAdmin();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['carrier-profiles'], queryFn: () => api.get<CarrierProfile[]>('/carriers/profiles') });
  const { data: companies = [] } = useCompanies();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [testFor, setTestFor] = useState<CarrierProfile | null>(null);
  const [testTo, setTestTo] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['carrier-profiles'] });

  async function sendNow(p: CarrierProfile, to?: string) {
    if (!to && !(await confirm(<>{t('Send this layout now to:', 'إرسال هذا القالب الآن إلى:')}<div className="mt-2 font-medium ltr">{p.emails.join(', ')}</div></>, false))) return;
    setBusy(`send-${p.id}`);
    try {
      const run = await api.post<CarrierRun>(`/carriers/profiles/${p.id}/send`, { testTo: to });
      const sent = run.items.filter((i) => i.status === 'sent').length;
      if (sent) toast.success(t(`${sent} e-mail(s) sent`, `تم إرسال ${sent} بريد`));
      else toast.error(run.items[0]?.error || t('Not sent — check Brevo settings', 'لم يُرسل — راجع إعدادات Brevo'));
      refresh();
      qc.invalidateQueries({ queryKey: ['carrier-runs'] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
      setTestFor(null);
    }
  }
  async function toggleDaily(p: CarrierProfile) {
    try {
      await api.put(`/carriers/profiles/${p.id}`, { daily: !p.daily });
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function remove(p: CarrierProfile) {
    if (!(await confirm(t(`Delete the layout "${p.name}"?`, `حذف القالب "${p.name}"؟`)))) return;
    await api.del(`/carriers/profiles/${p.id}`);
    refresh();
  }

  if (isLoading) return <Loading />;
  if (!data?.length)
    return (
      <div className="card">
        <EmptyState icon={<LayoutTemplate />} title={t('No saved layouts yet', 'لا توجد قوالب محفوظة')} description={t('Design a report in the Excel builder, then "Save as layout" with the e-mails that should get it every day.', 'صمم تقريراً في مصمم Excel ثم "حفظ كقالب" مع البريد الذي يستلمه يومياً.')} />
      </div>
    );
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {dialog}
      {data.map((p) => (
        <div key={p.id} className="card flex flex-col p-5" data-testid="layout-card">
          <div className="flex items-start gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-navy-900 text-gold-400"><LayoutTemplate className="size-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-slate-900">{p.name}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Badge tone={p.audience === 'internal' ? 'navy' : 'gold'}>{p.audience === 'internal' ? t('Internal', 'داخلي') : t('External', 'خارجي')}</Badge>
                {p.daily ? <Badge tone="green">{t('Daily', 'يومي')}</Badge> : <Badge>{t('Manual', 'يدوي')}</Badge>}
                {p.perCompany && <Badge>{t('File per company', 'ملف لكل شركة')}</Badge>}
              </div>
            </div>
            {admin && <IconButton label={t('Delete', 'حذف')} onClick={() => remove(p)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>}
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500">
            <div className="truncate ltr"><Mail className="me-1 inline size-3.5" />{p.emails.join(', ') || '—'}</div>
            <div>{t('Companies', 'الشركات')}: {p.companyIds.length ? p.companyIds.map((id) => companies.find((c) => c.id === id)?.name ?? `#${id}`).join('، ') : t('All', 'الكل')}</div>
            <div>{t('Sheets', 'الأوراق')}: {p.design.sheets.filter((s) => s.enabled).map((s) => s.name).join('، ')}</div>
            <div>{t('Last sent', 'آخر إرسال')}: {p.lastSentAt ? fmtDateTime(p.lastSentAt) : '—'}</div>
          </div>
          <div className="mt-auto flex flex-wrap gap-2 pt-4">
            <Button size="sm" onClick={() => onOpen(p)} icon={<Pencil className="size-3.5" />}>{t('Open in builder', 'فتح في المصمم')}</Button>
            {admin && <Button size="sm" variant="primary" loading={busy === `send-${p.id}`} onClick={() => sendNow(p)} icon={<Send className="size-3.5" />} disabled={!p.emails.length}>{t('Send now', 'إرسال الآن')}</Button>}
            {admin && <Button size="sm" onClick={() => { setTestFor(p); setTestTo(''); }} icon={<Mail className="size-3.5" />}>{t('Test', 'تجربة')}</Button>}
            {admin && <Switch checked={p.daily} onChange={() => toggleDaily(p)} label={t('Daily', 'يومي')} />}
          </div>
        </div>
      ))}
      {testFor && (
        <Modal open size="sm" onClose={() => setTestFor(null)} title={t('Send a test', 'إرسال تجريبي')} footer={<><Button onClick={() => setTestFor(null)}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" disabled={!testTo} loading={busy === `send-${testFor.id}`} onClick={() => sendNow(testFor, testTo)}>{t('Send', 'إرسال')}</Button></>}>
          <Field label={t('Send to', 'إرسال إلى')}><Input type="email" className="ltr" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@cardial.sa" /></Field>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ history */

function RunHistory() {
  const { t, fmtDateTime } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ['carrier-runs'], queryFn: () => api.get<CarrierRun[]>('/carriers/runs'), refetchInterval: 15_000 });
  if (isLoading) return <Loading />;
  if (!data?.length) return <div className="card"><EmptyState icon={<History />} title={t('Nothing sent yet', 'لم يُرسل شيء بعد')} description={t('Runs of the daily report and manual sends appear here with their files.', 'تظهر هنا التقارير اليومية والإرسال اليدوي مع ملفاتها.')} /></div>;
  const tone = { running: 'blue', done: 'green', partial: 'amber', failed: 'red', sent: 'green', built: 'slate', skipped: 'slate' } as const;
  const word: Record<string, [string, string]> = { running: ['Running', 'جارٍ'], done: ['Done', 'تم'], partial: ['Partly failed', 'فشل جزئي'], failed: ['Failed', 'فشل'], sent: ['E-mailed', 'أُرسل'], built: ['Built', 'أُنشئ'], skipped: ['Skipped', 'تخطي'] };
  return (
    <div className="space-y-4">
      {data.map((r) => (
        <div key={r.id} className="card" data-testid="carrier-run">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
            <div className="font-semibold text-navy-900">{r.reportDate}</div>
            <Badge tone={tone[r.status]}>{t(...word[r.status])}</Badge>
            <span className="text-xs text-slate-500">{r.trigger === 'schedule' ? t('Scheduled', 'مجدول') : t('Manual', 'يدوي')} · {fmtDateTime(r.createdAt)}</span>
            {r.extract && <span className="text-xs text-slate-400">{r.extract.orders} {t('orders extracted', 'طلب مستخرج')}</span>}
            {r.error && <span className="text-xs text-red-600">{r.error}</span>}
          </div>
          <table className="w-full text-sm">
            <tbody>
              {r.items.map((i) => (
                <tr key={i.id} className="border-b border-slate-50 last:border-0">
                  <td className="td w-56 font-medium">{i.companyName}</td>
                  <td className="td w-28"><Badge tone={tone[i.status]}>{t(...word[i.status])}</Badge></td>
                  <td className="td text-xs text-slate-500">
                    {i.emailTo.length ? <span className="ltr">{i.emailTo.join(', ')}</span> : null}
                    {i.error ? <span className="ms-2 text-amber-700">{i.error}</span> : null}
                    {i.kpis && 'awaitingNow' in i.kpis ? <span className="ms-2">· {t('awaiting', 'منتظرة')} {i.kpis.awaitingNow}</span> : null}
                  </td>
                  <td className="td text-end">
                    {i.files.map((f) => (
                      <a key={f} href={`/api/carriers/runs/${r.id}/files/${encodeURIComponent(f)}`} className="ms-2 inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline" download>
                        <Download className="size-3.5" />
                        {f.endsWith('.pdf') ? 'PDF' : 'Excel'}
                      </a>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ settings */

const KEYS = [
  'carrier.enabled', 'carrier.time', 'carrier.fullFetchEnabled', 'carrier.fullFetchTime', 'carrier.fullFetchDays', 'carrier.days', 'carrier.slaHours', 'carrier.cutoff', 'carrier.lookbackDays', 'carrier.trendDays', 'carrier.sendExternal',
  'carrier.sendInternal', 'carrier.internalEmails', 'carrier.attachExcel', 'carrier.attachPdf', 'carrier.emailSubject', 'carrier.internalSubject',
  'carrier.awaitingStatuses', 'carrier.openStatuses', 'carrier.collectedStatuses', 'carrier.canceledStatuses', 'carrier.retentionDays',
] as const;

function Row({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

function CarrierSettings() {
  const { t, lang } = useI18n();
  const admin = useIsAdmin();
  const qc = useQueryClient();
  const form = useSettingsForm(KEYS);
  const { confirm, dialog } = useConfirm();
  const [running, setRunning] = useState(false);
  if (form.loading) return <Loading />;
  const days = form.value('carrier.days') ?? [];
  async function runAll(send: boolean) {
    if (send && !(await confirm(t('Extract OTO data now and e-mail every delivery company, the internal report and the daily layouts?', 'استخراج بيانات OTO الآن وإرسال التقارير لكل شركات الشحن والتقرير الداخلي والقوالب اليومية؟'), false))) return;
    setRunning(true);
    try {
      const run = await api.post<CarrierRun>('/carriers/send', { extract: true, send, audiences: ['external', 'internal'] });
      toast.success(t(`Done: ${run.items.filter((i) => i.status === 'sent').length} e-mailed, ${run.items.filter((i) => i.status === 'built').length} built`, `تم: ${run.items.filter((i) => i.status === 'sent').length} أُرسل، ${run.items.filter((i) => i.status === 'built').length} أُنشئ`));
      qc.invalidateQueries({ queryKey: ['carrier-runs'] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRunning(false);
    }
  }
  return (
    <div className="space-y-6">
      {dialog}
      <Card title={t('Daily report', 'التقرير اليومي')} description={t('Every day at this time the app extracts all orders and their status history from OTO, analyses the previous day per delivery company and e-mails the reports.', 'يومياً في هذا الوقت يستخرج التطبيق كل الطلبات وسجل حالاتها من OTO، ويحلل اليوم السابق لكل شركة شحن ويرسل التقارير بالبريد.')}>
        <div className="space-y-5">
          <Switch checked={form.value('carrier.enabled')} onChange={(v) => form.set('carrier.enabled', v)} label={t('Send the daily report automatically', 'إرسال التقرير اليومي تلقائياً')} />
          <Row>
            <Field label={t('Time (Riyadh)', 'الوقت (الرياض)')}><Input type="time" value={form.value('carrier.time')} onChange={(e) => form.set('carrier.time', e.target.value)} data-testid="carrier-time" /></Field>
            <Field label={t('Pickup target (hours)', 'مستهدف الاستلام (ساعات)')} hint={t('Default; each company can override it.', 'افتراضي؛ ويمكن تغييره لكل شركة.')}><Input type="number" min={1} value={form.value('carrier.slaHours')} onChange={(e) => form.set('carrier.slaHours', Number(e.target.value))} /></Field>
            <Field label={t('Same-day pickup cut-off', 'وقت القطع للاستلام في نفس اليوم')} hint={t('Shipments created later are expected the next day.', 'الشحنات المنشأة بعده تُستلم في اليوم التالي.')}><Input type="time" value={form.value('carrier.cutoff')} onChange={(e) => form.set('carrier.cutoff', e.target.value)} /></Field>
          </Row>
          <div>
            <p className="label">{t('Days', 'الأيام')}</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map(([en, ar], i) => (
                <button key={i} type="button" onClick={() => form.set('carrier.days', days.includes(i) ? days.filter((d: number) => d !== i) : [...days, i].sort())} className={clsx('rounded-lg border px-3 py-1.5 text-sm', days.includes(i) ? 'border-gold-400 bg-gold-50 font-medium text-navy-900' : 'border-slate-200 text-slate-500')}>
                  {lang === 'ar' ? ar : en}
                </button>
              ))}
            </div>
          </div>
          <Row>
            <Field label={t('Days of changed orders extracted (+ all open orders)', 'أيام الطلبات المتغيرة المستخرجة (+ كل الطلبات المفتوحة)')}><Input type="number" min={1} max={60} value={form.value('carrier.lookbackDays')} onChange={(e) => form.set('carrier.lookbackDays', Number(e.target.value))} /></Field>
            <Field label={t('Days in the trend', 'أيام الاتجاه')}><Input type="number" min={2} max={31} value={form.value('carrier.trendDays')} onChange={(e) => form.set('carrier.trendDays', Number(e.target.value))} /></Field>
            <Field label={t('Keep data (days)', 'الاحتفاظ بالبيانات (أيام)')}><Input type="number" min={14} value={form.value('carrier.retentionDays')} onChange={(e) => form.set('carrier.retentionDays', Number(e.target.value))} /></Field>
          </Row>
        </div>
      </Card>
      <Card title={t('Automatic full fetch', 'الجلب الكامل التلقائي')} description={t('Every day at this time the app fetches every order of the period again with its complete status history, so the data is complete before the daily report.', 'يومياً في هذا الوقت يجلب التطبيق كل طلبات الفترة من جديد مع سجل حالاتها كاملاً، لتكون البيانات مكتملة قبل التقرير اليومي.')}>
        <div className="space-y-5">
          <Switch checked={form.value('carrier.fullFetchEnabled')} onChange={(v) => form.set('carrier.fullFetchEnabled', v)} label={t('Fetch everything automatically every day', 'جلب كل شيء تلقائياً كل يوم')} />
          <Row>
            <Field label={t('Time (Riyadh)', 'الوقت (الرياض)')}><Input type="time" value={form.value('carrier.fullFetchTime')} onChange={(e) => form.set('carrier.fullFetchTime', e.target.value)} data-testid="full-fetch-time" /></Field>
            <Field label={t('Days fetched', 'الأيام المجلوبة')} hint={t('Plus every open order, whatever its date.', 'بالإضافة إلى كل الطلبات المفتوحة مهما كان تاريخها.')}><Input type="number" min={1} max={60} value={form.value('carrier.fullFetchDays')} onChange={(e) => form.set('carrier.fullFetchDays', Number(e.target.value))} /></Field>
          </Row>
        </div>
      </Card>
      <Card title={t('E-mails', 'البريد')}>
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Switch checked={form.value('carrier.sendExternal')} onChange={(v) => form.set('carrier.sendExternal', v)} label={t('E-mail each company its own report', 'إرسال تقرير كل شركة لها')} />
            <Switch checked={form.value('carrier.sendInternal')} onChange={(v) => form.set('carrier.sendInternal', v)} label={t('E-mail the internal report', 'إرسال التقرير الداخلي')} />
            <Switch checked={form.value('carrier.attachExcel')} onChange={(v) => form.set('carrier.attachExcel', v)} label={t('Attach Excel', 'إرفاق Excel')} />
            <Switch checked={form.value('carrier.attachPdf')} onChange={(v) => form.set('carrier.attachPdf', v)} label={t('Attach PDF too', 'إرفاق PDF أيضاً')} />
          </div>
          <Field label={t('Internal report recipients', 'مستلمو التقرير الداخلي')} hint={t('Cardial team. Separate with commas.', 'فريق كارديال. افصل بفاصلة.')}>
            <Input className="ltr" value={form.value('carrier.internalEmails')} onChange={(e) => form.set('carrier.internalEmails', e.target.value)} placeholder="scm@cardial.sa, ops@cardial.sa" data-testid="internal-emails" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('Company e-mail subject', 'عنوان بريد الشركة')}><Input value={form.value('carrier.emailSubject')} onChange={(e) => form.set('carrier.emailSubject', e.target.value)} /></Field>
            <Field label={t('Internal e-mail subject', 'عنوان البريد الداخلي')}><Input value={form.value('carrier.internalSubject')} onChange={(e) => form.set('carrier.internalSubject', e.target.value)} /></Field>
          </div>
        </div>
      </Card>
      <Card title={t('Status rules', 'قواعد الحالات')} description={t('Confirmed against the live OTO history. Change only if OTO adds statuses.', 'مطابقة لسجل OTO الفعلي. غيّرها فقط إذا أضافت OTO حالات.')}>
        <div className="space-y-6">
          <StatusPicker value={form.value('carrier.awaitingStatuses')} onChange={(v) => form.set('carrier.awaitingStatuses', v)} label={t('Awaiting pickup', 'بانتظار الاستلام')} description={t('The shipment exists and waits for the driver.', 'الشحنة منشأة وتنتظر المندوب.')} />
          <StatusPicker value={form.value('carrier.openStatuses')} onChange={(v) => form.set('carrier.openStatuses', v)} label={t('Open orders (always extracted)', 'الطلبات المفتوحة (تُستخرج دائماً)')} description={t('Every order in one of these statuses is fetched on each extraction, whatever its date.', 'كل طلب في إحدى هذه الحالات يُستخرج في كل مرة مهما كان تاريخه.')} />
          <StatusPicker value={form.value('carrier.collectedStatuses')} onChange={(v) => form.set('carrier.collectedStatuses', v)} label={t('Collected', 'تم الاستلام')} description={t('The first of these after the shipment was created is the collection time.', 'أول حالة من هذه بعد إنشاء الشحنة هي وقت الاستلام.')} />
          <StatusPicker value={form.value('carrier.canceledStatuses')} onChange={(v) => form.set('carrier.canceledStatuses', v)} label={t('Cancelled', 'ملغاة')} description={t('Not counted as waiting.', 'لا تُحسب منتظرة.')} />
        </div>
      </Card>
      <div className="flex flex-wrap justify-between gap-2">
        {admin && (
          <div className="flex flex-wrap gap-2">
            <Button loading={running} onClick={() => runAll(false)} icon={<Play className="size-4" />} data-testid="build-all">{t('Extract & build all now', 'استخراج وإنشاء الكل الآن')}</Button>
            <Button variant="gold" loading={running} onClick={() => runAll(true)} icon={<Send className="size-4" />} data-testid="run-daily-now">{t('Run the daily report now', 'تشغيل التقرير اليومي الآن')}</Button>
          </div>
        )}
        <div className="flex gap-2">
          <Button onClick={form.reset} disabled={!form.dirty} icon={<RotateCcw className="size-4" />}>{t('Discard', 'تراجع')}</Button>
          <Button variant="primary" onClick={() => form.save(t('Settings saved', 'تم حفظ الإعدادات'))} disabled={!form.dirty} loading={form.saving} icon={<Save className="size-4" />} data-testid="save-carrier-settings">{t('Save', 'حفظ')}</Button>
        </div>
      </div>
    </div>
  );
}
