import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Building2, CloudDownload, Download, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import type { Branch, TestResult } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useIsAdmin, useRegions, useSupervisors } from '../lib/hooks';
import { Badge, Button, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Switch, useConfirm } from '../components/ui';

const ARABIC = /[؀-ۿ]/;
type Filter = 'all' | 'unassigned' | 'inactive' | 'notInOto' | 'noArabic';

export function BranchesPage() {
  const { t } = useI18n();
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const { data: branches, isLoading } = useQuery({ queryKey: ['branches'], queryFn: () => api.get<Branch[]>('/branches') });
  const { data: regions = [] } = useRegions();
  const { data: supervisors = [] } = useSupervisors();
  const { confirm, dialog } = useConfirm();
  const [q, setQ] = useState('');
  const [region, setRegion] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Partial<Branch> | null>(null);
  const [syncing, setSyncing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const regionName = (id: number | null) => regions.find((r) => r.id === id)?.name ?? '';
  const supName = (id: number | null) => supervisors.find((s) => s.id === id)?.name ?? '';
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['branches'] });
    qc.invalidateQueries({ queryKey: ['regions'] });
    qc.invalidateQueries({ queryKey: ['supervisors'] });
  };

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return (branches ?? []).filter((b) => {
      if (region === 'none' ? b.regionId !== null : region && String(b.regionId) !== region) return false;
      if (filter === 'unassigned' && b.regionId !== null) return false;
      if (filter === 'inactive' && b.active) return false;
      if (filter === 'notInOto' && b.inOto) return false;
      if (filter === 'noArabic' && ARABIC.test(b.name)) return false;
      if (!query) return true;
      return `${b.code} ${b.name} ${b.nameEn} ${b.otoName} ${supName(b.supervisorId)} ${b.city}`.toLowerCase().includes(query);
    });
  }, [branches, q, region, filter, supervisors]); // eslint-disable-line react-hooks/exhaustive-deps

  async function syncOto() {
    setSyncing(true);
    try {
      const r = await api.post<TestResult>('/integrations/oto/sync-branches', {});
      r.ok ? toast.success(r.message) : toast.error(r.message);
      refresh();
    } finally {
      setSyncing(false);
    }
  }

  async function importCsv(file: File) {
    try {
      const r = await api.post<{ created: number; updated: number; errors: string[] }>('/branches/import', { csv: await file.text() });
      toast.success(t(`Imported: ${r.created} new, ${r.updated} updated`, `تم الاستيراد: ${r.created} جديد و${r.updated} محدث`));
      if (r.errors.length) toast.warning(r.errors.slice(0, 5).join('\n'));
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function bulk(patch: Record<string, unknown>) {
    try {
      const r = await api.post<{ updated: number }>('/branches/bulk', { codes: selected, patch });
      toast.success(t(`${r.updated} branches updated`, `تم تحديث ${r.updated} فرع`));
      setSelected([]);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function remove(b: Branch) {
    if (!(await confirm(t(`Delete branch ${b.code} "${b.name}"?`, `حذف الفرع ${b.code} "${b.name}"؟`)))) return;
    try {
      await api.del(`/branches/${encodeURIComponent(b.code)}`);
      toast.success(t('Branch deleted', 'تم حذف الفرع'));
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  if (isLoading) return <Loading />;
  const all = branches ?? [];
  const counts: Record<Filter, number> = {
    all: all.length,
    unassigned: all.filter((b) => b.regionId === null).length,
    inactive: all.filter((b) => !b.active).length,
    notInOto: all.filter((b) => !b.inOto).length,
    noArabic: all.filter((b) => !ARABIC.test(b.name)).length,
  };
  const allSelected = rows.length > 0 && rows.every((b) => selected.includes(b.code));

  return (
    <div>
      {dialog}
      <PageHeader
        icon={<Building2 className="size-5" />}
        title={t('Branches', 'الفروع')}
        description={t('Branch names shown in the reports, their region and supervisor. The OTO code links each branch to its orders.', 'أسماء الفروع في التقارير وإقليمها ومشرفها. رمز OTO يربط الفرع بطلباته.')}
        actions={
          <>
            {isAdmin && <Button onClick={syncOto} loading={syncing} icon={<CloudDownload className="size-4" />} data-testid="sync-branches">{t('Sync from OTO', 'مزامنة من OTO')}</Button>}
            <a href="/api/branches/export.csv" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50">
              <Download className="size-4" /> CSV
            </a>
            <Button onClick={() => fileRef.current?.click()} icon={<Upload className="size-4" />}>{t('Import', 'استيراد')}</Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f); e.target.value = ''; }} />
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ active: true, regionId: null, supervisorId: null })} data-testid="add-branch">{t('Add branch', 'إضافة فرع')}</Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {([['all', 'All', 'الكل'], ['unassigned', 'No region', 'بدون إقليم'], ['noArabic', 'No Arabic name', 'بدون اسم عربي'], ['notInOto', 'Not in OTO', 'غير موجود في OTO'], ['inactive', 'Inactive', 'غير نشط']] as [Filter, string, string][]).map(([id, en, ar]) => (
          <button key={id} type="button" onClick={() => setFilter(id)} className={`rounded-full px-3 py-1 text-sm font-medium transition ${filter === id ? 'bg-navy-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>
            {t(en, ar)} <span className="opacity-60">{counts[id]}</span>
          </button>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search code, name, supervisor…', 'ابحث بالرمز أو الاسم أو المشرف…')} data-testid="branch-search" />
          </div>
          <Select value={region} onChange={(e) => setRegion(e.target.value)} className="w-48">
            <option value="">{t('All regions', 'كل الأقاليم')}</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          {selected.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gold-50 px-3 py-1.5 text-sm">
              <span className="font-medium text-gold-700">{t(`${selected.length} selected`, `${selected.length} محدد`)}</span>
              <Select className="h-8 w-40 py-0 text-xs" value="" onChange={(e) => e.target.value && bulk({ regionId: e.target.value === 'null' ? null : Number(e.target.value) })}>
                <option value="">{t('Set region…', 'تعيين إقليم…')}</option>
                {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                <option value="null">{t('— none —', '— بدون —')}</option>
              </Select>
              <Select className="h-8 w-40 py-0 text-xs" value="" onChange={(e) => e.target.value && bulk({ supervisorId: e.target.value === 'null' ? null : Number(e.target.value) })}>
                <option value="">{t('Set supervisor…', 'تعيين مشرف…')}</option>
                {supervisors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="null">{t('— none —', '— بدون —')}</option>
              </Select>
              <Button size="sm" onClick={() => bulk({ active: true })}>{t('Activate', 'تفعيل')}</Button>
              <Button size="sm" onClick={() => bulk({ active: false })}>{t('Deactivate', 'تعطيل')}</Button>
            </div>
          )}
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th w-10"><input type="checkbox" aria-label={t('Select all', 'تحديد الكل')} className="size-4 accent-gold-500" checked={allSelected} onChange={(e) => setSelected(e.target.checked ? rows.map((b) => b.code) : [])} /></th>
                  <th className="th">{t('Code', 'الرمز')}</th>
                  <th className="th">{t('Name in report', 'الاسم في التقرير')}</th>
                  <th className="th">{t('Region', 'الإقليم')}</th>
                  <th className="th">{t('Supervisor', 'المشرف')}</th>
                  <th className="th">OTO</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.code} className={`hover:bg-slate-50/70 ${b.active ? '' : 'opacity-55'}`}>
                    <td className="td"><input type="checkbox" aria-label={b.code} className="size-4 accent-gold-500" checked={selected.includes(b.code)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, b.code] : s.filter((x) => x !== b.code)))} /></td>
                    <td className="td font-mono text-xs">{b.code}</td>
                    <td className="td">
                      <div className="font-medium">{b.name}</div>
                      {b.nameEn && b.nameEn !== b.name && <div className="text-xs text-slate-400">{b.nameEn}</div>}
                    </td>
                    <td className="td">{b.regionId ? regionName(b.regionId) : <Badge tone="amber">{t('No region', 'بدون إقليم')}</Badge>}</td>
                    <td className="td text-slate-600">{supName(b.supervisorId) || '—'}</td>
                    <td className="td">{b.inOto ? <Badge tone="green" className="max-w-48 truncate">{b.otoName || '✓'}</Badge> : <Badge>{t('Not synced', 'غير متزامن')}</Badge>}</td>
                    <td className="td whitespace-nowrap text-end">
                      <IconButton label={t('Edit', 'تعديل')} onClick={() => setEditing(b)}><Pencil className="size-4" /></IconButton>
                      <IconButton label={t('Delete', 'حذف')} onClick={() => remove(b)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<Building2 />} title={t('No branches match', 'لا توجد فروع مطابقة')} />
        )}
        <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{t(`${rows.length} of ${all.length} branches`, `${rows.length} من ${all.length} فرع`)}</div>
      </div>
      {editing && <BranchModal branch={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function BranchModal({ branch, onClose, onSaved }: { branch: Partial<Branch>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: regions = [] } = useRegions();
  const { data: supervisors = [] } = useSupervisors();
  const isNew = !branch.code;
  const [form, setForm] = useState<Partial<Branch>>(branch);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Branch>(k: K, v: Branch[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setBusy(true);
    try {
      if (isNew) await api.post('/branches', form);
      else await api.put(`/branches/${encodeURIComponent(branch.code!)}`, form);
      toast.success(t('Branch saved', 'تم حفظ الفرع'));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const sups = supervisors.filter((s) => !form.regionId || s.regionId === form.regionId || s.id === form.supervisorId);
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? t('Add branch', 'إضافة فرع') : `${t('Edit branch', 'تعديل الفرع')} ${branch.code}`}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={busy} onClick={save} data-testid="save-branch">{t('Save', 'حفظ')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('OTO branch code', 'رمز الفرع في OTO')} hint={t('Leading zeros do not matter (0144 = 144).', 'الأصفار في البداية لا تهم (0144 = 144).')}>
          <Input className="ltr" value={form.code ?? ''} onChange={(e) => set('code', e.target.value)} name="code" />
        </Field>
        <Field label={t('City', 'المدينة')}>
          <Input value={form.city ?? ''} onChange={(e) => set('city', e.target.value)} />
        </Field>
        <Field label={t('Name in the report (Arabic)', 'الاسم في التقرير')}>
          <Input value={form.name ?? ''} onChange={(e) => set('name', e.target.value)} name="name" />
        </Field>
        <Field label={t('English name', 'الاسم بالإنجليزية')}>
          <Input className="ltr" value={form.nameEn ?? ''} onChange={(e) => set('nameEn', e.target.value)} />
        </Field>
        <Field label={t('Region', 'الإقليم')}>
          <Select value={form.regionId ?? ''} onChange={(e) => set('regionId', e.target.value ? Number(e.target.value) : null)} name="region">
            <option value="">{t('— none (not in report) —', '— بدون (خارج التقرير) —')}</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label={t('Supervisor', 'المشرف')}>
          <Select value={form.supervisorId ?? ''} onChange={(e) => set('supervisorId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('— none —', '— بدون —')}</option>
            {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label={t('Order in region', 'الترتيب داخل الإقليم')}>
          <Input type="number" value={form.sortOrder ?? 0} onChange={(e) => set('sortOrder', Number(e.target.value))} />
        </Field>
        <div className="flex items-end pb-2">
          <Switch checked={form.active ?? true} onChange={(v) => set('active', v)} label={t('Active (shown in reports)', 'نشط (يظهر في التقارير)')} />
        </div>
      </div>
    </Modal>
  );
}
