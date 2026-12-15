import { DateTime } from 'luxon';
import { hmToMinutes } from '../lib/time.js';

export interface ScheduleRules {
  enabled: boolean;
  intervalMinutes: number;
  minuteOffset: number;
  activeFrom: string;
  activeTo: string;
  days: number[]; // 0 = Sunday … 6 = Saturday
  /** Hold periods: no report in [from, to). Overnight ranges (22:00 → 02:00) are allowed. */
  holds?: { from: string; to: string }[];
}

/** Is a minute-of-day inside any hold period? */
export function inHold(minuteOfDay: number, holds: { from: string; to: string }[] = []): boolean {
  return holds.some((h) => {
    const from = hmToMinutes(h.from);
    const to = hmToMinutes(h.to);
    if (from === to) return false;
    return from < to ? minuteOfDay >= from && minuteOfDay < to : minuteOfDay >= from || minuteOfDay < to;
  });
}

/** Luxon weekday (1=Mon…7=Sun) → 0=Sun…6=Sat. */
const dow = (d: DateTime) => d.weekday % 7;

/** All report slots of a calendar day, in the given zone. */
export function slotsForDay(day: DateTime, rules: ScheduleRules): DateTime[] {
  if (!rules.days.includes(dow(day))) return [];
  const interval = Math.max(5, Math.round(rules.intervalMinutes));
  const from = hmToMinutes(rules.activeFrom);
  const to = hmToMinutes(rules.activeTo);
  const offset = ((Math.round(rules.minuteOffset) % interval) + interval) % interval;
  const out: DateTime[] = [];
  const start = day.startOf('day');
  for (let m = offset; m < 24 * 60; m += interval) {
    if (m >= from && m <= to && !inHold(m, rules.holds)) out.push(start.plus({ minutes: m }));
  }
  return out;
}

/** Is `now` (truncated to the minute) exactly a report slot? */
export function isSlot(now: DateTime, rules: ScheduleRules): boolean {
  if (!rules.enabled) return false;
  const t = now.startOf('minute');
  return slotsForDay(t, rules).some((s) => s.equals(t));
}

/** The next slot strictly after `now`, searching up to 8 days ahead. */
export function nextSlot(now: DateTime, rules: ScheduleRules): DateTime | null {
  if (!rules.enabled) return null;
  for (let i = 0; i < 8; i++) {
    const day = now.plus({ days: i });
    const s = slotsForDay(day, rules).find((x) => x > now);
    if (s) return s;
  }
  return null;
}

/** Slots in (now - windowMinutes, now], newest first — used to catch up after downtime. */
export function recentSlots(now: DateTime, rules: ScheduleRules, windowMinutes: number): DateTime[] {
  if (!rules.enabled) return [];
  const since = now.minus({ minutes: windowMinutes });
  const days = [now.minus({ days: 1 }), now];
  return days
    .flatMap((d) => slotsForDay(d, rules))
    .filter((s) => s > since && s <= now)
    .sort((a, b) => b.toMillis() - a.toMillis());
}

/** The latest slot at or before `now` (for "run the current report now"). */
export function currentSlot(now: DateTime): DateTime {
  return now.startOf('hour');
}
