import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Bell, CloudDownload, Database, Download, KeyRound, Link2, ListChecks, Mail, QrCode, RefreshCw, RotateCcw, Save, Send, Settings as Cog, Smartphone, Trash2, Webhook, Wifi, X } from 'lucide-react';
import type { TestResult } from '@shared/types';
import type { SettingKey } from '@shared/settings';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMeta, useSettingsForm, useTest } from '../lib/hooks';
import { Badge, Button, Card, Field, IconButton, Input, Loading, PageHeader, ResultBox, SecretInput, Select, Switch, Tabs } from '../components/ui';

type Tab = 'oto' | 'whatsapp' | 'email' | 'metrics' | 'general' | 'alerts';

export function SettingsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = ((params.get('tab') as Tab) || 'oto') as Tab;
  return (
    <div>
      <PageHeader icon={<Cog className="size-5" />} title={t('Settings', 'الإعدادات')} description={t('Every connection and rule of the app. Secrets are stored encrypted and never shown again.', 'كل اتصالات وقواعد التطبيق. الأسرار تُحفظ مشفرة ولا تُعرض مرة أخرى.')} />
      <Tabs
        value={tab}
        onChange={(v) => setParams({ tab: v })}
        tabs={[
          { id: 'oto', label: 'OTO', icon: <CloudDownload className="size-4" /> },
          { id: 'whatsapp', label: t('WhatsApp (GOWA)', 'واتساب (GOWA)'), icon: <Smartphone className="size-4" /> },
          { id: 'email', label: t('E-mail (Brevo)', 'البريد (Brevo)'), icon: <Mail className="size-4" /> },
          { id: 'metrics', label: t('Counting rules', 'قواعد الاحتساب'), icon: <ListChecks className="size-4" /> },
          { id: 'general', label: t('General', 'عام'), icon: <Cog className="size-4" /> },
          { id: 'alerts', label: t('Alerts & backup', 'التنبيهات والنسخ'), icon: <Bell className="size-4" /> },
        ]}
      />
      {tab === 'oto' && <OtoTab />}
      {tab === 'whatsapp' && <WhatsAppTab />}
      {tab === 'email' && <BrevoTab />}
      {tab === 'metrics' && <MetricsTab />}
      {tab === 'general' && <GeneralTab />}
      {tab === 'alerts' && <AlertsTab />}
    </div>
  );
}

function SaveBar({ form, label }: { form: { dirty: boolean; saving: boolean; save: (m?: string) => Promise<boolean>; reset: () => void }; label?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex justify-end gap-2">
      <Button onClick={form.reset} disabled={!form.dirty} icon={<RotateCcw className="size-4" />}>{t('Discard', 'تراجع')}</Button>
      <Button variant="primary" onClick={() => form.save(label ?? t('Settings saved', 'تم حفظ الإعدادات'))} disabled={!form.dirty} loading={form.saving} icon={<Save className="size-4" />} data-testid="save-settings">
        {t('Save', 'حفظ')}
      </Button>
    </div>
  );
}

const num = (v: string) => (v === '' ? 0 : Number(v));

/* ------------------------------------------------------------------ OTO */

const OTO_KEYS = ['oto.enabled', 'oto.baseUrl', 'oto.refreshToken', 'oto.pollIntervalMinutes', 'oto.lookbackDays', 'oto.requestDelayMs', 'oto.historyBatchSize', 'oto.historyTimezone', 'oto.publicBaseUrl', 'oto.webhookSecret', 'oto.webhookAuthKey'] as const;

function OtoTab() {
  const { t } = useI18n();
  const form = useSettingsForm(OTO_KEYS);
  const { data: meta } = useMeta();
  const test = useTest(() => api.post<TestResult>('/integrations/oto/test', { baseUrl: form.value('oto.baseUrl'), refreshToken: form.value('oto.refreshToken') }));
  const syncBranches = useTest(() => api.post<TestResult>('/integrations/oto/sync-branches', {}));
  const reconcile = useTest((full: boolean) => api.post<TestResult>('/integrations/oto/reconcile', { full }));
  const pending = useTest(() => api.get<TestResult>('/integrations/oto/pending'));
  const hooks = useTest(() => api.get<TestResult>('/integrations/oto/webhooks'));
  const register = useTest(() => api.post<TestResult>('/integrations/oto/webhooks', {}));
  const selfTest = useTest(() => api.post<TestResult>('/integrations/oto/webhook-self-test', {}));
  const [deleting, setDeleting] = useState<string | null>(null);

  if (form.loading) return <Loading />;
  const tokenSecret = form.secret('oto.refreshToken');
  const pendingRows = (pending.result?.details?.branches as { code: string; name: string; count: number }[] | undefined) ?? [];
  const webhooks = (hooks.result?.details?.webhooks as Record<string, unknown>[] | undefined) ?? [];

  async function del(id: string) {
    setDeleting(id);
    const r = await api.del<TestResult>(`/integrations/oto/webhooks/${encodeURIComponent(id)}`);
    r.ok ? toast.success(r.message) : toast.error(r.message);
    setDeleting(null);
    void hooks.run();
  }

  return (
    <div className="space-y-6">
      <Card title={t('Connection', 'الاتصال')} description={t('From OTO: Settings → API Integrations → copy the refresh token.', 'من OTO: الإعدادات ← تكامل API ← انسخ رمز التحديث.')}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('Refresh token', 'رمز التحديث (Refresh token)')} className="md:col-span-2" htmlFor="oto-token">
            <SecretInput id="oto-token" value={form.value('oto.refreshToken')} onChange={(v) => form.set('oto.refreshToken', v)} isSet={tokenSecret.isSet} hint={tokenSecret.hint} placeholder="AMf-vB…" />
          </Field>
          <Field label={t('API base URL', 'رابط API')} hint={t('Staging: https://staging-api.tryoto.com/rest/v2', 'بيئة الاختبار: https://staging-api.tryoto.com/rest/v2')}>
            <Input className="ltr" value={form.value('oto.baseUrl')} onChange={(e) => form.set('oto.baseUrl', e.target.value)} />
          </Field>
          <div className="pt-7"><Switch checked={form.value('oto.enabled')} onChange={(v) => form.set('oto.enabled', v)} label={t('Sync orders from OTO', 'مزامنة الطلبات من OTO')} /></div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button loading={test.running} onClick={() => test.run()} icon={<Wifi className="size-4" />} data-testid="test-oto">{t('Test connection', 'اختبار الاتصال')}</Button>
        </div>
        <ResultBox result={test.result} className="mt-3" />
      </Card>

      <Card title={t('Sync', 'المزامنة')} description={t('The app keeps a copy of order status changes to count each branch’s numbers.', 'يحتفظ التطبيق بنسخة من تغييرات حالة الطلبات لحساب أرقام كل فرع.')}>
        <div className="grid gap-4 md:grid-cols-4">
          <Field label={t('Sync every (minutes)', 'المزامنة كل (دقيقة)')}><Input type="number" min={1} value={form.value('oto.pollIntervalMinutes')} onChange={(e) => form.set('oto.pollIntervalMinutes', num(e.target.value))} /></Field>
          <Field label={t('Look back (days)', 'الرجوع (أيام)')}><Input type="number" min={1} max={14} value={form.value('oto.lookbackDays')} onChange={(e) => form.set('oto.lookbackDays', num(e.target.value))} /></Field>
          <Field label={t('Delay between calls (ms)', 'تأخير بين الطلبات (ms)')}><Input type="number" min={0} value={form.value('oto.requestDelayMs')} onChange={(e) => form.set('oto.requestDelayMs', num(e.target.value))} /></Field>
          <Field label={t('History batch size', 'حجم دفعة السجل')}><Input type="number" min={1} max={100} value={form.value('oto.historyBatchSize')} onChange={(e) => form.set('oto.historyBatchSize', num(e.target.value))} /></Field>
          <Field label={t('OTO history time zone', 'المنطقة الزمنية لسجل OTO')} hint={t('OTO sends UTC times.', 'يرسل OTO الأوقات بتوقيت UTC.')} className="md:col-span-2">
            <Select value={form.value('oto.historyTimezone')} onChange={(e) => form.set('oto.historyTimezone', e.target.value)}>
              {(meta?.timezones ?? ['UTC']).map((z) => <option key={z}>{z}</option>)}
            </Select>
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button loading={reconcile.running} onClick={() => reconcile.run(false)} icon={<RefreshCw className="size-4" />} data-testid="reconcile">{t('Sync now', 'مزامنة الآن')}</Button>
          <Button loading={reconcile.running} onClick={() => reconcile.run(true)} icon={<Database className="size-4" />}>{t('Full re-sync', 'إعادة مزامنة كاملة')}</Button>
          <Button loading={syncBranches.running} onClick={() => syncBranches.run()} icon={<CloudDownload className="size-4" />}>{t('Sync branch list', 'مزامنة قائمة الفروع')}</Button>
          <Button loading={pending.running} onClick={() => pending.run()} icon={<ListChecks className="size-4" />}>{t('Pending orders now', 'الطلبات المعلقة الآن')}</Button>
        </div>
        <ResultBox result={reconcile.result} className="mt-3" />
        <ResultBox result={syncBranches.result} className="mt-3" />
        <ResultBox result={pending.result} className="mt-3" />
        {pendingRows.length > 0 && (
          <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full">
              <tbody>
                {pendingRows.map((b) => (
                  <tr key={b.code}><td className="td font-mono text-xs">{b.code}</td><td className="td">{b.name}</td><td className="td text-end font-semibold tabular-nums">{b.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={t('Webhooks (optional, instant updates)', 'الويب هوك (اختياري، تحديث فوري)')} description={t('OTO can push status changes to this app instead of waiting for the next sync.', 'يمكن لـ OTO دفع تغييرات الحالة فوراً بدلاً من انتظار المزامنة.')}>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label={t('Public URL of this app', 'الرابط العام للتطبيق')} hint={t('e.g. https://scm.cardial.sa', 'مثال: https://scm.cardial.sa')}>
            <Input className="ltr" value={form.value('oto.publicBaseUrl')} onChange={(e) => form.set('oto.publicBaseUrl', e.target.value)} placeholder="https://" />
          </Field>
          <Field label={t('Signing secret', 'سر التوقيع')}>
            <SecretInput value={form.value('oto.webhookSecret')} onChange={(v) => form.set('oto.webhookSecret', v)} isSet={form.secret('oto.webhookSecret').isSet} hint={form.secret('oto.webhookSecret').hint} />
          </Field>
          <Field label={t('Authorization key', 'مفتاح التفويض')}>
            <SecretInput value={form.value('oto.webhookAuthKey')} onChange={(v) => form.set('oto.webhookAuthKey', v)} isSet={form.secret('oto.webhookAuthKey').isSet} hint={form.secret('oto.webhookAuthKey').hint} />
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button loading={register.running} onClick={async () => { await register.run(); void hooks.run(); }} icon={<Webhook className="size-4" />} disabled={form.dirty}>{t('Register in OTO', 'تسجيل في OTO')}</Button>
          <Button loading={hooks.running} onClick={() => hooks.run()} icon={<Link2 className="size-4" />}>{t('List webhooks', 'عرض الويب هوك')}</Button>
          <Button loading={selfTest.running} onClick={() => selfTest.run()} icon={<KeyRound className="size-4" />} disabled={form.dirty}>{t('Verify signature', 'التحقق من التوقيع')}</Button>
        </div>
        {form.dirty && <p className="hint">{t('Save first to use these buttons.', 'احفظ أولاً لاستخدام هذه الأزرار.')}</p>}
        <ResultBox result={register.result} className="mt-3" />
        <ResultBox result={selfTest.result} className="mt-3" />
        <ResultBox result={hooks.result} className="mt-3" />
        {webhooks.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {webhooks.map((w, i) => (
              <li key={String(w.id ?? i)} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Badge tone="blue">{String(w.method ?? 'POST')}</Badge>
                <span className="flex-1 truncate ltr">{String(w.url ?? '')}</span>
                <span className="text-xs text-slate-400">#{String(w.id ?? '')}</span>
                <IconButton label={t('Delete', 'حذف')} disabled={deleting === String(w.id)} onClick={() => del(String(w.id))} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <SaveBar form={form} />
    </div>
  );
}

/* ------------------------------------------------------------------ WhatsApp */

const GOWA_KEYS = ['gowa.baseUrl', 'gowa.username', 'gowa.password', 'gowa.deviceId', 'gowa.sendDelayMs', 'gowa.compress'] as const;

function WhatsAppTab() {
  const { t } = useI18n();
  const form = useSettingsForm(GOWA_KEYS);
  const test = useTest(() =>
    api.post<TestResult>('/integrations/gowa/test', { baseUrl: form.value('gowa.baseUrl'), username: form.value('gowa.username'), password: form.value('gowa.password'), deviceId: form.value('gowa.deviceId') }),
  );
  const devices = useTest(() => api.get<TestResult>('/integrations/gowa/devices'));
  const create = useTest((id: string) => api.post<TestResult>('/integrations/gowa/devices', { deviceId: id }));
  const qr = useTest(() => api.post<TestResult>('/integrations/gowa/login', {}));
  const pair = useTest((phone: string) => api.post<TestResult>('/integrations/gowa/pair-code', { phone }));
  const send = useTest((b: { to: string; message: string }) => api.post<TestResult>('/integrations/gowa/send-test', b));
  const [newDevice, setNewDevice] = useState('cardial');
  const [phone, setPhone] = useState('');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');

  if (form.loading) return <Loading />;
  const pw = form.secret('gowa.password');
  const list = (devices.result?.details?.devices as { id: string; state?: string; jid?: string; display_name?: string }[] | undefined) ?? [];
  const qrSrc = qr.result?.ok ? String(qr.result.details?.qr ?? '') : '';

  return (
    <div className="space-y-6">
      <Card title={t('GOWA server', 'خادم GOWA')} description={t('Your existing GOWA (go-whatsapp-web-multidevice) on Coolify. Use its internal URL if both apps are on the same Coolify server.', 'خادم GOWA الموجود لديك على Coolify. استخدم الرابط الداخلي إذا كان التطبيقان على نفس الخادم.')}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('GOWA URL', 'رابط GOWA')} className="md:col-span-2" hint={t('e.g. https://gowa.example.com or http://gowa:3000', 'مثال: https://gowa.example.com أو http://gowa:3000')}>
            <Input className="ltr" value={form.value('gowa.baseUrl')} onChange={(e) => form.set('gowa.baseUrl', e.target.value)} placeholder="https://" data-testid="gowa-url" />
          </Field>
          <Field label={t('Basic auth user', 'مستخدم المصادقة')} hint={t('From GOWA’s APP_BASIC_AUTH (user:pass).', 'من APP_BASIC_AUTH في GOWA (user:pass).')}>
            <Input className="ltr" autoComplete="off" value={form.value('gowa.username')} onChange={(e) => form.set('gowa.username', e.target.value)} />
          </Field>
          <Field label={t('Basic auth password', 'كلمة مرور المصادقة')}>
            <SecretInput value={form.value('gowa.password')} onChange={(v) => form.set('gowa.password', v)} isSet={pw.isSet} hint={pw.hint} />
          </Field>
          <Field label={t('Device ID', 'معرف الجهاز')} hint={t('The GOWA device (WhatsApp account) that sends the reports.', 'جهاز GOWA (حساب واتساب) الذي يرسل التقارير.')}>
            <Input className="ltr" value={form.value('gowa.deviceId')} onChange={(e) => form.set('gowa.deviceId', e.target.value)} />
          </Field>
          <Field label={t('Delay between messages (ms)', 'تأخير بين الرسائل (ms)')}>
            <Input type="number" min={0} value={form.value('gowa.sendDelayMs')} onChange={(e) => form.set('gowa.sendDelayMs', num(e.target.value))} />
          </Field>
          <Switch checked={form.value('gowa.compress')} onChange={(v) => form.set('gowa.compress', v)} label={t('Let GOWA compress images', 'السماح لـ GOWA بضغط الصور')} description={t('Off keeps the report sharp.', 'الإيقاف يبقي التقرير واضحاً.')} />
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button loading={test.running} onClick={() => test.run()} icon={<Wifi className="size-4" />} data-testid="test-gowa">{t('Test connection', 'اختبار الاتصال')}</Button>
        </div>
        <ResultBox result={test.result} className="mt-3" />
      </Card>
      <SaveBar form={form} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('Devices', 'الأجهزة')} actions={<Button size="sm" loading={devices.running} onClick={() => devices.run()} disabled={form.dirty} icon={<RefreshCw className="size-3.5" />}>{t('Load', 'تحميل')}</Button>}>
          {list.length > 0 ? (
            <ul className="mb-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {list.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Smartphone className="size-4 text-slate-400" />
                  <span className="font-medium ltr">{d.id}</span>
                  {d.jid && <span className="text-xs text-slate-400 ltr">{d.jid.split('@')[0].split(':')[0]}</span>}
                  {d.state && <Badge tone={d.state.includes('logged') || d.state === 'connected' ? 'green' : 'slate'}>{d.state}</Badge>}
                  <Button size="sm" variant={form.value('gowa.deviceId') === d.id ? 'gold' : 'ghost'} className="ms-auto" onClick={() => form.set('gowa.deviceId', d.id)}>
                    {form.value('gowa.deviceId') === d.id ? t('Selected', 'محدد') : t('Use', 'استخدام')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <ResultBox result={devices.result} className="mb-4" />
          )}
          <div className="flex gap-2">
            <Input className="ltr" value={newDevice} onChange={(e) => setNewDevice(e.target.value)} aria-label={t('New device ID', 'معرف جهاز جديد')} />
            <Button loading={create.running} onClick={async () => { await create.run(newDevice); void devices.run(); }} disabled={form.dirty}>{t('Create device', 'إنشاء جهاز')}</Button>
          </div>
          <ResultBox result={create.result} className="mt-3" />
        </Card>

        <Card title={t('Link WhatsApp', 'ربط واتساب')} description={t('Pair the selected device with the WhatsApp account that will send the reports.', 'اربط الجهاز المحدد بحساب واتساب الذي سيرسل التقارير.')}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button loading={qr.running} onClick={() => qr.run()} disabled={form.dirty} icon={<QrCode className="size-4" />}>{t('Show QR code', 'عرض رمز QR')}</Button>
            </div>
            {qrSrc && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-4">
                <img src={qrSrc} alt="QR" className="size-56" />
                <p className="text-xs text-slate-500">{qr.result?.message}</p>
                <IconButton label={t('Hide', 'إخفاء')} onClick={qr.clear}><X className="size-4" /></IconButton>
              </div>
            )}
            {qr.result && !qr.result.ok && <ResultBox result={qr.result} />}
            <div className="flex gap-2">
              <Input className="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9665XXXXXXXX" aria-label={t('Phone', 'الجوال')} />
              <Button loading={pair.running} onClick={() => pair.run(phone)} disabled={form.dirty}>{t('Get pairing code', 'رمز الربط')}</Button>
            </div>
            <ResultBox result={pair.result} />
          </div>
        </Card>
      </div>

      <Card title={t('Send a test message', 'إرسال رسالة تجريبية')}>
        <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto]">
          <Input className="ltr" value={to} onChange={(e) => setTo(e.target.value)} placeholder="9665… / …@g.us" aria-label={t('To', 'إلى')} data-testid="send-test-to" />
          <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('Message (optional)', 'الرسالة (اختياري)')} />
          <Button variant="primary" loading={send.running} onClick={() => send.run({ to, message })} disabled={form.dirty} icon={<Send className="size-4 rtl:-scale-x-100" />} data-testid="send-test">{t('Send', 'إرسال')}</Button>
        </div>
        <ResultBox result={send.result} className="mt-3" />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Metrics */

const METRIC_KEYS = ['metrics.atBranchStatuses', 'metrics.completedStatuses', 'metrics.rejectedStatuses', 'metrics.completedWindowStart', 'metrics.rejectedWindowStart'] as const;

export function StatusPicker({ value, onChange, label, description }: { value: string[]; onChange: (v: string[]) => void; label: ReactNode; description: ReactNode }) {
  const { t } = useI18n();
  const { data: meta } = useMeta();
  const [adding, setAdding] = useState('');
  const options = (meta?.statuses ?? []).filter((s) => !value.includes(s.code));
  return (
    <div>
      <p className="label">{label}</p>
      <p className="hint mb-2">{description}</p>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((code) => (
          <span key={code} className="inline-flex items-center gap-1 rounded-lg bg-navy-50 py-1 ps-2.5 pe-1 text-sm font-medium text-navy-800 ltr">
            {code}
            <button type="button" aria-label={t('Remove', 'إزالة')} onClick={() => onChange(value.filter((v) => v !== code))} className="rounded p-0.5 hover:bg-navy-100"><X className="size-3.5" /></button>
          </span>
        ))}
        <Select className="h-8 w-56 py-0 text-xs" value={adding} onChange={(e) => { if (e.target.value) onChange([...value, e.target.value]); setAdding(''); }}>
          <option value="">{t('+ Add status…', '+ إضافة حالة…')}</option>
          {options.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.description}</option>)}
        </Select>
      </div>
    </div>
  );
}

function MetricsTab() {
  const { t } = useI18n();
  const form = useSettingsForm(METRIC_KEYS);
  if (form.loading) return <Loading />;
  return (
    <div className="space-y-6">
      <Card title={t('What each column counts', 'ماذا يحسب كل عمود')} description={t('Based on OTO order statuses. Defaults match how OTO reports pending branch orders and shipments.', 'مبني على حالات الطلب في OTO. القيم الافتراضية تطابق طريقة OTO.')}>
        <div className="space-y-6">
          <StatusPicker value={form.value('metrics.atBranchStatuses')} onChange={(v) => form.set('metrics.atBranchStatuses', v)} label={t('At branch (pending)', 'في الفرع (معلق)')} description={t('Orders currently in these statuses, credited to their branch.', 'الطلبات الموجودة الآن في هذه الحالات، تُحسب لفرعها.')} />
          <StatusPicker value={form.value('metrics.completedStatuses')} onChange={(v) => form.set('metrics.completedStatuses', v)} label={t('Completed (shipment created)', 'المنجز (تم إنشاء الشحنة)')} description={t('First time an order reaches one of these after being at a branch.', 'أول وصول للطلب إلى إحدى هذه الحالات بعد وجوده في الفرع.')} />
          <StatusPicker value={form.value('metrics.rejectedStatuses')} onChange={(v) => form.set('metrics.rejectedStatuses', v)} label={t('Rejected', 'المرفوض')} description={t('Each branch that marked an order with one of these.', 'كل فرع وضع طلباً في إحدى هذه الحالات.')} />
        </div>
      </Card>
      <Card title={t('Counting windows', 'فترات الاحتساب')} description={t('Completed and rejected are counted from these times each day until the report time.', 'يُحسب المنجز والمرفوض من هذه الأوقات يومياً حتى وقت التقرير.')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Completed counted from', 'المنجز يُحسب من')}><Input type="time" value={form.value('metrics.completedWindowStart')} onChange={(e) => form.set('metrics.completedWindowStart', e.target.value)} /></Field>
          <Field label={t('Rejected counted from', 'المرفوض يُحسب من')}><Input type="time" value={form.value('metrics.rejectedWindowStart')} onChange={(e) => form.set('metrics.rejectedWindowStart', e.target.value)} /></Field>
        </div>
      </Card>
      <SaveBar form={form} />
    </div>
  );
}

/* ------------------------------------------------------------------ General / alerts */

const GENERAL_KEYS = ['general.appName', 'general.companyName', 'general.timezone', 'general.defaultLanguage', 'report.retentionDays'] as const;

function GeneralTab() {
  const { t } = useI18n();
  const form = useSettingsForm(GENERAL_KEYS);
  const { data: meta } = useMeta();
  if (form.loading) return <Loading />;
  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('App name', 'اسم التطبيق')}><Input value={form.value('general.appName')} onChange={(e) => form.set('general.appName', e.target.value)} /></Field>
          <Field label={t('Company', 'الشركة')}><Input value={form.value('general.companyName')} onChange={(e) => form.set('general.companyName', e.target.value)} /></Field>
          <Field label={t('Time zone', 'المنطقة الزمنية')} hint={t('Report times and the schedule use this zone.', 'أوقات التقارير والجدولة بهذه المنطقة.')}>
            <Select value={form.value('general.timezone')} onChange={(e) => form.set('general.timezone', e.target.value)}>
              {(meta?.timezones ?? []).map((z) => <option key={z}>{z}</option>)}
            </Select>
          </Field>
          <Field label={t('Default language', 'اللغة الافتراضية')}>
            <Select value={form.value('general.defaultLanguage')} onChange={(e) => form.set('general.defaultLanguage', e.target.value as 'ar' | 'en')}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </Select>
          </Field>
          <Field label={t('Keep report history (days)', 'حفظ سجل التقارير (أيام)')}><Input type="number" min={1} max={365} value={form.value('report.retentionDays')} onChange={(e) => form.set('report.retentionDays', num(e.target.value))} /></Field>
        </div>
      </Card>
      <SaveBar form={form} />
    </div>
  );
}

const ALERT_KEYS: readonly SettingKey[] = ['alerts.enabled', 'alerts.adminJid'] as const;

function AlertsTab() {
  const { t } = useI18n();
  const form = useSettingsForm(ALERT_KEYS as readonly ('alerts.enabled' | 'alerts.adminJid')[]);
  if (form.loading) return <Loading />;
  return (
    <div className="space-y-6">
      <Card title={t('Failure alerts', 'تنبيهات الفشل')} description={t('A WhatsApp message to an administrator when a report fails or OTO stops responding.', 'رسالة واتساب للمدير عند فشل تقرير أو توقف OTO.')}>
        <div className="space-y-4">
          <Switch checked={form.value('alerts.enabled')} onChange={(v) => form.set('alerts.enabled', v)} label={t('Send failure alerts', 'إرسال تنبيهات الفشل')} />
          <Field label={t('Admin WhatsApp number', 'رقم واتساب المدير')}><Input className="ltr" value={form.value('alerts.adminJid')} onChange={(e) => form.set('alerts.adminJid', e.target.value)} placeholder="9665…" /></Field>
        </div>
      </Card>
      <SaveBar form={form} />
      <Card title={t('Backup', 'النسخ الاحتياطي')} description={t('Settings (without secrets), regions, supervisors, branches and recipients as JSON. The full database lives in the /app/data volume.', 'الإعدادات (بدون الأسرار) والأقاليم والمشرفون والفروع والمستلمون بصيغة JSON. قاعدة البيانات الكاملة في /app/data.')}>
        <a href="/api/backup" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50">
          <Download className="size-4" /> {t('Download backup', 'تنزيل نسخة احتياطية')}
        </a>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Brevo e-mail */

const BREVO_KEYS = ['brevo.apiKey', 'brevo.baseUrl', 'brevo.senderEmail', 'brevo.senderName', 'brevo.replyTo', 'brevo.defaultCc'] as const;

function BrevoTab() {
  const { t } = useI18n();
  const form = useSettingsForm(BREVO_KEYS);
  const [to, setTo] = useState('');
  const test = useTest(() => api.post<TestResult>('/integrations/brevo/test', { apiKey: form.value('brevo.apiKey'), baseUrl: form.value('brevo.baseUrl') }));
  const sendTest = useTest(() => api.post<TestResult>('/integrations/brevo/send-test', { to }));
  if (form.loading) return <Loading />;
  const key = form.secret('brevo.apiKey');
  return (
    <div className="space-y-6">
      <Card
        title={t('Brevo connection', 'ربط Brevo')}
        description={t('Daily delivery-company reports are e-mailed through Brevo. Create an API key in Brevo → SMTP & API → API keys, and use a verified sender address.', 'تُرسل تقارير شركات الشحن اليومية عبر Brevo. أنشئ مفتاح API من Brevo ← SMTP & API ← API keys، واستخدم بريد مرسل موثّق.')}
        actions={<Badge tone={key.isSet ? 'green' : 'amber'}>{key.isSet ? t('Key saved', 'المفتاح محفوظ') : t('Not set', 'غير مضبوط')}</Badge>}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('API key', 'مفتاح API')} htmlFor="brevo-key" hint={t('Starts with xkeysib-. Stored encrypted.', 'يبدأ بـ xkeysib-. يُحفظ مشفراً.')}>
            <SecretInput id="brevo-key" value={form.value('brevo.apiKey')} onChange={(v) => form.set('brevo.apiKey', v)} isSet={key.isSet} hint={key.hint} placeholder="xkeysib-…" />
          </Field>
          <Field label={t('API URL', 'رابط API')}>
            <Input id="brevo-url" className="ltr" value={form.value('brevo.baseUrl')} onChange={(e) => form.set('brevo.baseUrl', e.target.value)} />
          </Field>
          <Field label={t('Sender e-mail', 'بريد المرسل')} hint={t('Must be a verified sender or domain in Brevo.', 'يجب أن يكون مرسلاً أو نطاقاً موثّقاً في Brevo.')}>
            <Input id="brevo-sender" type="email" className="ltr" value={form.value('brevo.senderEmail')} onChange={(e) => form.set('brevo.senderEmail', e.target.value)} placeholder="reports@cardial.sa" />
          </Field>
          <Field label={t('Sender name', 'اسم المرسل')}>
            <Input id="brevo-name" value={form.value('brevo.senderName')} onChange={(e) => form.set('brevo.senderName', e.target.value)} />
          </Field>
          <Field label={t('Reply-to (optional)', 'الرد إلى (اختياري)')}>
            <Input id="brevo-reply" type="email" className="ltr" value={form.value('brevo.replyTo')} onChange={(e) => form.set('brevo.replyTo', e.target.value)} placeholder="scm@cardial.sa" />
          </Field>
          <Field label={t('Always CC (optional)', 'نسخة دائمة (اختياري)')} hint={t('Added to every delivery-company report. Separate with commas.', 'تُضاف لكل تقرير شركة شحن. افصل بفاصلة.')}>
            <Input id="brevo-cc" className="ltr" value={form.value('brevo.defaultCc')} onChange={(e) => form.set('brevo.defaultCc', e.target.value)} placeholder="ops@cardial.sa, scm@cardial.sa" />
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button onClick={() => test.run()} loading={test.running} icon={<Wifi className="size-4" />} data-testid="test-brevo">{t('Test connection', 'اختبار الاتصال')}</Button>
        </div>
        <ResultBox result={test.result} className="mt-3" />
      </Card>
      <SaveBar form={form} />
      <Card title={t('Send a test e-mail', 'إرسال بريد تجريبي')} description={t('Save first, then send a test to check the sender and delivery.', 'احفظ أولاً ثم أرسل بريداً تجريبياً للتحقق من المرسل والتسليم.')}>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('Send to', 'إرسال إلى')} className="min-w-64 flex-1">
            <Input id="brevo-test-to" type="email" className="ltr" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@cardial.sa" />
          </Field>
          <Button variant="primary" disabled={!to || form.dirty} loading={sendTest.running} onClick={() => sendTest.run()} icon={<Send className="size-4" />} data-testid="brevo-send-test">{t('Send test', 'إرسال تجريبي')}</Button>
        </div>
        <ResultBox result={sendTest.result} className="mt-3" />
      </Card>
    </div>
  );
}
