import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Eye, FileImage, Play, RotateCw, Search, Send, Table2 } from 'lucide-react';
import type { Delivery, Recipient, ReportData, ReportRun } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Switch, Tabs } from '../components/ui';
import { RunStatusBadge, TriggerLabel } from '../components/common';

type RunDetail = ReportRun & { data: ReportData | null; deliveries: Delivery[] };

export function ReportsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'history' | 'data'>('history');
  const [generateOpen, setGenerateOpen] = useState(false);
  return (
    <div>
      <PageHeader
        icon={<FileImage className="size-5" />}
        title={t('Reports', 'التقارير')}
        description={t('Every generated report, what was sent to whom, and today’s live numbers.', 'كل التقارير المولدة، وما أُرسل ولمن، وأرقام اليوم المباشرة.')}
        actions={
          <Button variant="primary" icon={<Play className="size-4 rtl:-scale-x-100" />} onClick={() => setGenerateOpen(true)} data-testid="open-generate">
            {t('Generate / send', 'توليد / إرسال')}
          </Button>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'history', label: t('History', 'السجل'), icon: <FileImage className="size-4" /> },
          { id: 'data', label: t('Live numbers', 'الأرقام المباشرة'), icon: <Table2 className="size-4" /> },
        ]}
      />
      {tab === 'history' ? <RunsTable /> : <LiveData />}
      <GenerateModal open={generateOpen} onClose={() => setGenerateOpen(false)} />
    </div>
  );
}

function RunsTable() {
  const { t, fmtDateTime } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ['runs'], queryFn: () => api.get<ReportRun[]>('/reports/runs?limit=200'), refetchInterval: 30_000 });
  const [openId, setOpenId] = useState<number | null>(null);
  if (isLoading) return <Loading />;
  return (
    <div className="card overflow-hidden">
      {data?.length ? (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">{t('Report time', 'وقت التقرير')}</th>
                <th className="th">{t('Trigger', 'المصدر')}</th>
                <th className="th">{t('Status', 'الحالة')}</th>
                <th className="th">{t('At branch / Completed / Rejected', 'في الفرع / المنجز / المرفوض')}</th>
                <th className="th">{t('Deliveries', 'الإرسال')}</th>
                <th className="th">{t('Template', 'القالب')}</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="td font-medium tabular-nums">
                    {r.slot.slice(0, 10)} <span className="text-navy-900">{r.slot.slice(11, 16)}</span>
                    <div className="text-xs font-normal text-slate-400">{fmtDateTime(r.createdAt)}</div>
                  </td>
                  <td className="td text-slate-600"><TriggerLabel trigger={r.trigger} /></td>
                  <td className="td"><RunStatusBadge status={r.status} />{r.error && <div className="mt-1 max-w-64 truncate text-xs text-red-600" title={r.error}>{r.error}</div>}</td>
                  <td className="td tabular-nums">
                    {r.totals ? (
                      <span className="ltr inline-block">
                        <b className="text-sky-600">{r.totals.atBranch}</b> · <b className="text-emerald-600">{r.totals.completed}</b> · <b className="text-red-600">{r.totals.rejected}</b>
                      </span>
                    ) : '—'}
                  </td>
                  <td className="td text-xs">
                    {r.deliveriesSent > 0 && <Badge tone="green">{r.deliveriesSent} ✓</Badge>} {r.deliveriesFailed > 0 && <Badge tone="red">{r.deliveriesFailed} ✗</Badge>}
                    {!r.deliveriesSent && !r.deliveriesFailed && <span className="text-slate-400">—</span>}
                  </td>
                  <td className="td text-xs text-slate-500">{r.templateId}</td>
                  <td className="td text-end">
                    <IconButton label={t('Open', 'فتح')} onClick={() => setOpenId(r.id)} data-testid={`open-run-${r.id}`}>
                      <Eye className="size-4" />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={<FileImage />} title={t('No reports yet', 'لا توجد تقارير بعد')} description={t('Use “Generate / send” to create the first one.', 'استخدم "توليد / إرسال" لإنشاء أول تقرير.')} />
      )}
      {openId !== null && <RunModal id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function RunModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { t, fmtDateTime } = useI18n();
  const qc = useQueryClient();
  const { data: run, refetch } = useQuery({ queryKey: ['run', id], queryFn: () => api.get<RunDetail>(`/reports/runs/${id}`) });
  const [resending, setResending] = useState(false);

  async function resend() {
    setResending(true);
    try {
      await api.post(`/reports/runs/${id}/resend`, {});
      toast.success(t('Sent again', 'أُعيد الإرسال'));
      await refetch();
      qc.invalidateQueries({ queryKey: ['runs'] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setResending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={run ? `${t('Report', 'تقرير')} ${run.slot.slice(0, 10)} ${run.slot.slice(11, 16)}` : t('Report', 'تقرير')}
      footer={
        run && (
          <>
            <Button onClick={onClose}>{t('Close', 'إغلاق')}</Button>
            <Button variant="primary" loading={resending} onClick={resend} icon={<RotateCw className="size-4" />} disabled={!run.imageKeys.length}>
              {t('Send again to all recipients', 'إعادة الإرسال لكل المستلمين')}
            </Button>
          </>
        )
      }
    >
      {!run ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <RunStatusBadge status={run.status} />
            <span className="text-slate-500"><TriggerLabel trigger={run.trigger} /> · {fmtDateTime(run.createdAt)}</span>
            {run.error && <span className="text-red-600">{run.error}</span>}
          </div>
          {run.imageKeys.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {run.imageKeys.map((key) => {
                const src = `/api/reports/runs/${run.id}/images/${key.replace(':', '-')}.png`;
                return (
                  <figure key={key} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <img src={src} alt={key} className="w-full" loading="lazy" />
                    <figcaption className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                      {key === 'summary' ? t('Summary', 'الملخص') : run.data?.regions.find((r) => `region:${r.id}` === key)?.name ?? key}
                      <a href={src} download={`${run.slot.slice(0, 16).replace(/[:T]/g, '-')}-${key.replace(':', '-')}.png`} className="inline-flex items-center gap-1 font-medium text-gold-600 hover:underline">
                        <Download className="size-3.5" /> PNG
                      </a>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          ) : (
            <EmptyState title={t('No images stored for this run', 'لا توجد صور لهذا التقرير')} />
          )}
          {run.deliveries.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold">{t('Deliveries', 'الإرسال')}</h4>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="th">{t('Recipient', 'المستلم')}</th>
                      <th className="th">{t('Image', 'الصورة')}</th>
                      <th className="th">{t('Status', 'الحالة')}</th>
                      <th className="th">{t('Attempts', 'المحاولات')}</th>
                      <th className="th">{t('Sent at', 'وقت الإرسال')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {run.deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="td">{d.recipientName}<div className="text-xs text-slate-400 ltr">{d.jid}</div></td>
                        <td className="td text-xs">{d.imageKey}</td>
                        <td className="td">
                          <Badge tone={d.status === 'sent' ? 'green' : d.status === 'failed' ? 'red' : 'slate'}>{d.status}</Badge>
                          {d.error && <div className="mt-1 text-xs text-red-600">{d.error}</div>}
                        </td>
                        <td className="td tabular-nums">{d.attempts}</td>
                        <td className="td text-xs">{fmtDateTime(d.sentAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function GenerateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: recipients } = useQuery({ queryKey: ['recipients'], queryFn: () => api.get<Recipient[]>('/recipients'), enabled: open });
  const [slot, setSlot] = useState('');
  const [send, setSend] = useState(false);
  const [source, setSource] = useState<'live' | 'sample'>('live');
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      const run = await api.post<ReportRun>('/reports/run', { slot: slot || undefined, send, source, recipientIds: selected });
      if (run.status === 'failed') toast.error(run.error || t('Failed', 'فشل'));
      else toast.success(send ? t('Report generated and sent', 'تم توليد التقرير وإرساله') : t('Report generated', 'تم توليد التقرير'));
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const active = (recipients ?? []).filter((r) => r.active);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Generate a report', 'توليد تقرير')}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={busy} onClick={go} icon={send ? <Send className="size-4 rtl:-scale-x-100" /> : <Play className="size-4 rtl:-scale-x-100" />} data-testid="generate-submit">
            {send ? t('Generate and send', 'توليد وإرسال') : t('Generate only', 'توليد فقط')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Report time', 'وقت التقرير')} hint={t('Empty = the current hour', 'فارغ = الساعة الحالية')}>
            <Input type="time" value={slot} onChange={(e) => setSlot(e.target.value)} data-testid="generate-slot" />
          </Field>
          <Field label={t('Data', 'البيانات')}>
            <Select value={source} onChange={(e) => setSource(e.target.value as 'live' | 'sample')}>
              <option value="live">{t('Live OTO data', 'بيانات OTO المباشرة')}</option>
              <option value="sample">{t('Sample data (for testing)', 'بيانات تجريبية')}</option>
            </Select>
          </Field>
        </div>
        <Switch checked={send} onChange={setSend} label={t('Send to WhatsApp', 'إرسال إلى واتساب')} description={t('Otherwise the images are only generated and stored.', 'وإلا تُولد الصور وتُحفظ فقط.')} />
        {send && (
          <div>
            <p className="label">{t('Recipients', 'المستلمون')}</p>
            <p className="hint mb-2">{t('None selected = all active recipients.', 'بدون اختيار = كل المستلمين النشطين.')}</p>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {active.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <input type="checkbox" className="size-4 accent-gold-500" checked={selected.includes(r.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))} />
                  <span className="font-medium">{r.name}</span>
                  <span className="ms-auto text-xs text-slate-400 ltr">{r.jid.split('@')[0]}</span>
                </label>
              ))}
              {!active.length && <p className="p-2 text-sm text-slate-500">{t('No active recipients yet.', 'لا يوجد مستلمون نشطون.')}</p>}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

interface DrillEvent { orderId: string; status: string; branchCode: string | null; at: string; source: string; description?: string }

function LiveData() {
  const { t } = useI18n();
  const [slot, setSlot] = useState('');
  const [q, setQ] = useState('');
  const [drill, setDrill] = useState<{ code: string; name: string } | null>(null);
  const { data, isLoading, refetch, isFetching } = useQuery({ queryKey: ['report-data', slot], queryFn: () => api.get<ReportData>(`/reports/data?slot=${encodeURIComponent(slot)}`) });

  if (isLoading || !data) return <Loading />;
  const query = q.trim().toLowerCase();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('As of', 'حتى الساعة')}>
          <Input type="time" value={slot} onChange={(e) => setSlot(e.target.value)} className="w-36" />
        </Field>
        <Field label={t('Search', 'بحث')} className="min-w-52 flex-1">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Branch, code or supervisor', 'فرع أو رمز أو مشرف')} />
          </div>
        </Field>
        <Button onClick={() => refetch()} loading={isFetching} icon={<RotateCw className="size-4" />}>{t('Refresh', 'تحديث')}</Button>
      </div>
      <p className="text-sm text-slate-500">
        {t(`Completed since ${data.completedStart}, rejected since ${data.rejectedStart}, until ${data.time}. Click a branch to see the counted orders.`, `المنجز منذ ${data.completedStart} والمرفوض منذ ${data.rejectedStart} حتى ${data.time}. اضغط على فرع لعرض الطلبات المحسوبة.`)}
      </p>
      {data.regions.map((r) => {
        const rows = r.rows.filter((b) => !query || `${b.name} ${b.code} ${b.supervisor}`.toLowerCase().includes(query));
        if (query && !rows.length) return null;
        return (
          <Card key={r.id} title={r.name} actions={<span className="text-sm tabular-nums ltr"><b className="text-sky-600">{r.totals.atBranch}</b> · <b className="text-emerald-600">{r.totals.completed}</b> · <b className="text-red-600">{r.totals.rejected}</b></span>}>
            {rows.length ? (
              <div className="-m-5 overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="th">{t('Branch', 'الفرع')}</th>
                      <th className="th">{t('Supervisor', 'المشرف')}</th>
                      <th className="th text-center">{t('At branch', 'في الفرع')}</th>
                      <th className="th text-center">{t('Completed', 'المنجز')}</th>
                      <th className="th text-center">{t('Rejected', 'المرفوض')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((b) => (
                      <tr key={b.code} className="cursor-pointer hover:bg-gold-50/40" onClick={() => setDrill({ code: b.code, name: b.name })}>
                        <td className="td"><span className="font-medium">{b.name}</span> <span className="text-xs text-slate-400">#{b.code}</span></td>
                        <td className="td text-slate-600">{b.supervisor}</td>
                        <td className="td text-center font-semibold text-sky-600 tabular-nums">{b.atBranch || ''}</td>
                        <td className="td text-center font-semibold text-emerald-600 tabular-nums">{b.completed || ''}</td>
                        <td className="td text-center font-semibold text-red-600 tabular-nums">{b.rejected || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-500">{t('No activity yet', 'لا توجد حركة')}</p>
            )}
          </Card>
        );
      })}
      {drill && <DrillModal code={drill.code} name={drill.name} slot={slot} onClose={() => setDrill(null)} />}
    </div>
  );
}

function DrillModal({ code, name, slot, onClose }: { code: string; name: string; slot: string; onClose: () => void }) {
  const { t, fmtDateTime } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ['drill', code, slot], queryFn: () => api.get<DrillEvent[]>(`/reports/drilldown?code=${encodeURIComponent(code)}&slot=${encodeURIComponent(slot)}`) });
  return (
    <Modal open onClose={onClose} size="lg" title={`${name} #${code}`}>
      {isLoading ? <Loading /> : data?.length ? (
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">{t('Order', 'الطلب')}</th>
              <th className="th">{t('Status', 'الحالة')}</th>
              <th className="th">{t('Time', 'الوقت')}</th>
              <th className="th">{t('Source', 'المصدر')}</th>
            </tr>
          </thead>
          <tbody>
            {[...data].reverse().map((e, i) => (
              <tr key={i}>
                <td className="td font-mono text-xs ltr">{e.orderId}</td>
                <td className="td"><Badge tone={e.status === 'branchAssigned' ? 'blue' : e.status === 'notAvailableBR' ? 'red' : 'green'}>{e.status}</Badge></td>
                <td className="td text-xs">{fmtDateTime(e.at)}</td>
                <td className="td text-xs text-slate-500">{e.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <EmptyState title={t('No orders in this window', 'لا توجد طلبات في هذه الفترة')} />}
    </Modal>
  );
}
