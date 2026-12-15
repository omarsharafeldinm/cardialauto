/** Pure schedule maths shared by the scheduler and the UI's timeline preview. */

export interface HoldPeriod {
  from: string;
  to: string;
}

export interface ScheduleRules {
  enabled: boolean;
  intervalMinutes: number;
  minuteOffset: number;
  activeFrom: string;
  activeTo: string;
  days: number[]; // 0 = Sunday … 6 = Saturday
  /** Hold periods: no report in [from, to). Overnight ranges (22:00 → 02:00) are allowed. */
  holds?: HoldPeriod[];
}

export function hm(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return 0;
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
}

export function fmtMinutes(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Is a minute-of-day inside any hold period? */
export function inHold(minuteOfDay: number, holds: HoldPeriod[] = []): boolean {
  return holds.some((h) => {
    const from = hm(h.from);
    const to = hm(h.to);
    if (from === to) return false;
    return from < to ? minuteOfDay >= from && minuteOfDay < to : minuteOfDay >= from || minuteOfDay < to;
  });
}

export type SlotState = 'send' | 'hold' | 'outside';

/** Every candidate time of a day with what happens at it (for the timeline), ignoring weekdays. */
export function daySlots(rules: ScheduleRules): { minute: number; state: SlotState }[] {
  const interval = Math.max(5, Math.round(rules.intervalMinutes || 60));
  const from = hm(rules.activeFrom);
  const to = hm(rules.activeTo);
  const offset = ((Math.round(rules.minuteOffset || 0) % interval) + interval) % interval;
  const out: { minute: number; state: SlotState }[] = [];
  for (let m = offset; m < 24 * 60; m += interval) {
    // A window ending at or before it starts runs past midnight (e.g. 08:00 → 00:00 or 18:00 → 02:00).
    const inWindow = from <= to ? m >= from && m <= to : m >= from || m <= to;
    const state: SlotState = !inWindow ? 'outside' : inHold(m, rules.holds) ? 'hold' : 'send';
    out.push({ minute: m, state });
  }
  return out;
}

/** Minutes-of-day at which a report is sent on an active weekday. */
export function sendMinutes(rules: ScheduleRules): number[] {
  return daySlots(rules)
    .filter((s) => s.state === 'send')
    .map((s) => s.minute);
}
