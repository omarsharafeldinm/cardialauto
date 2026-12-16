import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';
import type { AppContext } from '../context.js';
import type { Delivery, ReportData, ReportRun, Totals } from '../../shared/types.js';

export interface ReportImage {
  key: string;
  title: string;
  png: Buffer;
}
import { buildReport, computeBranchCounts, computeWindows, type EngineBranch, type MetricRules } from './engine.js';
import { renderRegionHtml, renderSummaryHtml, type TemplateOptions } from './templates.js';
import { SAMPLE_COUNTS } from '../db/seedData.js';
import { errorMessage, fillTemplate, sleep } from '../lib/util.js';
import { fmtSlot } from '../lib/time.js';

export type ImageKey = string; // 'summary' | `region:${id}`

export interface RunOptions {
  slot?: DateTime;
  trigger: ReportRun['trigger'];
  send: boolean;
  recipientIds?: number[];
  source?: 'live' | 'sample';
}

interface RunRow {
  id: number; slot: string; trigger: ReportRun['trigger']; status: ReportRun['status']; template_id: string;
  totals_json: string | null; data_json: string | null; image_keys: string; image_dir: string; error: string;
  created_at: string; finished_at: string | null;
}

export class ReportService {
  private running = new Set<string>();

  constructor(private ctx: AppContext) {}

  private get s() {
    return this.ctx.settings.all();
  }

  rules(): MetricRules {
    const s = this.s;
    return {
      atBranchStatuses: s['metrics.atBranchStatuses'],
      completedStatuses: s['metrics.completedStatuses'],
      rejectedStatuses: s['metrics.rejectedStatuses'],
      completedWindowStart: s['metrics.completedWindowStart'],
      rejectedWindowStart: s['metrics.rejectedWindowStart'],
    };
  }

  now(): DateTime {
    return DateTime.now().setZone(this.s['general.timezone']);
  }

  private engineMasters(): { branches: EngineBranch[]; regions: { id: number; name: string; sortOrder: number }[] } {
    const sups = new Map(this.ctx.master.supervisors().map((x) => [x.id, x.name]));
    return {
      regions: this.ctx.master.regions(),
      branches: this.ctx.master.branches().map((b) => ({
        code: b.code,
        name: b.name,
        regionId: b.regionId,
        supervisor: sups.get(b.supervisorId ?? -1) ?? '',
        sortOrder: b.sortOrder,
        active: b.active,
      })),
    };
  }

  /** Compute the report data for a slot from the stored OTO event log (or the sample dataset). */
  buildData(slot: DateTime, source: 'live' | 'sample' = 'live', opts: { hideZeroRows?: boolean } = {}): ReportData {
    const rules = this.rules();
    const windows = computeWindows(slot, rules);
    const { branches, regions } = this.engineMasters();
    let counts: Map<string, Totals>;
    if (source === 'sample') {
      counts = new Map(Object.entries(SAMPLE_COUNTS).map(([code, [atBranch, completed, rejected]]) => [code, { atBranch, completed, rejected }]));
    } else {
      // Look back far enough to see when today's open orders first arrived.
      const from = windows.completedFrom.minus({ days: Math.max(1, this.s['oto.lookbackDays']) }).toMillis();
      const events = this.ctx.store.resolvedEvents(from, slot.toMillis());
      counts = computeBranchCounts(events, rules, windows);
    }
    const knownOto = new Set(this.ctx.master.branches().filter((b) => b.inOto).map((b) => b.code));
    return buildReport({
      counts,
      branches,
      regions,
      windows,
      timezone: this.s['general.timezone'],
      hideZeroRows: opts.hideZeroRows ?? this.s['report.hideZeroRows'],
      knownOtoBranchCodes: knownOto,
      source,
    });
  }

  templateOptions(overrides: Partial<TemplateOptions> = {}): TemplateOptions {
    const s = this.s;
    return {
      templateId: s['report.templateId'],
      fontId: s['report.font'],
      showLogo: s['report.showLogo'],
      showSupervisor: s['report.showSupervisor'],
      boldText: s['report.boldText'],
      emptyMessage: s['report.emptyMessage'],
      summaryTitle: s['report.summaryTitle'],
      regionTitle: s['report.regionTitle'],
      footerText: s['report.footerText'],
      labels: s['report.labels'],
      colors: s['report.colors'],
      ...overrides,
    };
  }

  imageKeys(data: ReportData): string[] {
    const include = this.s['report.includeEmptyRegions'];
    const regions = data.regions.filter((r) => include || r.rows.length).map((r) => `region:${r.id}`);
    const pos = this.s['report.summaryPosition'];
    return pos === 'none' ? regions : pos === 'last' ? [...regions, 'summary'] : ['summary', ...regions];
  }

  imageTitle(data: ReportData, key: string): string {
    if (key === 'summary') return fillTemplate(this.s['report.summaryTitle'], data as unknown as Record<string, string>);
    const r = data.regions.find((x) => `region:${x.id}` === key);
    return r?.name ?? key;
  }

  async renderImages(data: ReportData, opts: TemplateOptions, keys = this.imageKeys(data)): Promise<ReportImage[]> {
    const out: ReportImage[] = [];
    for (const key of keys) {
      let html: string;
      if (key === 'summary') html = renderSummaryHtml(data, opts);
      else {
        const region = data.regions.find((r) => `region:${r.id}` === key);
        if (!region) continue;
        html = renderRegionHtml(data, region, opts);
      }
      out.push({ key, title: this.imageTitle(data, key), png: await this.ctx.renderer.render(html) });
    }
    return out;
  }

  caption(data: ReportData, key: string, totals: Totals): string {
    return fillTemplate(this.s['report.captionTemplate'], {
      title: this.imageTitle(data, key),
      time: data.time,
      date: data.date,
      atBranch: totals.atBranch,
      completed: totals.completed,
      rejected: totals.rejected,
      completedStart: data.completedStart,
      rejectedStart: data.rejectedStart,
    });
  }

  /* ---------------- Runs ---------------- */

  private mapRun(r: RunRow): ReportRun {
    const counts = this.ctx.db
      .prepare("SELECT SUM(status = 'sent') s, SUM(status = 'failed') f FROM deliveries WHERE run_id = ?")
      .get(r.id) as { s: number | null; f: number | null };
    return {
      id: r.id,
      slot: r.slot,
      trigger: r.trigger,
      status: r.status,
      templateId: r.template_id,
      totals: r.totals_json ? JSON.parse(r.totals_json) : null,
      imageKeys: JSON.parse(r.image_keys),
      error: r.error,
      createdAt: r.created_at,
      finishedAt: r.finished_at,
      deliveriesSent: counts.s ?? 0,
      deliveriesFailed: counts.f ?? 0,
    };
  }

  listRuns(limit = 50): ReportRun[] {
    return (this.ctx.db.prepare('SELECT * FROM report_runs ORDER BY id DESC LIMIT ?').all(limit) as RunRow[]).map((r) => this.mapRun(r));
  }

  getRun(id: number): (ReportRun & { data: ReportData | null; deliveries: Delivery[] }) | null {
    const r = this.ctx.db.prepare('SELECT * FROM report_runs WHERE id = ?').get(id) as RunRow | undefined;
    if (!r) return null;
    const deliveries = (this.ctx.db.prepare('SELECT * FROM deliveries WHERE run_id = ? ORDER BY id').all(id) as any[]).map(
      (d): Delivery => ({
        id: d.id, runId: d.run_id, recipientId: d.recipient_id, recipientName: d.recipient_name, jid: d.jid, imageKey: d.image_key,
        status: d.status, messageId: d.message_id, attempts: d.attempts, error: d.error, sentAt: d.sent_at,
      }),
    );
    return { ...this.mapRun(r), data: r.data_json ? JSON.parse(r.data_json) : null, deliveries };
  }

  runImagePath(id: number, key: string): string | null {
    const r = this.ctx.db.prepare('SELECT image_dir FROM report_runs WHERE id = ?').get(id) as { image_dir: string } | undefined;
    if (!r?.image_dir) return null;
    const file = path.join(r.image_dir, `${key.replace(':', '-')}.png`);
    return file.startsWith(this.ctx.reportsDir) && fs.existsSync(file) ? file : null;
  }

  /** Has this slot already been delivered by the scheduler? */
  slotDone(slot: string): boolean {
    return !!this.ctx.db
      .prepare("SELECT 1 FROM report_runs WHERE slot = ? AND trigger IN ('schedule','catchup') AND status IN ('sent','partial','skipped')")
      .get(slot);
  }

  /** Compute, render, store and (optionally) send a report. */
  async run(opts: RunOptions): Promise<ReportRun> {
    const slot = (opts.slot ?? this.now().startOf('hour')).setZone(this.s['general.timezone']);
    const slotIso = fmtSlot(slot);
    const lockKey = `${slotIso}:${opts.trigger}`;
    if (this.running.has(lockKey)) throw new Error('This report is already being generated');
    this.running.add(lockKey);
    const templateId = this.s['report.templateId'];
    const info = this.ctx.db
      .prepare("INSERT INTO report_runs (slot, trigger, status, template_id) VALUES (?, ?, 'running', ?)")
      .run(slotIso, opts.trigger, templateId);
    const runId = Number(info.lastInsertRowid);
    const finish = (status: ReportRun['status'], error = '') =>
      this.ctx.db.prepare("UPDATE report_runs SET status = ?, error = ?, finished_at = datetime('now') WHERE id = ?").run(status, error, runId);
    try {
      const data = this.buildData(slot, opts.source ?? 'live');
      const images = await this.renderImages(data, this.templateOptions());
      const dir = path.join(this.ctx.reportsDir, slot.toFormat('yyyy-MM-dd'), `${slot.toFormat('HHmm')}-run${runId}`);
      fs.mkdirSync(dir, { recursive: true });
      for (const img of images) fs.writeFileSync(path.join(dir, `${img.key.replace(':', '-')}.png`), img.png);
      this.ctx.db
        .prepare('UPDATE report_runs SET totals_json = ?, data_json = ?, image_keys = ?, image_dir = ? WHERE id = ?')
        .run(JSON.stringify(data.totals), JSON.stringify(data), JSON.stringify(images.map((i) => i.key)), dir, runId);
      if (data.unmapped.length) {
        this.ctx.activity.warn('report', `${data.unmapped.length} branch(es) with activity are not assigned to a region`, {
          codes: data.unmapped.map((u) => u.code),
        });
      }
      if (!opts.send) {
        finish('rendered');
      } else {
        const { sent, failed } = await this.deliver(runId, data, images, opts.recipientIds);
        const status = failed === 0 ? (sent === 0 ? 'skipped' : 'sent') : sent === 0 ? 'failed' : 'partial';
        finish(status, failed ? `${failed} message(s) failed` : sent === 0 ? 'No active recipients' : '');
        const level = status === 'sent' ? 'success' : status === 'skipped' ? 'warn' : 'error';
        this.ctx.activity.log(level, 'report', `Report ${slot.toFormat('HH:mm')} ${status}: ${sent} sent, ${failed} failed`, { runId });
        if (failed) await this.alertAdmin(`⚠️ Cardial SCM: report ${slot.toFormat('yyyy-MM-dd HH:mm')} — ${failed} message(s) failed to send.`);
      }
      return this.mapRun(this.ctx.db.prepare('SELECT * FROM report_runs WHERE id = ?').get(runId) as RunRow);
    } catch (e) {
      finish('failed', errorMessage(e));
      this.ctx.activity.error('report', `Report ${slot.toFormat('HH:mm')} failed: ${errorMessage(e)}`, { runId });
      await this.alertAdmin(`⚠️ Cardial SCM: report ${slot.toFormat('yyyy-MM-dd HH:mm')} failed — ${errorMessage(e)}`);
      throw e;
    } finally {
      this.running.delete(lockKey);
    }
  }

  /** Send a run's images to recipients through GOWA with idempotency keys. */
  async deliver(runId: number, data: ReportData, images: ReportImage[], recipientIds?: number[], attemptTag = ''): Promise<{ sent: number; failed: number }> {
    const s = this.s;
    const gowa = this.ctx.gowaClient();
    const recipients = this.ctx.master.recipients().filter((r) => (recipientIds ? recipientIds.includes(r.id) : r.active));
    const totalsFor = (key: string): Totals =>
      key === 'summary' ? data.totals : (data.regions.find((r) => `region:${r.id}` === key)?.totals ?? data.totals);
    let sent = 0;
    let failed = 0;
    let first = true;
    for (const rec of recipients) {
      for (const img of images.filter((i) => rec.images.includes(i.key))) {
        if (!first) await sleep(s['gowa.sendDelayMs'] + Math.floor(Math.random() * 500));
        first = false;
        const del = this.ctx.db
          .prepare("INSERT INTO deliveries (run_id, recipient_id, recipient_name, jid, image_key, status) VALUES (?, ?, ?, ?, ?, 'pending')")
          .run(runId, rec.id, rec.name, rec.jid, img.key);
        const delId = Number(del.lastInsertRowid);
        const key = `cardial-${data.slot}-${img.key}-${rec.jid}${attemptTag}`.replace(/[^\x21-\x7e]/g, '').slice(0, 250);
        let lastErr = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const res = await gowa.sendImage(rec.jid, img.png, {
              caption: s['report.sendCaption'] && rec.sendCaption ? this.caption(data, img.key, totalsFor(img.key)) : undefined,
              filename: `cardial-${data.date}-${data.time.replace(':', '')}-${img.key.replace(':', '-')}.png`,
              compress: s['gowa.compress'],
              idempotencyKey: key,
            });
            this.ctx.db
              .prepare("UPDATE deliveries SET status = 'sent', message_id = ?, attempts = ?, error = '', sent_at = datetime('now') WHERE id = ?")
              .run(res?.message_id ?? '', attempt, delId);
            lastErr = '';
            sent++;
            break;
          } catch (e) {
            lastErr = errorMessage(e);
            this.ctx.db.prepare('UPDATE deliveries SET attempts = ?, error = ? WHERE id = ?').run(attempt, lastErr, delId);
            if (attempt < 3) await sleep(1500 * attempt);
          }
        }
        if (lastErr) {
          this.ctx.db.prepare("UPDATE deliveries SET status = 'failed' WHERE id = ?").run(delId);
          failed++;
        }
      }
    }
    return { sent, failed };
  }

  /** Re-send a stored run (all active recipients or a subset). */
  async resend(runId: number, recipientIds?: number[]): Promise<{ sent: number; failed: number }> {
    const run = this.getRun(runId);
    if (!run?.data) throw new Error('Run not found or has no data');
    const images: ReportImage[] = [];
    for (const key of run.imageKeys) {
      const file = this.runImagePath(runId, key);
      if (file) images.push({ key, title: this.imageTitle(run.data, key), png: fs.readFileSync(file) });
    }
    if (!images.length) throw new Error('The images of this run are no longer stored');
    const result = await this.deliver(runId, run.data, images, recipientIds, `-resend${Date.now()}`);
    this.ctx.activity.info('report', `Run #${runId} re-sent: ${result.sent} sent, ${result.failed} failed`, { runId });
    return result;
  }

  async alertAdmin(message: string): Promise<void> {
    const s = this.s;
    if (!s['alerts.enabled'] || !s['alerts.adminJid'] || !s['gowa.baseUrl']) return;
    try {
      await this.ctx.gowaClient().sendMessage(s['alerts.adminJid'], message);
    } catch {
      /* alerts are best-effort */
    }
  }

  /** Remove stored images and runs older than the retention period. */
  prune(): void {
    const days = this.s['report.retentionDays'];
    const old = this.ctx.db
      .prepare("SELECT id, image_dir FROM report_runs WHERE created_at < datetime('now', ?)")
      .all(`-${days} days`) as { id: number; image_dir: string }[];
    for (const r of old) {
      if (r.image_dir && r.image_dir.startsWith(this.ctx.reportsDir)) fs.rmSync(r.image_dir, { recursive: true, force: true });
      this.ctx.db.prepare('DELETE FROM report_runs WHERE id = ?').run(r.id);
    }
  }
}
