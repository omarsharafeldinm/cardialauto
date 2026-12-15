import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, GripVertical, LayoutList } from 'lucide-react';
import type { Region } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useRegions } from '../lib/hooks';
import { IconButton } from './ui';

/** Region order = the order region images are sent. Saved immediately on every move. */
export function RegionOrder({ summaryPosition }: { summaryPosition?: 'first' | 'last' | 'none' }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data } = useRegions();
  const [list, setList] = useState<Region[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => setList(data ?? []), [data]);

  async function persist(next: Region[]) {
    setList(next);
    try {
      const saved = await api.post<Region[]>('/regions/reorder', { ids: next.map((r) => r.id) });
      qc.setQueryData(['regions'], saved);
    } catch (e) {
      toast.error(errMsg(e));
      setList(data ?? []);
    }
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    void persist(next);
  };

  const summary = (
    <li className="flex items-center gap-3 rounded-xl border border-dashed border-gold-300 bg-gold-50/60 px-3 py-2.5 text-sm">
      <LayoutList className="size-4 text-gold-600" />
      <span className="font-medium text-gold-700">{t('Summary image (all regions)', 'صورة الملخص (كل الأقاليم)')}</span>
    </li>
  );

  return (
    <ol className="space-y-2" data-testid="region-order">
      {summaryPosition === 'first' && summary}
      {list.map((r, i) => (
        <li
          key={r.id}
          draggable
          onDragStart={() => setDrag(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (drag !== null) move(drag, i);
            setDrag(null);
          }}
          className={clsx('flex items-center gap-3 rounded-xl border bg-white px-3 py-2 text-sm shadow-xs transition', drag === i ? 'border-gold-400 opacity-60' : 'border-slate-200')}
        >
          <GripVertical className="size-4 cursor-grab text-slate-300" />
          <span className="flex size-6 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">{i + 1}</span>
          <span className="size-3 rounded-full" style={{ background: r.color }} />
          <span className="font-medium">{r.name}</span>
          {r.nameEn && <span className="text-xs text-slate-400">{r.nameEn}</span>}
          <span className="ms-auto flex">
            <IconButton label={t('Move up', 'تحريك لأعلى')} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></IconButton>
            <IconButton label={t('Move down', 'تحريك لأسفل')} disabled={i === list.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></IconButton>
          </span>
        </li>
      ))}
      {summaryPosition === 'last' && summary}
    </ol>
  );
}
