import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus, ShieldCheck, Trash2, Users as UsersIcon } from 'lucide-react';
import type { User, UserRole } from '@shared/types';
import { SCREENS, SCREEN_GROUPS } from '@shared/screens';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMe } from '../lib/hooks';
import { Badge, Button, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Switch, useConfirm } from '../components/ui';

export function UsersPage() {
  const { t, fmtDateTime } = useI18n();
  const me = useMe();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const [editing, setEditing] = useState<Partial<User> | null>(null);
  const { confirm, dialog } = useConfirm();

  async function remove(u: User) {
    if (!(await confirm(t(`Delete user "${u.username}"? They will be signed out.`, `حذف المستخدم "${u.username}"؟ سيتم تسجيل خروجه.`)))) return;
    try {
      await api.del(`/users/${u.id}`);
      toast.success(t('User deleted', 'تم حذف المستخدم'));
      qc.invalidateQueries({ queryKey: ['users'] });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  if (isLoading) return <Loading />;
  return (
    <div>
      {dialog}
      <PageHeader
        icon={<UsersIcon className="size-5" />}
        title={t('Users', 'المستخدمون')}
        description={t('Only administrators can create accounts. Users can view reports and edit data; administrators also manage settings, schedule and users.', 'فقط المدير ينشئ الحسابات. المستخدم يرى التقارير ويعدل البيانات؛ والمدير يدير الإعدادات والجدولة والمستخدمين.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ role: 'user', active: true })} data-testid="add-user">{t('Add user', 'إضافة مستخدم')}</Button>}
      />
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">{t('User', 'المستخدم')}</th>
              <th className="th">{t('Role', 'الدور')}</th>
              <th className="th">{t('Screens', 'الشاشات')}</th>
              <th className="th">{t('Status', 'الحالة')}</th>
              <th className="th">{t('Last sign-in', 'آخر دخول')}</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((u) => (
              <tr key={u.id} className="hover:bg-slate-50/70" data-testid="user-row">
                <td className="td">
                  <div className="font-medium">{u.displayName || u.username} {u.id === me.id && <span className="text-xs text-slate-400">({t('you', 'أنت')})</span>}</div>
                  <div className="text-xs text-slate-400 ltr">{u.username}</div>
                </td>
                <td className="td">{u.role === 'admin' ? <Badge tone="navy"><ShieldCheck className="size-3" /> {t('Administrator', 'مدير')}</Badge> : <Badge>{t('User', 'مستخدم')}</Badge>}</td>
                <td className="td text-xs text-slate-600" data-testid="user-screens">
                  {u.role === 'admin' || !u.screens ? (
                    <Badge tone="gold">{t('All screens', 'كل الشاشات')}</Badge>
                  ) : u.screens.length ? (
                    <span title={u.screens.map((id) => { const sc = SCREENS.find((x) => x.id === id); return sc ? t(sc.en, sc.ar) : id; }).join('، ')}>
                      {u.screens.length} / {SCREENS.length} {t('screens', 'شاشة')}
                    </span>
                  ) : (
                    <Badge tone="red">{t('No screens', 'بدون شاشات')}</Badge>
                  )}
                </td>
                <td className="td">{u.active ? <Badge tone="green">{t('Active', 'نشط')}</Badge> : <Badge tone="red">{t('Disabled', 'معطل')}</Badge>}</td>
                <td className="td text-xs text-slate-500">{fmtDateTime(u.lastLoginAt)}</td>
                <td className="td text-end whitespace-nowrap">
                  <IconButton label={t('Edit', 'تعديل')} onClick={() => setEditing(u)}><Pencil className="size-4" /></IconButton>
                  {u.id !== me.id && <IconButton label={t('Delete', 'حذف')} onClick={() => remove(u)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UserModal user={editing} self={editing.id === me.id} onClose={() => setEditing(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['users'] })} />}
    </div>
  );
}

function UserModal({ user, self, onClose, onSaved }: { user: Partial<User>; self: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ username: user.username ?? '', displayName: user.displayName ?? '', role: (user.role ?? 'user') as UserRole, active: user.active ?? true, password: '' });
  const [screens, setScreens] = useState<string[] | null>(user.screens ?? null);
  const [busy, setBusy] = useState(false);
  const isNew = !user.id;

  async function save() {
    setBusy(true);
    try {
      if (isNew) await api.post('/users', { ...form, screens });
      else {
        const patch: Record<string, unknown> = { displayName: form.displayName, role: form.role, active: form.active, screens };
        if (form.password) patch.password = form.password;
        await api.patch(`/users/${user.id}`, patch);
      }
      toast.success(t('User saved', 'تم حفظ المستخدم'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={isNew ? t('Add user', 'إضافة مستخدم') : `${t('Edit', 'تعديل')} ${user.username}`} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" loading={busy} onClick={save} data-testid="save-user">{t('Save', 'حفظ')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Username', 'اسم المستخدم')}><Input name="username" className="ltr" value={form.username} disabled={!isNew} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="off" /></Field>
        <Field label={t('Full name', 'الاسم الكامل')}><Input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
        <Field label={isNew ? t('Password', 'كلمة المرور') : t('New password (optional)', 'كلمة مرور جديدة (اختياري)')} hint={t('At least 8 characters', '٨ أحرف على الأقل')}>
          <Input name="password" type="password" className="ltr" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Field label={t('Role', 'الدور')}>
          <Select name="role" value={form.role} disabled={self} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}>
            <option value="user">{t('User', 'مستخدم')}</option>
            <option value="admin">{t('Administrator', 'مدير')}</option>
          </Select>
        </Field>
        {!self && <Switch checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label={t('Can sign in', 'يمكنه الدخول')} />}
      </div>
      {form.role === 'admin' ? (
        <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{t('Administrators see every screen.', 'المدير يرى كل الشاشات.')}</p>
      ) : (
        <ScreenPicker value={screens} onChange={setScreens} />
      )}
    </Modal>
  );
}

function ScreenPicker({ value, onChange }: { value: string[] | null; onChange: (v: string[] | null) => void }) {
  const { t } = useI18n();
  const all = value === null;
  const set = new Set(value ?? SCREENS.map((s) => s.id));
  const toggle = (id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(SCREENS.map((s) => s.id).filter((s) => next.has(s)));
  };
  return (
    <div className="mt-5 border-t border-slate-100 pt-4" data-testid="screen-picker">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="label mb-0">{t('Screens this user can open', 'الشاشات التي يفتحها المستخدم')}</p>
          <p className="hint">{t('Hidden screens disappear from the menu and are blocked on the server.', 'الشاشات المخفية تختفي من القائمة وتُمنع في الخادم.')}</p>
        </div>
        <Switch checked={all} onChange={(v) => onChange(v ? null : SCREENS.map((s) => s.id))} label={t('All screens (incl. new ones)', 'كل الشاشات (والجديدة)')} />
      </div>
      {!all && (
        <div className="space-y-3">
          {SCREEN_GROUPS.map((g) => {
            const items = SCREENS.filter((s) => s.group === g.id);
            if (!items.length) return null;
            return (
              <div key={g.id}>
                <div className="mb-1.5 flex items-center gap-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  {t(g.en, g.ar)}
                  <button type="button" className="text-[11px] font-medium normal-case text-navy-600 hover:underline" onClick={() => onChange(SCREENS.map((s) => s.id).filter((id) => set.has(id) || items.some((i) => i.id === id)))}>{t('all', 'الكل')}</button>
                  <button type="button" data-testid={`screen-group-none-${g.id}`} className="text-[11px] font-medium normal-case text-navy-600 hover:underline" onClick={() => onChange(SCREENS.map((s) => s.id).filter((id) => set.has(id) && !items.some((i) => i.id === id)))}>{t('none', 'لا شيء')}</button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {items.map((sc) => (
                    <label key={sc.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${set.has(sc.id) ? 'border-gold-400 bg-gold-50' : 'border-slate-200'}`}>
                      <input type="checkbox" className="size-4 accent-gold-500" checked={set.has(sc.id)} onChange={() => toggle(sc.id)} data-testid={`screen-${sc.id}`} />
                      {t(sc.en, sc.ar)}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
