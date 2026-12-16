import { Cron } from 'croner';
import { DateTime } from 'luxon';
import type { AppContext } from '../context.js';
import type { ReportService } from '../report/service.js';
import type { CarrierService } from '../carrier/service.js';
import { reconcile, type ReconcileResult } from '../ingest/reconciler.js';
import { LocationResolver } from '../ingest/locationResolver.js';
import { getState, setState } from '../db/database.js';
import { fmtSlot } from '../lib/time.js';
import { errorMessage } from '../lib/util.js';
import { isSlot, nextSlot, recentSlots, type ScheduleRules } from './slots.js';

export interface SchedulerStatus {
  running: boolean;
  nextReportAt: string | null;
  lastReconcileAt: string | null;
  lastReconcile: ReconcileResult | null;
  lastReconcileError: string | null;
  reconciling: boolean;
}

const MAX_SLOT_ATTEMPTS = 3;

export class Scheduler {
  private job: Cron | null = null;
  private reconciling: Promise<ReconcileResult> | null = null;
  private ticking = false;

  constructor(
    private ctx: AppContext,
    private reports: ReportService,
    private carriers?: CarrierService,
  ) {}

  rules(): ScheduleRules {
    const s = this.ctx.settings.all();
    return {
      enabled: s['schedule.enabled'],
      intervalMinutes: s['schedule.intervalMinutes'],
      minuteOffset: s['schedule.minuteOffset'],
      activeFrom: s['schedule.activeFrom'],
      activeTo: s['schedule.activeTo'],
      days: s['schedule.days'],
      holds: s['schedule.holdPeriods'],
    };
  }

  start(): void {
    if (this.job) return;
    this.job = new Cron('* * * * *', { protect: true }, () => void this.tick());
    this.ctx.activity.info('scheduler', 'Scheduler started');
  }

  stop(): void {
    this.job?.stop();
    this.job = null;
  }

  otoReady(): boolean {
    const s = this.ctx.settings.all();
    return s['oto.enabled'] && !!s['oto.baseUrl'] && !!s['oto.refreshToken'];
  }

  /** One scheduler pass. Public so tests can drive it with a fixed clock. */
  async tick(nowOverride?: DateTime): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const s = this.ctx.settings.all();
      const now = (nowOverride ?? DateTime.now()).setZone(s['general.timezone']).startOf('minute');

      // 1) Keep OTO data fresh.
      const last = getState<number>(this.ctx.db, 'reconcile.lastAt', 0);
      if (this.otoReady() && now.toMillis() - last >= s['oto.pollIntervalMinutes'] * 60_000) {
        await this.reconcileNow().catch(() => undefined);
      }

      // 2) Report slots: the current one plus any missed recent ones.
      const rules = this.rules();
      if (rules.enabled) {
        const due = recentSlots(now, rules, Math.max(1, s['schedule.catchupMinutes'])).reverse();
        if (isSlot(now, rules) && !due.some((d) => d.equals(now))) due.push(now);
        for (const slot of due) {
          const iso = fmtSlot(slot);
          if (this.reports.slotDone(iso) || this.attempts(iso) >= MAX_SLOT_ATTEMPTS) continue;
          if (s['schedule.refreshBeforeRun'] && this.otoReady()) await this.reconcileNow().catch(() => undefined);
          await this.reports
            .run({ slot, trigger: slot.equals(now) ? 'schedule' : 'catchup', send: true })
            .catch(() => undefined);
        }
      }

      // 3) Daily delivery-company reports (08:30 by default). Runs in the background so the
      //    hourly reports are never held up; marked done first so a failure is not retried
      //    every minute (the run is listed with its error and can be re-run by hand).
      // Automatic full fetch (06:00 by default) so the data is fresh before the daily report.
      if (this.carriers && this.otoReady() && this.carriers.fullDue(now) && !this.carriers.isExtracting() && !this.carriers.isRunning()) {
        this.carriers.markFullDone(now);
        void this.carriers.extractMode('full', 'schedule').catch(() => undefined);
      }
      if (this.carriers && this.otoReady() && this.carriers.due(now) && !this.carriers.isRunning()) {
        this.carriers.markDone(now);
        void this.carriers.run({ trigger: 'schedule', extract: true, send: true, profiles: true }).catch(() => undefined);
      }

      // 4) Daily maintenance at 03:00 local time.
      const today = now.toFormat('yyyy-MM-dd');
      if (now.hour >= 3 && getState<string>(this.ctx.db, 'maintenance.lastDay', '') !== today) {
        setState(this.ctx.db, 'maintenance.lastDay', today);
        await this.maintenance();
      }
    } catch (e) {
      this.ctx.activity.error('scheduler', `Scheduler error: ${errorMessage(e)}`);
    } finally {
      this.ticking = false;
    }
  }

  private attempts(slotIso: string): number {
    return (
      this.ctx.db
        .prepare("SELECT COUNT(*) c FROM report_runs WHERE slot = ? AND trigger IN ('schedule','catchup')")
        .get(slotIso) as { c: number }
    ).c;
  }

  /** Pull OTO now (shared if one is already in progress). */
  reconcileNow(full = false): Promise<ReconcileResult> {
    if (this.reconciling) return this.reconciling;
    const s = this.ctx.settings.all();
    this.reconciling = reconcile(this.ctx.otoClient(), this.ctx.store, {
      historyTimezone: s['oto.historyTimezone'],
      resolver: new LocationResolver(this.ctx.master.branches()),
      openStatuses: s['metrics.atBranchStatuses'],
      lookbackDays: s['oto.lookbackDays'],
      historyBatchSize: s['oto.historyBatchSize'],
      full,
    })
      .then((r) => {
        setState(this.ctx.db, 'reconcile.lastAt', Date.now());
        setState(this.ctx.db, 'reconcile.last', r);
        setState(this.ctx.db, 'reconcile.error', null);
        if (r.eventsInserted || full) {
          this.ctx.activity.info('oto', `Synced ${r.ordersFetched} orders, ${r.ordersChanged} changed, ${r.eventsInserted} new events`, { ...r });
        }
        return r;
      })
      .catch((e) => {
        setState(this.ctx.db, 'reconcile.lastAt', Date.now());
        setState(this.ctx.db, 'reconcile.error', errorMessage(e));
        this.ctx.activity.error('oto', `OTO sync failed: ${errorMessage(e)}`);
        throw e;
      })
      .finally(() => {
        this.reconciling = null;
      });
    return this.reconciling;
  }

  async syncBranches(): Promise<{ added: number; updated: number; total: number }> {
    const { branches } = await this.ctx.otoClient().pickupLocations('active');
    const res = this.ctx.master.syncOtoBranches(branches.map((b) => ({ code: String(b.code), name: String(b.name ?? ''), city: String(b.city ?? '') })));
    this.ctx.activity.success('oto', `Branch sync: ${branches.length} OTO branches, ${res.added} new, ${res.updated} updated`, res);
    return { ...res, total: branches.length };
  }

  async maintenance(): Promise<void> {
    try {
      if (this.otoReady()) await this.syncBranches().catch(() => undefined);
      this.reports.prune();
      this.carriers?.prune();
      this.ctx.store.prune(Date.now() - 14 * 86400_000);
      this.ctx.activity.prune(90);
      this.ctx.users.pruneSessions();
    } catch (e) {
      this.ctx.activity.error('scheduler', `Maintenance failed: ${errorMessage(e)}`);
    }
  }

  status(): SchedulerStatus {
    const tz = this.ctx.settings.get('general.timezone');
    const next = nextSlot(DateTime.now().setZone(tz), this.rules());
    const lastAt = getState<number>(this.ctx.db, 'reconcile.lastAt', 0);
    return {
      running: !!this.job,
      nextReportAt: next ? next.toISO() : null,
      lastReconcileAt: lastAt ? new Date(lastAt).toISOString() : null,
      lastReconcile: getState<ReconcileResult | null>(this.ctx.db, 'reconcile.last', null),
      lastReconcileError: getState<string | null>(this.ctx.db, 'reconcile.error', null),
      reconciling: !!this.reconciling,
    };
  }
}
