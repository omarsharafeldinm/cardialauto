import { DateTime } from 'luxon';
import { inHold, sendMinutes, type ScheduleRules } from '../../shared/schedule.js';

export { inHold, type ScheduleRules };

/** Luxon weekday (1=Mon…7=Sun) → 0=Sun…6=Sat. */
const dow = (d: DateTime) => d.weekday % 7;

/** All report slots of a calendar day, in the given zone. */
export function slotsForDay(day: DateTime, rules: ScheduleRules): DateTime[] {
  if (!rules.days.includes(dow(day))) return [];
  const start = day.startOf('day');
  return sendMinutes(rules).map((m) => start.plus({ minutes: m }));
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
    const s = slotsForDay(now.plus({ days: i }), rules).find((x) => x > now);
    if (s) return s;
  }
  return null;
}

/** Slots in (now - windowMinutes, now], newest first — used to catch up after downtime. */
export function recentSlots(now: DateTime, rules: ScheduleRules, windowMinutes: number): DateTime[] {
  if (!rules.enabled) return [];
  const since = now.minus({ minutes: windowMinutes });
  return [now.minus({ days: 1 }), now]
    .flatMap((d) => slotsForDay(d, rules))
    .filter((s) => s > since && s <= now)
    .sort((a, b) => b.toMillis() - a.toMillis());
}

/** The latest slot at or before `now` (for "run the current report now"). */
export function currentSlot(now: DateTime): DateTime {
  return now.startOf('hour');
}
