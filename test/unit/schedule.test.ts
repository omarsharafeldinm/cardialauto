import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { daySlots, inHold, sendMinutes, type ScheduleRules } from '../../src/shared/schedule';
import { isSlot, nextSlot, recentSlots, slotsForDay } from '../../src/server/scheduler/slots';

const base: ScheduleRules = { enabled: true, intervalMinutes: 60, minuteOffset: 0, activeFrom: '09:00', activeTo: '23:00', days: [0, 1, 2, 3, 4, 5, 6], holds: [] };
const hhmm = (ms: number[]) => ms.map((m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);

describe('schedule', () => {
  it('sends hourly from 09:00 to 23:00 inclusive', () => {
    expect(sendMinutes(base)).toHaveLength(15);
    expect(hhmm(sendMinutes(base)).slice(0, 2)).toEqual(['09:00', '10:00']);
    expect(hhmm(sendMinutes(base)).at(-1)).toBe('23:00');
  });

  it('skips hold periods (end exclusive)', () => {
    const r = { ...base, holds: [{ from: '13:00', to: '16:00' }] };
    expect(hhmm(sendMinutes(r))).not.toContain('13:00');
    expect(hhmm(sendMinutes(r))).not.toContain('15:00');
    expect(hhmm(sendMinutes(r))).toContain('16:00');
    expect(sendMinutes(r)).toHaveLength(12);
    expect(daySlots(r).filter((s) => s.state === 'hold')).toHaveLength(3);
  });

  it('supports overnight holds', () => {
    expect(inHold(23 * 60 + 30, [{ from: '23:00', to: '07:00' }])).toBe(true);
    expect(inHold(6 * 60, [{ from: '23:00', to: '07:00' }])).toBe(true);
    expect(inHold(7 * 60, [{ from: '23:00', to: '07:00' }])).toBe(false);
  });

  it('honours interval and minute offset', () => {
    expect(hhmm(sendMinutes({ ...base, intervalMinutes: 30, minuteOffset: 15, activeTo: '10:00' }))).toEqual(['09:15', '09:45']);
  });

  it('respects weekdays and finds the next slot', () => {
    const tz = 'Asia/Riyadh';
    const friday = DateTime.fromISO('2026-12-18T12:30', { zone: tz }); // Friday
    const r = { ...base, days: [0, 1, 2, 3, 4] }; // Sun–Thu
    expect(slotsForDay(friday, r)).toHaveLength(0);
    expect(nextSlot(friday, r)!.toISO()).toContain('2026-12-20T09:00');
    expect(isSlot(DateTime.fromISO('2026-12-20T10:00', { zone: tz }), r)).toBe(true);
    expect(isSlot(DateTime.fromISO('2026-12-20T10:00', { zone: tz }), { ...r, enabled: false })).toBe(false);
  });

  it('lists missed slots for catch-up, newest first', () => {
    const now = DateTime.fromISO('2026-12-15T12:10', { zone: 'Asia/Riyadh' });
    expect(recentSlots(now, base, 90).map((d) => d.toFormat('HH:mm'))).toEqual(['12:00', '11:00']);
  });
});

describe('windows past midnight', () => {
  it('08:00 → 00:00 sends every hour from 08:00 through midnight', () => {
    const r = { ...base, activeFrom: '08:00', activeTo: '00:00' };
    const times = hhmm(sendMinutes(r));
    expect(times).toContain('19:00');
    expect(times).toContain('00:00');
    expect(times).not.toContain('03:00');
    expect(times).toHaveLength(17);
  });
  it('18:00 → 02:00 wraps', () => {
    expect(hhmm(sendMinutes({ ...base, activeFrom: '18:00', activeTo: '02:00' }))).toEqual(['00:00', '01:00', '02:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00']);
  });
});
