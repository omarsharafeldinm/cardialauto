import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { AppSettings, MaskedSecret, PublicSettings, SettingKey } from '@shared/settings';
import type { FontInfo, Region, Supervisor, TemplateInfo, TestResult, User } from '@shared/types';
import type { OtoStatusInfo as OtoStatus } from '@shared/otoStatuses';
import { api, errMsg } from './api';

export interface AuthStatus {
  needsSetup: boolean;
  user: User | null;
  appName: string;
  defaultLanguage: 'ar' | 'en';
}

export const useAuthStatus = () => useQuery({ queryKey: ['auth'], queryFn: () => api.get<AuthStatus>('/auth/status'), staleTime: 60_000 });

export function useMe(): User {
  const { data } = useAuthStatus();
  return data!.user!;
}

export const useIsAdmin = () => useMe().role === 'admin';

export interface Meta {
  statuses: OtoStatus[];
  templates: TemplateInfo[];
  fonts: FontInfo[];
  timezones: string[];
  version: string;
}
export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => api.get<Meta>('/meta'), staleTime: Infinity });

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api.get<PublicSettings>('/settings') });
export const useRegions = () => useQuery({ queryKey: ['regions'], queryFn: () => api.get<Region[]>('/regions') });
export const useSupervisors = () => useQuery({ queryKey: ['supervisors'], queryFn: () => api.get<Supervisor[]>('/supervisors') });

export function isMasked(v: unknown): v is MaskedSecret {
  return !!v && typeof v === 'object' && (v as MaskedSecret).__secret === true;
}

type Draft = Partial<{ [K in SettingKey]: AppSettings[K] }>;

/**
 * Local editable copy of a group of settings. Secrets start empty (the server never sends them)
 * and are only sent when typed. `save()` sends only the keys that changed.
 */
export function useSettingsForm<K extends SettingKey>(keys: readonly K[]) {
  const qc = useQueryClient();
  const { data: saved, isLoading } = useSettings();
  const [draft, setDraft] = useState<Draft>({});

  const base = useMemo(() => {
    const out: Draft = {};
    if (!saved) return out;
    for (const k of keys) {
      const v = saved[k];
      (out as Record<string, unknown>)[k] = isMasked(v) ? '' : v;
    }
    return out;
  }, [saved, keys.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setDraft(base), [base]);

  const value = <T extends K>(k: T) => (k in draft ? draft[k] : base[k]) as AppSettings[T];
  const set = <T extends K>(k: T, v: AppSettings[T]) => setDraft((d) => ({ ...d, [k]: v }));
  const secret = (k: K) => (saved && isMasked(saved[k]) ? (saved[k] as MaskedSecret) : { __secret: true as const, isSet: false, hint: '' });

  const changed = keys.filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(base[k]));
  const dirty = changed.length > 0;

  const mutation = useMutation({
    mutationFn: (patch: Draft) => api.put<PublicSettings>('/settings', patch),
    onSuccess: (data) => {
      qc.setQueryData(['settings'], data);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  async function save(successMsg = 'Saved') {
    const patch: Draft = {};
    for (const k of changed) (patch as Record<string, unknown>)[k] = draft[k];
    try {
      await mutation.mutateAsync(patch);
      toast.success(successMsg);
      return true;
    } catch (e) {
      toast.error(errMsg(e));
      return false;
    }
  }

  return { draft, value, set, secret, dirty, save, saving: mutation.isPending, reset: () => setDraft(base), loading: isLoading || !saved };
}

/** Runs a "Test" endpoint and keeps the last result for <ResultBox>. */
export function useTest<A = void>(fn: (arg: A) => Promise<TestResult>) {
  const [result, setResult] = useState<TestResult | null>(null);
  const [running, setRunning] = useState(false);
  async function run(arg: A) {
    setRunning(true);
    setResult(null);
    try {
      const r = await fn(arg);
      setResult(r);
      return r;
    } catch (e) {
      const r = { ok: false, message: errMsg(e) };
      setResult(r);
      return r;
    } finally {
      setRunning(false);
    }
  }
  return { result, running, run, clear: () => setResult(null) };
}
