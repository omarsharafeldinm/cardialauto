import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Image, MessageCircle, MessageSquareText, Pencil, Plus, Trash2, User, Users } from 'lucide-react';
import type { Recipient, TestResult } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useRegions, useTest } from '../lib/hooks';
import { Badge, Button, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, ResultBox, Select, Switch, useConfirm } from '../components/ui';

interface GowaGroup { jid: string; name: string; participantCount?: number }

export function RecipientsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['recipients'], queryFn: () => api.get<Recipient[]>('/recipients') });
  const { data: regions = [] } = useRegions();
  const [editing, setEditing] = useState<Partial<Recipient> | null>(null);
  const { confirm, dialog } = useConfirm();
  const refresh = () => qc.invalidateQueries({ queryKey: ['recipients'] });
  const imgName = (k: string) => (k === 'summary' ? t('Summary', 'الملخص') : regions.find((r) => `region:${r.id}` === k)?.name ?? k);

  async function remove(r: Recipient) {
    if (!(await confirm(t(`Stop sending reports to "${r.name}" and delete it?`, `إيقاف الإرسال إلى "${r.name}" وحذفه؟`)))) return;
    try {
      await api.del(`/recipients/${r.id}`);
      toast.success(t('Recipient deleted', 'تم حذف المستلم'));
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
        icon={<MessageCircle className="size-5" />}
        title={t('Recipients', 'المستلمون')}
        description={t('WhatsApp numbers and groups that receive the reports, and which images each one gets.', 'أرقام ومجموعات واتساب التي تستلم التقارير، والصور التي يستلمها كل منها.')}
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ active: true, sendCaption: true, images: ['summary', ...regions.map((r) => `region:${r.id}`)] })} data-testid="add-recipient">{t('Add recipient', 'إضافة مستلم')}</Button>}
      />
      {data?.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((r) => (
            <RecipientCard key={r.id} r={r} imgName={imgName} onEdit={() => setEditing(r)} onDelete={() => remove(r)} />
          ))}
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={<MessageCircle />} title={t('No recipients yet', 'لا يوجد مستلمون')} description={t('Add a WhatsApp group or number to start receiving the hourly reports.', 'أضف مجموعة أو رقم واتساب لبدء استلام التقارير.')} />
        </div>
      )}
      {editing && <RecipientModal rec={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function RecipientCard({ r, imgName, onEdit, onDelete }: { r: Recipient; imgName: (k: string) => string; onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const test = useTest((withImages: boolean) => api.post<TestResult>(`/recipients/${r.id}/test`, { withImages }));
  return (
    <div className={`card flex flex-col p-5 ${r.active ? '' : 'opacity-60'}`} data-testid="recipient-card">
      <div className="flex items-start gap-3">
        <div className={`flex size-10 items-center justify-center rounded-xl ${r.kind === 'group' ? 'bg-emerald-50 text-emerald-600' : 'bg-sky-50 text-sky-600'}`}>
          {r.kind === 'group' ? <Users className="size-5" /> : <User className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-slate-900">{r.name}</div>
          <div className="truncate text-xs text-slate-400 ltr">{r.jid}</div>
        </div>
        {!r.active && <Badge>{t('Paused', 'متوقف')}</Badge>}
        <IconButton label={t('Edit', 'تعديل')} onClick={onEdit}><Pencil className="size-4" /></IconButton>
        <IconButton label={t('Delete', 'حذف')} onClick={onDelete} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {r.images.map((k) => <Badge key={k} tone={k === 'summary' ? 'gold' : 'slate'}>{imgName(k)}</Badge>)}
      </div>
      <div className="mt-auto flex gap-2 pt-4">
        <Button size="sm" loading={test.running} onClick={() => test.run(false)} icon={<MessageSquareText className="size-3.5" />}>{t('Test message', 'رسالة تجريبية')}</Button>
        <Button size="sm" loading={test.running} onClick={() => test.run(true)} icon={<Image className="size-3.5" />}>{t('Send sample images', 'إرسال صور تجريبية')}</Button>
      </div>
      <ResultBox result={test.result} className="mt-3" />
    </div>
  );
}

function RecipientModal({ rec, onClose, onSaved }: { rec: Partial<Recipient>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: regions = [] } = useRegions();
  const [form, setForm] = useState<Partial<Recipient>>(rec);
  const [busy, setBusy] = useState(false);
  const groups = useTest(() => api.get<TestResult>('/integrations/gowa/groups'));
  const list = (groups.result?.details?.groups as GowaGroup[] | undefined) ?? [];
  const images = form.images ?? [];
  const toggle = (k: string) => setForm({ ...form, images: images.includes(k) ? images.filter((x) => x !== k) : [...images, k] });

  async function save() {
    setBusy(true);
    try {
      if (rec.id) await api.put(`/recipients/${rec.id}`, form);
      else await api.post('/recipients', form);
      toast.success(t('Recipient saved', 'تم حفظ المستلم'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={rec.id ? t('Edit recipient', 'تعديل المستلم') : t('Add recipient', 'إضافة مستلم')} footer={<><Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button><Button variant="primary" loading={busy} onClick={save} data-testid="save-recipient">{t('Save', 'حفظ')}</Button></>}>
      <div className="space-y-5">
        <Field label={t('Name', 'الاسم')}><Input name="name" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('e.g. Operations group', 'مثال: مجموعة العمليات')} /></Field>
        <Field label={t('WhatsApp number or group ID', 'رقم واتساب أو معرف المجموعة')} hint={t('Number with country code (9665…), or a group ID ending in @g.us.', 'الرقم مع رمز الدولة (9665…) أو معرف مجموعة ينتهي بـ @g.us.')}>
          <Input name="jid" className="ltr" value={form.jid ?? ''} onChange={(e) => setForm({ ...form, jid: e.target.value })} placeholder="9665XXXXXXXX  /  1203…@g.us" />
        </Field>
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t('Pick a group from WhatsApp', 'اختر مجموعة من واتساب')}</span>
            <Button size="sm" loading={groups.running} onClick={() => groups.run()} icon={<Users className="size-3.5" />}>{t('Load groups', 'تحميل المجموعات')}</Button>
          </div>
          {groups.result && !groups.result.ok && <ResultBox result={groups.result} className="mt-3" />}
          {list.length > 0 && (
            <Select className="mt-3" value={list.some((g) => g.jid === form.jid) ? form.jid : ''} onChange={(e) => { const g = list.find((x) => x.jid === e.target.value); if (g) setForm({ ...form, jid: g.jid, name: form.name || g.name }); }}>
              <option value="">{t(`— ${list.length} groups —`, `— ${list.length} مجموعة —`)}</option>
              {list.map((g) => <option key={g.jid} value={g.jid}>{g.name}{g.participantCount ? ` (${g.participantCount})` : ''}</option>)}
            </Select>
          )}
        </div>
        <div>
          <p className="label">{t('Images to send', 'الصور المرسلة')}</p>
          <div className="grid grid-cols-2 gap-2">
            {['summary', ...regions.map((r) => `region:${r.id}`)].map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                <input type="checkbox" className="size-4 accent-gold-500" checked={images.includes(k)} onChange={() => toggle(k)} />
                {k === 'summary' ? t('Summary', 'الملخص') : regions.find((r) => `region:${r.id}` === k)?.name}
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <Switch checked={form.sendCaption ?? true} onChange={(v) => setForm({ ...form, sendCaption: v })} label={t('Send captions', 'إرسال التعليقات')} />
          <Switch checked={form.active ?? true} onChange={(v) => setForm({ ...form, active: v })} label={t('Active', 'نشط')} description={t('Paused recipients get nothing.', 'المستلم المتوقف لا يستلم شيئاً.')} />
        </div>
      </div>
    </Modal>
  );
}
