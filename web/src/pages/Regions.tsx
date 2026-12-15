import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Map, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Branch, Region } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useRegions } from '../lib/hooks';
import { Button, Card, Field, IconButton, Input, Loading, Modal, PageHeader, useConfirm } from '../components/ui';
import { RegionOrder } from '../components/Sequence';

export function RegionsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: regions, isLoading } = useRegions();
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: () => api.get<Branch[]>('/branches') });
  const [editing, setEditing] = useState<Partial<Region> | null>(null);
  const { confirm, dialog } = useConfirm();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['regions'] });
    qc.invalidateQueries({ queryKey: ['branches'] });
  };

  async function remove(r: Region) {
    if (!(await confirm(t(`Delete region "${r.name}"? Its branches will be left without a region and excluded from reports.`, `حذف الإقليم "${r.name}"؟ ستبقى فروعه بدون إقليم ولن تظهر في التقارير.`)))) return;
    try {
      await api.del(`/regions/${r.id}`);
      toast.success(t('Region deleted', 'تم حذف الإقليم'));
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  if (isLoading) return <Loading />;
  return (
    <div>
      {dialog}
      <PageHeader
        icon={<Map className="size-5" />}
        title={t('Regions', 'الأقاليم')}
        description={t('Each region gets its own report image. Their order here is the order they are sent.', 'لكل إقليم صورة تقرير خاصة. ترتيبها هنا هو ترتيب إرسالها.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ color: '#1d213b' })} data-testid="add-region">{t('Add region', 'إضافة إقليم')}</Button>}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('Send order', 'ترتيب الإرسال')} description={t('Drag, or use the arrows. Saved instantly.', 'اسحب أو استخدم الأسهم. يُحفظ فوراً.')}>
          <RegionOrder />
        </Card>
        <Card title={t('Details', 'التفاصيل')}>
          <ul className="divide-y divide-slate-100">
            {(regions ?? []).map((r) => {
              const n = branches.filter((b) => b.regionId === r.id).length;
              return (
                <li key={r.id} className="flex items-center gap-3 py-2.5">
                  <span className="size-4 rounded-md" style={{ background: r.color }} />
                  <div className="flex-1">
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-slate-400">{r.nameEn} · {t(`${n} branches`, `${n} فرع`)}</div>
                  </div>
                  <IconButton label={t('Edit', 'تعديل')} onClick={() => setEditing(r)}><Pencil className="size-4" /></IconButton>
                  <IconButton label={t('Delete', 'حذف')} onClick={() => remove(r)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      {editing && <RegionModal region={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function RegionModal({ region, onClose, onSaved }: { region: Partial<Region>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState(region);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (region.id) await api.put(`/regions/${region.id}`, form);
      else await api.post('/regions', form);
      toast.success(t('Region saved', 'تم حفظ الإقليم'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} size="sm" title={region.id ? t('Edit region', 'تعديل الإقليم') : t('Add region', 'إضافة إقليم')} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" loading={busy} onClick={save} data-testid="save-region">{t('Save', 'حفظ')}</Button></>}>
      <div className="space-y-4">
        <Field label={t('Name (shown in report)', 'الاسم (في التقرير)')}><Input name="name" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label={t('English name', 'الاسم بالإنجليزية')}><Input className="ltr" value={form.nameEn ?? ''} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} /></Field>
        <Field label={t('Colour', 'اللون')}><input type="color" value={form.color ?? '#1d213b'} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 w-20 cursor-pointer rounded-lg border border-slate-200 p-1" /></Field>
      </div>
    </Modal>
  );
}
