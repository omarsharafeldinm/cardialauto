import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CloudDownload, DatabaseZap, Eye, EyeOff, GitMerge, RefreshCw, Zap, Mail, Pencil, Plus, Timer, Trash2, Truck } from 'lucide-react';
import type { DeliveryCompany, ExtractCompanyCount } from '@shared/carrier';
import type { TestResult } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useIsAdmin, useTest } from '../lib/hooks';
import { MonthlyCompanies } from './analytics/Monthly';
import { Badge, Button, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, ResultBox, Select, Switch, Textarea, useConfirm } from '../components/ui';

export interface CarrierStatus {
  shipments: number;
  events: number;
  awaiting: number;
  companies: number;
  lastExtractAt: number | null;
  lastExtract: { orders: number; events: number; durationMs: number; days: number; skipped?: number; openOrders?: number; historyRequests?: number; perCompany?: ExtractCompanyCount[] } | null;
  extractError: string | null;
  extracting: boolean;
  running: boolean;
  progress: string;
  nextRunAt: string | null;
  nextFullAt?: string | null;
  lastFullAt?: number | null;
  brevoReady: boolean;
}

export const useCarrierStatus = () =>
  useQuery({ queryKey: ['carrier-status'], queryFn: () => api.get<CarrierStatus>('/carriers/status'), refetchInterval: (q) => (q.state.data?.extracting || q.state.data?.running ? 3000 : 30_000) });
export const useCompanies = () => useQuery({ queryKey: ['carrier-companies'], queryFn: () => api.get<DeliveryCompany[]>('/carriers/companies') });

export function ExtractBar() {
  const { t, fmtDateTime } = useI18n();
  const qc = useQueryClient();
  const { data: st } = useCarrierStatus();
  const extract = useTest((mode: 'quick' | 'recent' | 'full') => api.post<TestResult>('/carriers/extract', { mode }));
  const [mode, setMode] = useState<'quick' | 'recent' | 'full' | null>(null);
  async function run(m: 'quick' | 'recent' | 'full') {
    setMode(m);
    const r = await extract.run(m);
    if (r.ok) toast.success(r.message);
    qc.invalidateQueries({ queryKey: ['carrier-status'] });
    qc.invalidateQueries({ queryKey: ['carrier-companies'] });
    qc.invalidateQueries({ queryKey: ['carrier-preview'] });
  }
  const busy = extract.running || !!st?.extracting;
  return (
    <div className="card mb-6 p-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-navy-50 text-navy-700"><CloudDownload className="size-5" /></div>
          <div className="text-sm">
            <div className="font-semibold text-slate-800">{t('OTO data for delivery reports', 'بيانات OTO لتقارير الشحن')}</div>
            <div className="text-xs text-slate-500" data-testid="extract-status">
              {st?.lastExtractAt ? `${t('Last extraction', 'آخر استخراج')}: ${fmtDateTime(new Date(st.lastExtractAt).toISOString())}` : t('Not extracted yet', 'لم يتم الاستخراج بعد')}
              {st ? ` · ${st.shipments} ${t('orders', 'طلب')} · ${st.awaiting} ${t('awaiting pickup', 'بانتظار الاستلام')}` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Timer className="size-4" />
          {st?.nextRunAt ? `${t('Next daily report', 'التقرير اليومي القادم')}: ${fmtDateTime(st.nextRunAt)}` : t('Daily report is off', 'التقرير اليومي متوقف')}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <RefreshCw className="size-4" />
          {st?.nextFullAt ? `${t('Next full fetch', 'الجلب الكامل القادم')}: ${fmtDateTime(st.nextFullAt)}` : t('Automatic full fetch is off', 'الجلب الكامل التلقائي متوقف')}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Button size="sm" loading={busy && mode === 'quick'} disabled={busy} onClick={() => run('quick')} icon={<Zap className="size-4" />} data-testid="extract-quick" title={t('Orders changed in the last 2 days + all open orders. Fastest.', 'الطلبات المتغيرة آخر يومين + كل الطلبات المفتوحة. الأسرع.')}>
            {t('Changes only', 'التغييرات فقط')}
          </Button>
          <Button size="sm" variant="primary" loading={busy && mode === 'recent'} disabled={busy} onClick={() => run('recent')} icon={<CloudDownload className="size-4" />} data-testid="extract-now" title={t('Last 10 days + all open orders; unchanged orders keep their history.', 'آخر 10 أيام + كل الطلبات المفتوحة؛ الطلبات غير المتغيرة تحتفظ بسجلها.')}>
            {t('Last 10 days + open orders', 'آخر 10 أيام + المفتوحة')}
          </Button>
          <Button size="sm" variant="gold" loading={busy && mode === 'full'} disabled={busy} onClick={() => run('full')} icon={<DatabaseZap className="size-4" />} data-testid="extract-full" title={t('Every order of the full-fetch period with its complete history again. Slowest.', 'كل طلبات فترة الجلب الكامل مع سجلها كاملاً من جديد. الأبطأ.')}>
            {t('Fetch everything', 'جلب كل شيء')}
          </Button>
        </div>
      </div>
      {(extract.running || st?.extracting) && st?.progress && <p className="mt-2 text-xs text-slate-500" data-testid="extract-progress">{st.progress}…</p>}
      {!!st?.lastExtract?.perCompany?.length && (
        <div className="mt-3 border-t border-slate-100 pt-3" data-testid="extract-counts">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">{t('Last extraction by delivery company', 'آخر استخراج حسب شركة الشحن')}</span>
            <span>{st.lastExtract.orders} {t('orders', 'طلب')}</span>
            {st.lastExtract.openOrders !== undefined && <span>{st.lastExtract.openOrders} {t('open', 'مفتوح')}</span>}
            {st.lastExtract.skipped !== undefined && <span>{st.lastExtract.skipped} {t('unchanged (history kept)', 'بدون تغيير (السجل محفوظ)')}</span>}
            <span>{Math.round(st.lastExtract.durationMs / 1000)} {t('s', 'ث')}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {st.lastExtract.perCompany.map((c) => (
              <div key={c.company} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs" data-testid="extract-company-count">
                <span className="font-semibold text-navy-900">{c.company}</span>
                <span className="ms-2 tabular-nums text-slate-700">{c.orders.toLocaleString()}</span>
                <span className="ms-2 text-slate-400">· {c.open} {t('open', 'مفتوح')} · {c.awaiting} {t('awaiting', 'منتظر')} · {c.refreshed} {t('refreshed', 'محدّث')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {extract.result && !extract.result.ok && <ResultBox result={extract.result} className="mt-3" />}
      {!extract.result && st?.extractError && <p className="mt-2 text-xs text-red-600">{st.extractError}</p>}
    </div>
  );
}

export function CarriersPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const admin = useIsAdmin();
  const { data, isLoading } = useCompanies();
  const [editing, setEditing] = useState<Partial<DeliveryCompany> | null>(null);
  const [merging, setMerging] = useState<DeliveryCompany | null>(null);
  const { confirm, dialog } = useConfirm();
  const refresh = () => qc.invalidateQueries({ queryKey: ['carrier-companies'] });

  async function toggleHidden(c: DeliveryCompany) {
    try {
      await api.put(`/carriers/companies/${c.id}`, { active: !c.active });
      toast.success(c.active ? t(`${c.name} is hidden from every report`, `تم إخفاء ${c.name} من كل التقارير`) : t(`${c.name} is back in the reports`, `عادت ${c.name} إلى التقارير`));
      refresh();
      qc.invalidateQueries({ queryKey: ['analytics'] });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function remove(c: DeliveryCompany) {
    if (!(await confirm(t(`Delete "${c.name}"? Its shipments stay and it is created again when OTO sends it.`, `حذف "${c.name}"؟ تبقى شحناتها وتُنشأ من جديد عند ظهورها في OTO.`)))) return;
    try {
      await api.del(`/carriers/companies/${c.id}`);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <div>
      {dialog}
      <PageHeader
        icon={<Truck className="size-5" />}
        title={t('Delivery companies', 'شركات الشحن')}
        description={t('Created automatically from OTO. Set the report e-mails, pickup target and Arabic name of each company.', 'تُنشأ تلقائياً من OTO. اضبط بريد التقرير والمستهدف والاسم العربي لكل شركة.')}
        actions={admin && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ active: true, sendEmail: true, emails: [], cc: [], aliases: [], color: '#1D213B' })}>{t('Add company', 'إضافة شركة')}</Button>}
      />
      <ExtractBar />
      {isLoading ? (
        <Loading />
      ) : data?.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <div key={c.id} className={`card flex flex-col p-5 ${c.active ? '' : 'opacity-60'}`} data-testid="company-card">
              <div className="flex items-start gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl text-white" style={{ background: c.color }}><Truck className="size-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-900">{c.name}</div>
                  <div className="truncate text-xs text-slate-500">{c.nameAr || '—'}</div>
                </div>
                {!c.active && <Badge tone="amber">{t('Hidden from reports', 'مخفية من التقارير')}</Badge>}
                {admin && (
                  <>
                    <IconButton label={c.active ? t('Hide from all reports', 'إخفاء من كل التقارير') : t('Show in reports', 'إظهار في التقارير')} onClick={() => toggleHidden(c)} data-testid="toggle-hidden">{c.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</IconButton>
                    <IconButton label={t('Edit', 'تعديل')} onClick={() => setEditing(c)}><Pencil className="size-4" /></IconButton>
                    <IconButton label={t('Merge into…', 'دمج مع…')} onClick={() => setMerging(c)}><GitMerge className="size-4" /></IconButton>
                    <IconButton label={t('Delete', 'حذف')} onClick={() => remove(c)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
                  </>
                )}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2"><div className="text-lg font-bold tabular-nums text-navy-900">{c.awaiting ?? 0}</div><div className="text-[11px] text-slate-500">{t('Awaiting', 'منتظرة')}</div></div>
                <div className="rounded-xl bg-slate-50 p-2"><div className="text-lg font-bold tabular-nums text-navy-900">{c.shipments ?? 0}</div><div className="text-[11px] text-slate-500">{t('Orders', 'طلبات')}</div></div>
                <div className="rounded-xl bg-slate-50 p-2"><div className="text-lg font-bold tabular-nums text-navy-900">{c.slaHours ?? '—'}</div><div className="text-[11px] text-slate-500">{t('Target (h)', 'المستهدف (س)')}</div></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {c.aliases.map((a) => <Badge key={a} tone="slate"><span className="ltr">{a}</span></Badge>)}
              </div>
              <div className="mt-auto flex items-center gap-2 pt-4 text-xs text-slate-500">
                <Mail className="size-3.5" />
                {c.emails.length ? <span className="truncate ltr">{c.emails.join(', ')}</span> : <span className="text-amber-600">{t('No report e-mail yet', 'لا يوجد بريد للتقرير')}</span>}
                {c.emails.length > 0 && !c.sendEmail && <Badge tone="amber">{t('E-mail off', 'الإرسال متوقف')}</Badge>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={<Truck />} title={t('No delivery companies yet', 'لا توجد شركات شحن بعد')} description={t('Extract the OTO data: each delivery company found in the orders is added here.', 'استخرج بيانات OTO: كل شركة شحن موجودة في الطلبات تُضاف هنا.')} />
        </div>
      )}
      <div className="mt-6"><MonthlyCompanies /></div>
      {editing && <CompanyModal company={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {merging && <MergeModal from={merging} companies={data ?? []} onClose={() => setMerging(null)} onSaved={refresh} />}
    </div>
  );
}

function CompanyModal({ company, onClose, onSaved }: { company: Partial<DeliveryCompany>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: seen = [] } = useQuery({ queryKey: ['carrier-seen'], queryFn: () => api.get<{ raw: string; alias: string; count: number }[]>('/carriers/seen') });
  const [form, setForm] = useState({
    ...company,
    emailsText: (company.emails ?? []).join(', '),
    ccText: (company.cc ?? []).join(', '),
  });
  const [busy, setBusy] = useState(false);
  const aliases = form.aliases ?? [];
  async function save() {
    setBusy(true);
    try {
      const body = { name: form.name, nameAr: form.nameAr, color: form.color, aliases, emails: form.emailsText, cc: form.ccText, slaHours: form.slaHours ?? null, active: form.active, sendEmail: form.sendEmail };
      if (company.id) await api.put(`/carriers/companies/${company.id}`, body);
      else await api.post('/carriers/companies', body);
      toast.success(t('Company saved', 'تم حفظ الشركة'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={company.id ? t('Edit delivery company', 'تعديل شركة الشحن') : t('Add delivery company', 'إضافة شركة شحن')} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" loading={busy} onClick={save} data-testid="save-company">{t('Save', 'حفظ')}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Name', 'الاسم')}><Input name="name" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label={t('Arabic name', 'الاسم العربي')}><Input name="nameAr" value={form.nameAr ?? ''} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} placeholder="ناقل" /></Field>
        </div>
        <Field label={t('Report recipients (To)', 'مستلمو التقرير (إلى)')} hint={t('The company’s own report goes to these addresses. Separate with commas.', 'يُرسل تقرير الشركة إلى هذه العناوين. افصل بفاصلة.')}>
          <Textarea name="emails" className="ltr min-h-14" value={form.emailsText} onChange={(e) => setForm({ ...form, emailsText: e.target.value })} placeholder="ops@carrier.com, manager@carrier.com" />
        </Field>
        <Field label={t('CC', 'نسخة')}><Input name="cc" className="ltr" value={form.ccText} onChange={(e) => setForm({ ...form, ccText: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Pickup target (hours)', 'مستهدف الاستلام (ساعات)')} hint={t('Empty = the default in report settings.', 'فارغ = القيمة الافتراضية.')}>
            <Input name="sla" type="number" min={1} value={form.slaHours ?? ''} onChange={(e) => setForm({ ...form, slaHours: e.target.value === '' ? null : Number(e.target.value) })} />
          </Field>
          <Field label={t('Colour', 'اللون')}><Input type="color" className="h-10 p-1" value={form.color ?? '#1D213B'} onChange={(e) => setForm({ ...form, color: e.target.value })} /></Field>
        </div>
        <div>
          <p className="label">{t('OTO delivery names of this company', 'أسماء الشركة في OTO')}</p>
          <p className="hint mb-2">{t('Shipments whose OTO delivery name matches one of these belong to this company. Add several to report e.g. AJEX CA and AJEX AMN together.', 'الشحنات التي يطابق اسم شركتها في OTO أحد هذه الأسماء تتبع هذه الشركة. أضف أكثر من اسم لدمج حسابات الشركة.')}</p>
          <div className="flex flex-wrap gap-2">
            {seen.map((s) => (
              <label key={s.alias} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${aliases.includes(s.alias) ? 'border-gold-400 bg-gold-50' : 'border-slate-200'}`}>
                <input type="checkbox" className="size-3.5 accent-gold-500" checked={aliases.includes(s.alias)} onChange={() => setForm({ ...form, aliases: aliases.includes(s.alias) ? aliases.filter((a) => a !== s.alias) : [...aliases, s.alias] })} />
                <span className="ltr">{s.raw}</span>
                <span className="text-slate-400">({s.count})</span>
              </label>
            ))}
            {!seen.length && <span className="text-xs text-slate-400">{aliases.join(', ') || t('Extract OTO data to see the names', 'استخرج بيانات OTO لرؤية الأسماء')}</span>}
          </div>
        </div>
        <div className="space-y-3">
          <Switch checked={form.sendEmail ?? true} onChange={(v) => setForm({ ...form, sendEmail: v })} label={t('E-mail the daily report to this company', 'إرسال التقرير اليومي لهذه الشركة')} />
          <Switch checked={form.active ?? true} onChange={(v) => setForm({ ...form, active: v })} label={t('Show in reports', 'تظهر في التقارير')} description={t('Switch off to hide this company and its shipments from every report, dashboard and e-mail.', 'أوقفها لإخفاء الشركة وشحناتها من كل التقارير واللوحات والرسائل.')} />
        </div>
      </div>
    </Modal>
  );
}

function MergeModal({ from, companies, onClose, onSaved }: { from: DeliveryCompany; companies: DeliveryCompany[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  async function merge() {
    setBusy(true);
    try {
      await api.post(`/carriers/companies/${from.id}/merge`, { intoId: Number(into) });
      toast.success(t('Companies merged', 'تم دمج الشركتين'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open size="sm" onClose={onClose} title={t(`Merge "${from.name}"`, `دمج "${from.name}"`)} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" disabled={!into} loading={busy} onClick={merge}>{t('Merge', 'دمج')}</Button></>}>
      <p className="mb-3 text-sm text-slate-600">{t('Its OTO names move to the chosen company, which then reports both together.', 'تنتقل أسماؤها في OTO إلى الشركة المختارة لتظهرا في تقرير واحد.')}</p>
      <Select value={into} onChange={(e) => setInto(e.target.value)}>
        <option value="">{t('Choose a company…', 'اختر شركة…')}</option>
        {companies.filter((c) => c.id !== from.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </Modal>
  );
}
