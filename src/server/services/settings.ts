import type { DB } from '../db/database.js';
import { SecretBox } from '../lib/crypto.js';
import { normalizeDesign } from '../../shared/carrier.js';
import {
  DEFAULT_SETTINGS,
  SECRET_KEYS,
  SETTING_KEYS,
  type AppSettings,
  type MaskedSecret,
  type PublicSettings,
  type SettingKey,
} from '../../shared/settings.js';

export class SettingsService {
  private cache: AppSettings | null = null;
  private listeners: Array<(changed: SettingKey[]) => void> = [];

  constructor(
    private db: DB,
    private box: SecretBox,
  ) {}

  onChange(fn: (changed: SettingKey[]) => void): void {
    this.listeners.push(fn);
  }

  all(): AppSettings {
    if (this.cache) return this.cache;
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (!(SETTING_KEYS as string[]).includes(row.key)) continue;
      try {
        let raw = row.value;
        if ((SECRET_KEYS as string[]).includes(row.key)) raw = JSON.stringify(this.box.decrypt(JSON.parse(raw)));
        out[row.key] = JSON.parse(raw);
      } catch {
        /* keep default when a stored value is unreadable */
      }
    }
    this.cache = out as unknown as AppSettings;
    return this.cache;
  }

  get<K extends SettingKey>(key: K): AppSettings[K] {
    return this.all()[key];
  }

  /** Persist a partial update. Secret values equal to undefined/masked objects are ignored. */
  update(patch: Partial<Record<SettingKey, unknown>>): SettingKey[] {
    const changed: SettingKey[] = [];
    const stmt = this.db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    );
    this.db.transaction(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (!(SETTING_KEYS as string[]).includes(k)) throw new Error(`Unknown setting "${k}"`);
        const key = k as SettingKey;
        if (v === undefined) continue;
        if (v && typeof v === 'object' && (v as MaskedSecret).__secret) continue;
        const value = validateSetting(key, v);
        let stored = JSON.stringify(value);
        if ((SECRET_KEYS as string[]).includes(key)) stored = JSON.stringify(value ? this.box.encrypt(String(value)) : '');
        stmt.run(key, stored);
        changed.push(key);
      }
    })();
    this.cache = null;
    if (changed.length) for (const l of this.listeners) l(changed);
    return changed;
  }

  publicView(): PublicSettings {
    const s = this.all();
    const out: Record<string, unknown> = { ...s };
    for (const key of SECRET_KEYS) {
      const val = String(s[key] ?? '');
      out[key] = { __secret: true, isSet: val.length > 0, hint: val.length > 6 ? `••••${val.slice(-4)}` : val ? '••••' : '' };
    }
    return out as PublicSettings;
  }
}

function validateSetting(key: SettingKey, value: unknown): unknown {
  const def = DEFAULT_SETTINGS[key];
  const fail = (why: string) => {
    throw new Error(`Invalid value for ${key}: ${why}`);
  };
  if (typeof def === 'boolean') {
    if (typeof value !== 'boolean') fail('expected true/false');
    return value;
  }
  if (typeof def === 'number') {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) fail('expected a positive number');
    return n;
  }
  if (typeof def === 'string') {
    if (typeof value !== 'string') fail('expected text');
    if (key === 'report.summaryPosition' && !['first', 'last', 'none'].includes(value as string)) fail('expected first, last or none');
    if (key === 'general.defaultLanguage' && !['ar', 'en'].includes(value as string)) fail('expected ar or en');
    const v = (value as string).trim();
    if (/(activeFrom|activeTo|WindowStart|carrier\.time|carrier\.cutoff|carrier\.fullFetchTime)$/.test(key) && !/^([01]?\d|2[0-4]):[0-5]\d$/.test(v)) fail('expected HH:mm');
    if (/(senderEmail|replyTo)$/.test(key) && v && !EMAIL.test(v)) fail('expected an e-mail address');
    if (/(internalEmails|defaultCc)$/.test(key)) {
      const bad = splitEmails(v).filter((e) => !EMAIL.test(e));
      if (bad.length) fail(`not an e-mail address: ${bad.join(', ')}`);
      return splitEmails(v).join(', ');
    }
    if (/baseUrl$|publicBaseUrl$/.test(key) && v && !/^https?:\/\/\S+$/.test(v)) fail('expected an http(s) URL');
    if (key === 'general.timezone' || key === 'oto.historyTimezone') {
      try {
        new Intl.DateTimeFormat('en', { timeZone: v });
      } catch {
        fail('unknown time zone');
      }
    }
    return /baseUrl$|publicBaseUrl$/.test(key) ? v.replace(/\/+$/, '') : v;
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) fail('expected a list');
    if (key === 'schedule.holdPeriods') {
      const hm = /^([01]?\d|2[0-4]):[0-5]\d$/;
      return (value as Array<{ from?: string; to?: string }>).map((h) => {
        if (!h || !hm.test(String(h.from)) || !hm.test(String(h.to))) fail('each hold period needs "from" and "to" as HH:mm');
        return { from: String(h.from), to: String(h.to) };
      });
    }
    if (key === 'carrier.days' && (value as unknown[]).some((d) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6)) fail('days must be 0-6');
    if (key === 'schedule.days' && (value as unknown[]).some((d) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6)) fail('days must be 0-6');
    return value;
  }
  if (typeof def === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected an object');
    if (key === 'analytics.ratingWeights') {
      const out: Record<string, number> = {};
      for (const k of Object.keys(def as object)) {
        const n = Number((value as Record<string, unknown>)[k] ?? (def as Record<string, number>)[k]);
        if (!Number.isFinite(n) || n < 0 || n > 100) fail(`weight "${k}" must be 0-100`);
        out[k] = n;
      }
      if (!Object.values(out).some((n) => n > 0)) fail('at least one weight must be above 0');
      return out;
    }
    if (key === 'carrier.externalDesign' || key === 'carrier.internalDesign') return normalizeDesign(value as never, key === 'carrier.internalDesign' ? 'internal' : 'external');
    return value;
  }
  return value;
}

export const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** "a@x.com; b@y.com\nc@z.com" → ["a@x.com", "b@y.com", "c@z.com"] (deduplicated). */
export function splitEmails(v: unknown): string[] {
  const list = Array.isArray(v) ? v.map(String) : String(v ?? '').split(/[\s,;]+/);
  return [...new Set(list.map((e) => e.trim()).filter(Boolean))];
}
