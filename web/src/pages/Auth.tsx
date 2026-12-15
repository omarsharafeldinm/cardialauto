import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Globe, Lock, ShieldCheck } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Field, Input } from '../components/ui';
import { Logo } from '../components/Layout';

function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-navy-900 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(185,151,85,0.25),transparent_45%),radial-gradient(circle_at_80%_90%,rgba(185,151,85,0.15),transparent_40%)]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <Logo className="h-12 w-auto self-start" />
          <div className="max-w-md">
            <div className="mb-4 h-1 w-14 rounded-full bg-gold-500" />
            <h2 className="text-3xl leading-snug font-bold">{t('Hourly branch fulfilment reports, delivered to WhatsApp.', 'تقارير تنفيذ الفروع كل ساعة، مباشرة إلى واتساب.')}</h2>
            <p className="mt-4 text-navy-200">
              {t('Pending orders, completed shipments and rejections for every branch — computed from OTO and sent automatically.', 'الطلبات المعلقة والشحنات المنجزة والمرفوضة لكل فرع — تُحسب من OTO وتُرسل تلقائياً.')}
            </p>
          </div>
          <p className="text-xs text-navy-400">Cardial SCM Automation</p>
        </div>
      </div>
      <div className="flex flex-col">
        <div className="flex justify-end p-4">
          <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
            <Globe className="size-4" /> {lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-sm">
            <Logo variant="navy" className="mb-8 h-11 w-auto lg:hidden" />
            <h1 className="text-2xl font-bold text-navy-900">{title}</h1>
            <p className="mt-1 mb-8 text-sm text-slate-500">{subtitle}</p>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/login', { username, password });
      await qc.invalidateQueries({ queryKey: ['auth'] });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title={t('Sign in', 'تسجيل الدخول')} subtitle={t('Use the account your administrator created for you.', 'استخدم الحساب الذي أنشأه لك مدير النظام.')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('Username', 'اسم المستخدم')} htmlFor="username">
          <Input id="username" name="username" autoComplete="username" className="ltr" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
        </Field>
        <Field label={t('Password', 'كلمة المرور')} htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" className="ltr" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="w-full" loading={busy} icon={<Lock className="size-4" />}>
          {t('Sign in', 'دخول')}
        </Button>
      </form>
      <p className="mt-8 text-center text-xs text-slate-400">{t('There is no public sign-up. Ask an administrator for an account.', 'لا يوجد تسجيل عام. اطلب حساباً من مدير النظام.')}</p>
    </AuthFrame>
  );
}

export function SetupPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState({ displayName: '', username: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError(t('Passwords do not match', 'كلمتا المرور غير متطابقتين'));
    setBusy(true);
    try {
      await api.post('/auth/setup', { username: form.username, password: form.password, displayName: form.displayName });
      await qc.invalidateQueries({ queryKey: ['auth'] });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title={t('Create the administrator', 'إنشاء حساب المدير')} subtitle={t('First-time setup. This account manages everything, including other users. This screen is shown only once.', 'إعداد لأول مرة. هذا الحساب يدير كل شيء بما فيه المستخدمين. تظهر هذه الشاشة مرة واحدة فقط.')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('Full name', 'الاسم الكامل')} htmlFor="displayName">
          <Input id="displayName" value={form.displayName} onChange={up('displayName')} autoFocus />
        </Field>
        <Field label={t('Username', 'اسم المستخدم')} htmlFor="username" hint={t('3–40 letters, digits, . _ - @', '٣-٤٠ حرفاً لاتينياً أو أرقاماً')}>
          <Input id="username" className="ltr" autoComplete="username" value={form.username} onChange={up('username')} required />
        </Field>
        <Field label={t('Password', 'كلمة المرور')} htmlFor="password" hint={t('At least 8 characters', '٨ أحرف على الأقل')}>
          <Input id="password" type="password" className="ltr" autoComplete="new-password" value={form.password} onChange={up('password')} required minLength={8} />
        </Field>
        <Field label={t('Confirm password', 'تأكيد كلمة المرور')} htmlFor="confirm">
          <Input id="confirm" type="password" className="ltr" autoComplete="new-password" value={form.confirm} onChange={up('confirm')} required />
        </Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="w-full" loading={busy} icon={<ShieldCheck className="size-4" />}>
          {t('Create administrator', 'إنشاء المدير')}
        </Button>
      </form>
    </AuthFrame>
  );
}
