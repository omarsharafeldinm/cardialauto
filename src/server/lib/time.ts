import { DateTime } from 'luxon';

export function nowIn(tz: string): DateTime {
  return DateTime.now().setZone(tz);
}

/** Parse "HH:mm" into minutes since midnight. */
export function hmToMinutes(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) throw new Error(`Invalid time "${hm}", expected HH:mm`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) throw new Error(`Invalid time "${hm}"`);
  return h * 60 + min;
}

export function atTimeOfDay(day: DateTime, hm: string): DateTime {
  const mins = hmToMinutes(hm);
  return day.startOf('day').plus({ minutes: mins });
}

/**
 * Parse a date string returned by OTO. Formats seen in the docs:
 * "2024-09-23 13:04:29", "2026-02-18T12:15:31", "30/11/2025 08:09:07", epoch millis.
 */
export function parseOtoDate(value: unknown, tz: string): DateTime | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{12,14}$/.test(String(value))) {
    return DateTime.fromMillis(Number(value), { zone: 'utc' });
  }
  const s = String(value).trim();
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const candidates: DateTime[] = [
    DateTime.fromISO(s, { zone: hasZone ? undefined : tz, setZone: hasZone }),
    DateTime.fromFormat(s, 'yyyy-MM-dd HH:mm:ss', { zone: tz }),
    DateTime.fromFormat(s, 'yyyy-MM-dd HH:mm', { zone: tz }),
    DateTime.fromFormat(s, 'dd/MM/yyyy HH:mm:ss', { zone: tz }),
    DateTime.fromFormat(s, 'yyyy-MM-dd', { zone: tz }),
  ];
  return candidates.find((d) => d.isValid) ?? null;
}

export function fmtSlot(dt: DateTime): string {
  return dt.set({ second: 0, millisecond: 0 }).toISO({ suppressMilliseconds: true })!;
}
