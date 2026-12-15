import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { KeyRound, UserCircle } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMe } from '../lib/hooks';
import { Button, Card, Field, Input, PageHeader } from '../components/ui';

export function AccountPage() {
  const { t, lang, setLang } = useI18n();
  const me = useMe();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return toast.error(t('Passwords do not match', 'كلمتا المرور غير متطابقتين'));
    setBusy(true);
    try {
      await api.post('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast.success(t('Password changed', 'تم تغيير كلمة المرور'));
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <PageHeader icon={<UserCircle className="size-5" />} title={t('My account', 'حسابي')} description={`${me.displayName || me.username} · ${me.username}`} />
      <div className="space-y-6">
        <Card title={t('Language', 'اللغة')}>
          <div className="flex gap-2">
            <Button variant={lang === 'ar' ? 'primary' : 'secondary'} onClick={() => setLang('ar')}>العربية</Button>
            <Button variant={lang === 'en' ? 'primary' : 'secondary'} onClick={() => setLang('en')}>English</Button>
          </div>
        </Card>
        <Card title={t('Change password', 'تغيير كلمة المرور')}>
          <form onSubmit={submit} className="space-y-4">
            <Field label={t('Current password', 'كلمة المرور الحالية')}><Input type="password" className="ltr" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required /></Field>
            <Field label={t('New password', 'كلمة المرور الجديدة')} hint={t('At least 8 characters', '٨ أحرف على الأقل')}><Input type="password" className="ltr" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required minLength={8} /></Field>
            <Field label={t('Confirm new password', 'تأكيد كلمة المرور')}><Input type="password" className="ltr" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} required /></Field>
            <Button type="submit" variant="primary" loading={busy} icon={<KeyRound className="size-4" />}>{t('Change password', 'تغيير كلمة المرور')}</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
