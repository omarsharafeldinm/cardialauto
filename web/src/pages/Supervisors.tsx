import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2, UserSquare2 } from 'lucide-react';
import type { Branch, Supervisor } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useRegions, useSupervisors } from '../lib/hooks';
import { Badge, Button, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Switch, Textarea, useConfirm } from '../components/ui';

export function SupervisorsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useSupervisors();
  const { data: regions = [] } = useRegions();
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: () => api.get<Branch[]>('/branches') });
  const [editing, setEditing] = useState<Partial<Supervisor> | null>(null);
  const { confirm, dialog } = useConfirm();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['supervisors'] });
    qc.invalidateQueries({ queryKey: ['branches'] });
  };

  async function remove(s: Supervisor) {
    if (!(await confirm(t(`Delete supervisor "${s.name}"? Their branches will have no supervisor.`, `حذف المشرف "${s.name}"؟ ستبقى فروعه بدون مشرف.`)))) return;
    try {
      await api.del(`/supervisors/${s.id}`);
      toast.success(t('Supervisor deleted', 'تم حذف المشرف'));
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  if (isLoading) return <Loading />;
  const byRegion = [...regions.map((r) => ({ id: r.id as number | null, name: r.name })), { id: null, name: t('No region', 'بدون إقليم') }]
    .map((r) => ({ ...r, items: (data ?? []).filter((s) => s.regionId === r.id) }))
    .filter((g) => g.items.length);

  return (
    <div>
      {dialog}
      <PageHeader
        icon={<UserSquare2 className="size-5" />}
        title={t('Supervisors', 'المشرفون')}
        description={t('Supervisor names appear next to their branches in the region reports.', 'تظهر أسماء المشرفين بجانب فروعهم في تقارير الأقاليم.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ active: true, regionId: null })} data-testid="add-supervisor">{t('Add supervisor', 'إضافة مشرف')}</Button>}
      />
      {byRegion.length ? (
        <div className="space-y-6">
          {byRegion.map((g) => (
            <div key={String(g.id)} className="card overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-sm font-semibold text-navy-900">{g.name} <span className="font-normal text-slate-400">· {g.items.length}</span></div>
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th">{t('Name', 'الاسم')}</th>
                    <th className="th">{t('Phone', 'الجوال')}</th>
                    <th className="th">{t('Branches', 'الفروع')}</th>
                    <th className="th">{t('Status', 'الحالة')}</th>
                    <th className="th" />
                  </tr>
                </thead>
                <tbody>
                  {g.items.map((s) => {
                    const n = branches.filter((b) => b.supervisorId === s.id).length;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="td font-medium">{s.name}{s.notes && <div className="text-xs font-normal text-slate-400">{s.notes}</div>}</td>
                        <td className="td text-slate-600 ltr">{s.phone || '—'}</td>
                        <td className="td tabular-nums">{n}</td>
                        <td className="td">{s.active ? <Badge tone="green">{t('Active', 'نشط')}</Badge> : <Badge>{t('Inactive', 'غير نشط')}</Badge>}</td>
                        <td className="td text-end whitespace-nowrap">
                          <IconButton label={t('Edit', 'تعديل')} onClick={() => setEditing(s)}><Pencil className="size-4" /></IconButton>
                          <IconButton label={t('Delete', 'حذف')} onClick={() => remove(s)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <div className="card"><EmptyState icon={<UserSquare2 />} title={t('No supervisors yet', 'لا يوجد مشرفون')} /></div>
      )}
      {editing && <SupervisorModal sup={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function SupervisorModal({ sup, onClose, onSaved }: { sup: Partial<Supervisor>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: regions = [] } = useRegions();
  const [form, setForm] = useState(sup);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (sup.id) await api.put(`/supervisors/${sup.id}`, form);
      else await api.post('/supervisors', form);
      toast.success(t('Supervisor saved', 'تم حفظ المشرف'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={sup.id ? t('Edit supervisor', 'تعديل المشرف') : t('Add supervisor', 'إضافة مشرف')} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" loading={busy} onClick={save} data-testid="save-supervisor">{t('Save', 'حفظ')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Name', 'الاسم')} className="sm:col-span-2"><Input name="name" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label={t('Phone', 'الجوال')}><Input className="ltr" value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9665…" /></Field>
        <Field label={t('Region', 'الإقليم')}>
          <Select value={form.regionId ?? ''} onChange={(e) => setForm({ ...form, regionId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t('— none —', '— بدون —')}</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label={t('Notes', 'ملاحظات')} className="sm:col-span-2"><Textarea rows={2} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <Switch checked={form.active ?? true} onChange={(v) => setForm({ ...form, active: v })} label={t('Active', 'نشط')} />
      </div>
    </Modal>
  );
}
