import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowUpRight, CalendarClock, CheckCircle2, Circle, Clock, LayoutDashboard, PackageCheck, PackageX, RefreshCw, Send, Store } from 'lucide-react';
import type { ActivityEntry, ReportData, ReportRun, TestResult } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useIsAdmin } from '../lib/hooks';
import { Button, Card, EmptyState, Loading, PageHeader, Stat } from '../components/ui';
import { ActivityList, RunStatusBadge, StatusDot, TriggerLabel } from '../components/common';
import { useState } from 'react';

interface Dashboard {
  now: string;
  today: ReportData;
  scheduler: { running: boolean; nextReportAt: string | null; lastReconcileAt: string | null; lastReconcileError: string | null; reconciling: boolean };
  schedule: { enabled: boolean; from: string; to: string; every: number };
  oto: { configured: boolean; lastSyncAt: string | null; lastError: string | null; store: { orders: number; events: number } };
  gowa: { ok: boolean; message: string; jid?: string };
  counts: { regions: number; supervisors: number; branches: number; activeBranches: number; unassignedBranches: number; recipients: number };
  recentRuns: ReportRun[];
  recentActivity: ActivityEntry[];
}

export function DashboardPage() {
  const { t, fmtDateTime, fmtNumber } = useI18n();
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const { data, isLoading, refetch, isFetching } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);

  async function sync() {
    setSyncing(true);
    try {
      const r = await api.post<TestResult>('/integrations/oto/reconcile', {});
      r.ok ? toast.success(r.message) : toast.error(r.message);
      await refetch();
    } finally {
      setSyncing(false);
    }
  }
  async function sendNow() {
    setSending(true);
    try {
      const run = await api.post<ReportRun>('/reports/run', { send: true });
      if (run.status === 'failed') toast.error(run.error || t('Report failed', 'فشل التقرير'));
      else toast.success(t(`Report ${run.slot.slice(11, 16)} ${run.status}`, `تقرير ${run.slot.slice(11, 16)}: ${run.status === 'sent' ? 'أُرسل' : run.status}`));
      qc.invalidateQueries({ queryKey: ['runs'] });
      await refetch();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSending(false);
    }
  }

  if (isLoading || !data) return <Loading />;
  const d = data.today;
  const steps = [
    { done: data.oto.configured, en: 'Connect OTO (API refresh token)', ar: 'ربط OTO (رمز التحديث)', to: '/settings?tab=oto' },
    { done: data.gowa.ok, en: 'Connect WhatsApp through GOWA', ar: 'ربط واتساب عبر GOWA', to: '/settings?tab=whatsapp' },
    { done: data.counts.recipients > 0, en: 'Add a recipient (number or group)', ar: 'إضافة مستلم (رقم أو مجموعة)', to: '/recipients' },
    { done: data.schedule.enabled, en: 'Turn on the hourly schedule', ar: 'تفعيل الجدولة كل ساعة', to: '/schedule' },
  ];
  const pending = steps.filter((s) => !s.done);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LayoutDashboard className="size-5" />}
        title={t('Dashboard', 'لوحة التحكم')}
        description={t(`Today until ${d.time} · completed since ${d.completedStart}, rejected since ${d.rejectedStart}`, `اليوم حتى ${d.time} · المنجز منذ ${d.completedStart} والمرفوض منذ ${d.rejectedStart}`)}
        actions={
          <>
            <Button onClick={sync} loading={syncing} icon={<RefreshCw className="size-4" />} data-testid="sync-now">
              {t('Sync OTO now', 'مزامنة OTO الآن')}
            </Button>
            <Button variant="primary" onClick={sendNow} loading={sending} icon={<Send className="size-4 rtl:-scale-x-100" />} data-testid="send-now">
              {t('Send report now', 'إرسال التقرير الآن')}
            </Button>
          </>
        }
      />

      {pending.length > 0 && isAdmin && (
        <Card title={t('Finish setting up', 'أكمل الإعداد')} description={t(`${steps.length - pending.length} of ${steps.length} steps done`, `${steps.length - pending.length} من ${steps.length} خطوات مكتملة`)}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {steps.map((s) => (
              <li key={s.en}>
                <Link to={s.to} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm transition hover:border-gold-300 hover:bg-gold-50/40">
                  {s.done ? <CheckCircle2 className="size-5 text-emerald-500" /> : <Circle className="size-5 text-slate-300" />}
                  <span className={s.done ? 'text-slate-400 line-through' : 'font-medium text-slate-800'}>{t(s.en, s.ar)}</span>
                  <ArrowUpRight className="ms-auto size-4 text-slate-400 rtl:-scale-x-100" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t('Pending at branches', 'في الفروع الآن')} value={fmtNumber(d.totals.atBranch)} icon={<Store className="size-5" />} tone="bg-sky-50 text-sky-600" sub={t('Orders waiting for the branch', 'طلبات بانتظار الفرع')} />
        <Stat label={t('Completed', 'المنجز')} value={fmtNumber(d.totals.completed)} icon={<PackageCheck className="size-5" />} tone="bg-emerald-50 text-emerald-600" sub={t(`Shipments created since ${d.completedStart}`, `شحنات منذ ${d.completedStart}`)} />
        <Stat label={t('Rejected', 'المرفوض')} value={fmtNumber(d.totals.rejected)} icon={<PackageX className="size-5" />} tone="bg-red-50 text-red-600" sub={t(`Not available since ${d.rejectedStart}`, `غير متوفر منذ ${d.rejectedStart}`)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={t('By region', 'حسب الإقليم')} actions={<Button size="sm" variant="ghost" onClick={() => refetch()} loading={isFetching} icon={<RefreshCw className="size-3.5" />}>{t('Refresh', 'تحديث')}</Button>}>
          <RegionBars data={d} />
        </Card>
        <Card title={t('System health', 'حالة النظام')}>
          <ul className="space-y-4 text-sm">
            <li className="flex items-start gap-3">
              <span className="mt-1.5"><StatusDot ok={data.oto.configured && !data.oto.lastError} warn={data.oto.configured} /></span>
              <div className="min-w-0">
                <p className="font-medium">OTO</p>
                <p className="text-xs break-words text-slate-500">
                  {!data.oto.configured ? t('Not configured', 'غير مهيأ') : data.oto.lastError ? data.oto.lastError : t(`Last sync ${fmtDateTime(data.oto.lastSyncAt)}`, `آخر مزامنة ${fmtDateTime(data.oto.lastSyncAt)}`)}
                </p>
                <p className="text-xs text-slate-400">{t(`${fmtNumber(data.oto.store.orders)} orders tracked`, `${fmtNumber(data.oto.store.orders)} طلب متابع`)}</p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-1.5"><StatusDot ok={data.gowa.ok} /></span>
              <div className="min-w-0">
                <p className="font-medium">WhatsApp (GOWA)</p>
                <p className="text-xs break-words text-slate-500">{data.gowa.message}{data.gowa.jid ? ` · ${data.gowa.jid.split('@')[0]}` : ''}</p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-1.5"><StatusDot ok={data.schedule.enabled && data.scheduler.running} warn={!data.schedule.enabled} /></span>
              <div>
                <p className="font-medium">{t('Schedule', 'الجدولة')}</p>
                <p className="text-xs text-slate-500">
                  {data.schedule.enabled
                    ? t(`Every ${data.schedule.every} min, ${data.schedule.from}–${data.schedule.to}`, `كل ${data.schedule.every} دقيقة، ${data.schedule.from}–${data.schedule.to}`)
                    : t('Paused', 'متوقفة')}
                </p>
                {data.scheduler.nextReportAt && (
                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-navy-700">
                    <Clock className="size-3.5" /> {t('Next report', 'التقرير القادم')} {fmtDateTime(data.scheduler.nextReportAt, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
            </li>
            <li className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
              <MiniCount to="/branches" n={data.counts.activeBranches} label={t('Branches', 'فروع')} />
              <MiniCount to="/supervisors" n={data.counts.supervisors} label={t('Supervisors', 'مشرفون')} />
              <MiniCount to="/recipients" n={data.counts.recipients} label={t('Recipients', 'مستلمون')} />
            </li>
          </ul>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('Recent reports', 'آخر التقارير')} actions={<Link to="/reports" className="text-sm font-medium text-gold-600 hover:underline">{t('All reports', 'كل التقارير')}</Link>}>
          {data.recentRuns.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentRuns.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <CalendarClock className="size-4 text-slate-400" />
                  <span className="font-medium tabular-nums">{r.slot.slice(0, 10)} {r.slot.slice(11, 16)}</span>
                  <span className="text-xs text-slate-400"><TriggerLabel trigger={r.trigger} /></span>
                  <span className="ms-auto"><RunStatusBadge status={r.status} /></span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('No reports yet', 'لا توجد تقارير بعد')} description={t('Reports appear here once the schedule runs or you send one manually.', 'تظهر التقارير هنا عند تشغيل الجدولة أو الإرسال اليدوي.')} />
          )}
        </Card>
        <Card title={t('Activity', 'النشاط')} actions={<Link to="/activity" className="text-sm font-medium text-gold-600 hover:underline">{t('View all', 'عرض الكل')}</Link>}>
          {data.recentActivity.length ? <ActivityList items={data.recentActivity} compact /> : <EmptyState title={t('Nothing yet', 'لا شيء بعد')} />}
        </Card>
      </div>
    </div>
  );
}

function MiniCount({ n, label, to }: { n: number; label: string; to: string }) {
  return (
    <Link to={to} className="rounded-xl py-2 hover:bg-slate-50">
      <div className="text-lg font-bold text-navy-900 tabular-nums">{n}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </Link>
  );
}

function RegionBars({ data }: { data: ReportData }) {
  const { t } = useI18n();
  const max = Math.max(1, ...data.regions.map((r) => r.totals.atBranch + r.totals.completed + r.totals.rejected));
  if (!data.regions.length) return <EmptyState title={t('No regions', 'لا توجد أقاليم')} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-sky-500" />{t('At branch', 'في الفرع')}</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald-500" />{t('Completed', 'المنجز')}</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-red-500" />{t('Rejected', 'المرفوض')}</span>
      </div>
      {data.regions.map((r) => {
        const { atBranch, completed, rejected } = r.totals;
        return (
          <div key={r.id} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
            <span className="truncate font-medium text-slate-700">{r.name}</span>
            <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
              <div className="bg-sky-500" style={{ width: `${(atBranch / max) * 100}%` }} title={String(atBranch)} />
              <div className="bg-emerald-500" style={{ width: `${(completed / max) * 100}%` }} title={String(completed)} />
              <div className="bg-red-500" style={{ width: `${(rejected / max) * 100}%` }} title={String(rejected)} />
            </div>
            <span className="text-xs text-slate-500 tabular-nums ltr">
              <b className="text-sky-600">{atBranch}</b> · <b className="text-emerald-600">{completed}</b> · <b className="text-red-600">{rejected}</b>
            </span>
          </div>
        );
      })}
      {data.unmapped.length > 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {t('Activity at locations not in any region (not in the report): ', 'حركة في مواقع غير مرتبطة بإقليم (خارج التقرير): ')}
          {data.unmapped.map((u) => `${u.name || u.code} (${u.atBranch}/${u.completed}/${u.rejected})`).join(' · ')}
        </p>
      )}
    </div>
  );
}
