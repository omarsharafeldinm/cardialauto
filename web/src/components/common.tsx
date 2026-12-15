import type { ActivityEntry, ReportRun } from '@shared/types';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import clsx from 'clsx';
import { useI18n } from '../lib/i18n';
import { Badge, type Tone } from './ui';

export function RunStatusBadge({ status }: { status: ReportRun['status'] }) {
  const { t } = useI18n();
  const map: Record<ReportRun['status'], [Tone, string, string]> = {
    running: ['blue', 'Running', 'جارٍ'],
    rendered: ['slate', 'Generated', 'تم التوليد'],
    sent: ['green', 'Sent', 'أُرسل'],
    partial: ['amber', 'Partly sent', 'أُرسل جزئياً'],
    failed: ['red', 'Failed', 'فشل'],
    skipped: ['slate', 'Skipped', 'تم التخطي'],
  };
  const [tone, en, ar] = map[status] ?? ['slate', status, status];
  return <Badge tone={tone}>{t(en, ar)}</Badge>;
}

export function TriggerLabel({ trigger }: { trigger: ReportRun['trigger'] }) {
  const { t } = useI18n();
  return <>{trigger === 'manual' ? t('Manual', 'يدوي') : trigger === 'catchup' ? t('Catch-up', 'تعويضي') : t('Scheduled', 'مجدول')}</>;
}

export function ActivityList({ items, compact }: { items: ActivityEntry[]; compact?: boolean }) {
  const { fmtDateTime } = useI18n();
  const icon = {
    info: <Info className="size-4 text-sky-500" />,
    success: <CheckCircle2 className="size-4 text-emerald-500" />,
    warn: <TriangleAlert className="size-4 text-amber-500" />,
    error: <AlertCircle className="size-4 text-red-500" />,
  };
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((a) => (
        <li key={a.id} className={clsx('flex gap-3', compact ? 'py-2.5' : 'py-3')}>
          <span className="mt-0.5">{icon[a.level]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm break-words text-slate-800">{a.message}</p>
            <p className="mt-0.5 text-xs text-slate-400">
              <span className="font-medium text-slate-500">{a.category}</span> · {fmtDateTime(a.at)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StatusDot({ ok, warn }: { ok: boolean; warn?: boolean }) {
  return <span className={clsx('inline-block size-2.5 rounded-full ring-4', ok ? 'bg-emerald-500 ring-emerald-100' : warn ? 'bg-amber-500 ring-amber-100' : 'bg-red-500 ring-red-100')} />;
}
