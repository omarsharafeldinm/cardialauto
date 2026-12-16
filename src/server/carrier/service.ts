import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';
import type { AppContext } from '../context.js';
import { getState, setState } from '../db/database.js';
import { errorMessage, fillTemplate, normalizeCode } from '../lib/util.js';
import { splitEmails } from '../services/settings.js';
import { HttpError } from '../services/users.js';
import {
  normalizeDesign, type Audience, type CarrierAnalysis, type CarrierDesign, type CarrierOverview, type CarrierProfile, type CarrierRun, type CarrierRunItem, type DeliveryCompany,
} from '../../shared/carrier.js';
import { analyzeCarrier, attachPrevious, buildOverview, type BranchInfo } from './analysis.js';
import { BrevoClient } from './brevo.js';
import { buildWorkbook, type CompanyData } from './excel.js';
import { deriveExtras, extractCarrierData, type ExtractResult, type StatusRules } from './extract.js';
import { carrierEmailHtml, carrierReportHtml, internalReportHtml, overviewEmailHtml } from './html.js';
import { CompanyRepo, ProfileRepo, ShipmentRepo } from './repo.js';

export interface ReportFile {
  name: string;
  type: string;
  content: Buffer;
}

export interface CarrierRunOptions {
  trigger: 'schedule' | 'manual';
  /** yyyy-MM-dd; default yesterday. */
  reportDate?: string;
  /** Pull fresh data from OTO first. */
  extract?: boolean;
  send?: boolean;
  audiences?: Audience[];
  /** Only these companies (external) — the internal report always covers every active company. */
  companyIds?: number[];
  /** Designer overrides used for this run only. */
  designs?: Partial<Record<Audience, Partial<CarrierDesign>>>;
  notes?: { internal?: string; external?: Record<number, string> };
  /** Saved layouts to send: true = every daily one (scheduled run), or a list of ids. */
  profiles?: boolean | number[];
  /** Send everything to this address only (a test), instead of the real recipients. */
  testTo?: string;
  user?: string;
}

interface RunRow {
  id: number;
  report_date: string;
  trigger: string;
  status: string;
  error: string;
  extract_json: string | null;
  created_at: string;
  finished_at: string | null;
}

interface ItemRow {
  id: number;
  run_id: number;
  audience: string;
  profile_id: number | null;
  company_id: number | null;
  company_name: string;
  status: string;
  email_to: string;
  message_id: string;
  error: string;
  files: string;
  kpis_json: string | null;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class CarrierService {
  readonly companies: CompanyRepo;
  readonly shipments: ShipmentRepo;
  readonly profiles: ProfileRepo;
  private extracting: Promise<ExtractResult> | null = null;
  private running: Promise<CarrierRun> | null = null;
  progress = '';

  constructor(private ctx: AppContext) {
    this.companies = new CompanyRepo(ctx.db);
    this.shipments = new ShipmentRepo(ctx.db);
    this.profiles = new ProfileRepo(ctx.db);
    this.backfill();
  }

  /** Fill the delivery-side columns (attempts, returns…) of shipments stored before they existed. */
  private backfill(): void {
    if (getState<number>(this.ctx.db, 'carrier.derivedVersion', 0) >= 2) return;
    const ids = this.shipments.historyIds();
    const events = this.shipments.eventsFor(ids);
    this.ctx.db.transaction(() => {
      for (const id of ids) this.shipments.setExtras(id, deriveExtras(events.get(id) ?? []));
    })();
    setState(this.ctx.db, 'carrier.derivedVersion', 2);
  }

  get dir(): string {
    return path.join(this.ctx.env.dataDir, 'carrier');
  }

  rules(): StatusRules {
    const s = this.ctx.settings.all();
    return { awaiting: s['carrier.awaitingStatuses'], collected: s['carrier.collectedStatuses'], canceled: s['carrier.canceledStatuses'] };
  }

  design(audience: Audience, override?: Partial<CarrierDesign>): CarrierDesign {
    const saved = normalizeDesign(this.ctx.settings.get(audience === 'internal' ? 'carrier.internalDesign' : 'carrier.externalDesign'), audience);
    return override ? normalizeDesign({ ...saved, ...override }, audience) : saved;
  }

  brevoReady(): boolean {
    const s = this.ctx.settings.all();
    return !!s['brevo.apiKey'] && !!s['brevo.senderEmail'];
  }

  brevo(overrides: { apiKey?: string; baseUrl?: string } = {}): BrevoClient {
    const s = this.ctx.settings.all();
    return new BrevoClient({ apiKey: overrides.apiKey || s['brevo.apiKey'], baseUrl: overrides.baseUrl || s['brevo.baseUrl'] });
  }

  /* ------------------------------------------------------------ data */

  /** Pull orders + status history from OTO (shared if one is already running). */
  /**
   * quick  — orders changed in the last 2 days + all open orders, unchanged history kept;
   * recent — the configured days (10) + all open orders, unchanged history kept;
   * full   — the full-fetch days (30) + all open orders, every history fetched again.
   */
  extractMode(mode: 'quick' | 'recent' | 'full', user?: string): Promise<ExtractResult> {
    const s = this.ctx.settings.all();
    if (mode === 'full') return this.extract(s['carrier.fullFetchDays'], user, true);
    return this.extract(mode === 'quick' ? 2 : s['carrier.lookbackDays'], user, false);
  }

  fullDue(now: DateTime): boolean {
    const s = this.ctx.settings.all();
    if (!s['carrier.fullFetchEnabled']) return false;
    const [h, m] = s['carrier.fullFetchTime'].split(':').map(Number);
    if (now < now.startOf('day').set({ hour: h, minute: m })) return false;
    return getState<string>(this.ctx.db, 'carrier.lastFullDay', '') !== now.toFormat('yyyy-MM-dd');
  }

  markFullDone(now: DateTime): void {
    setState(this.ctx.db, 'carrier.lastFullDay', now.toFormat('yyyy-MM-dd'));
  }

  isExtracting(): boolean {
    return !!this.extracting;
  }

  nextFullAt(now: DateTime): string | null {
    const s = this.ctx.settings.all();
    if (!s['carrier.fullFetchEnabled']) return null;
    const [h, m] = s['carrier.fullFetchTime'].split(':').map(Number);
    const today = now.startOf('day').set({ hour: h, minute: m });
    const done = getState<string>(this.ctx.db, 'carrier.lastFullDay', '') === now.toFormat('yyyy-MM-dd');
    return (today > now && !done ? today : today.plus({ days: 1 })).toISO();
  }

  extract(days?: number, user?: string, full = false): Promise<ExtractResult> {
    if (this.extracting) return this.extracting;
    const s = this.ctx.settings.all();
    // At least far enough back for the trend chart.
    const d = Math.max(1, Math.min(60, days ?? Math.max(s['carrier.lookbackDays'], s['carrier.trendDays'] + 1)));
    this.extracting = extractCarrierData(this.ctx.otoClient(), this.shipments, this.companies, {
      historyTimezone: s['oto.historyTimezone'],
      days: d,
      batchSize: 100,
      rules: this.rules(),
      openStatuses: s['carrier.openStatuses'],
      concurrency: 4,
      full,
      onProgress: (m) => (this.progress = m),
    })
      .then((r) => {
        setState(this.ctx.db, 'carrier.lastExtractAt', Date.now());
        if (full) setState(this.ctx.db, 'carrier.lastFullAt', Date.now());
        setState(this.ctx.db, 'carrier.lastExtract', { ...r, days: d });
        setState(this.ctx.db, 'carrier.extractError', null);
        const per = (r.perCompany ?? []).map((c) => `${c.company} ${c.orders}`).join(', ');
        this.ctx.activity.success(
          'carrier',
          `${user ? `${user}: ` : ''}Extracted ${r.orders} orders (${d} days + ${r.openOrders ?? 0} open), ${r.historyRequests} history requests, ${r.skipped ?? 0} unchanged — ${per}`,
          { orders: r.orders, events: r.events, skipped: r.skipped, durationMs: r.durationMs },
        );
        return r;
      })
      .catch((e) => {
        setState(this.ctx.db, 'carrier.extractError', errorMessage(e));
        this.ctx.activity.error('carrier', `Delivery-company data extraction failed: ${errorMessage(e)}`);
        throw e;
      })
      .finally(() => {
        this.extracting = null;
        this.progress = '';
      });
    return this.extracting;
  }

  /** Imported stores with their region and supervisor, keyed by normalised store code. */
  branchInfo(lang: 'ar' | 'en'): Map<string, BranchInfo> {
    const regions = new Map(this.ctx.master.regions().map((r) => [r.id, lang === 'en' && r.nameEn ? r.nameEn : r.name]));
    const sups = new Map(this.ctx.master.supervisors().map((s) => [s.id, s.name]));
    const out = new Map<string, BranchInfo>();
    for (const b of this.ctx.master.branches()) {
      out.set(normalizeCode(b.code), {
        name: (lang === 'en' && b.nameEn ? b.nameEn : b.name) || b.otoName || b.code,
        region: b.regionId ? (regions.get(b.regionId) ?? '') : '',
        supervisor: b.supervisorId ? (sups.get(b.supervisorId) ?? '') : '',
      });
    }
    return out;
  }

  /** The day analysed (yesterday by default) and the moment of the "awaiting now" snapshot. */
  period(reportDate?: string): { reportDate: string; asOf: DateTime } {
    const s = this.ctx.settings.all();
    const tz = s['general.timezone'];
    const now = DateTime.now().setZone(tz);
    const day = reportDate ? DateTime.fromISO(reportDate, { zone: tz }) : now.minus({ days: 1 });
    if (!day.isValid) throw new HttpError(400, 'Invalid report date, expected yyyy-MM-dd');
    if (day.startOf('day') > now.startOf('day')) throw new HttpError(400, 'The report date cannot be in the future');
    const [h, m] = s['carrier.time'].split(':').map(Number);
    const snapshot = day.plus({ days: 1 }).startOf('day').set({ hour: h, minute: m });
    return { reportDate: day.toFormat('yyyy-MM-dd'), asOf: snapshot < now ? snapshot : now };
  }

  analyze(company: DeliveryCompany, reportDate: string, asOf: DateTime, lang: 'ar' | 'en', branches = this.branchInfo(lang)): CarrierAnalysis {
    const s = this.ctx.settings.all();
    const tz = s['general.timezone'];
    const from = DateTime.fromISO(reportDate, { zone: tz }).minus({ days: s['carrier.trendDays'] + 2 }).toMillis();
    const base = {
      company: { id: company.id, key: company.key, name: company.name, nameAr: company.nameAr, color: company.color },
      slaHours: company.slaHours ?? s['carrier.slaHours'],
      shipments: this.shipments.forAliases(company.aliases, from),
      branches,
      timezone: tz,
      cutoff: s['carrier.cutoff'],
      trendDays: s['carrier.trendDays'],
    };
    const cur = analyzeCarrier({ ...base, reportDate, asOf });
    // The previous report is rebuilt from the same history, so the comparison works from day one.
    const prevDate = DateTime.fromISO(reportDate, { zone: tz }).minus({ days: 1 }).toFormat('yyyy-MM-dd');
    const prev = analyzeCarrier({ ...base, reportDate: prevDate, asOf: asOf.minus({ days: 1 }) });
    return attachPrevious(cur, prev, base.shipments);
  }

  /** Analyses of every active company that has something to report. */
  analyzeAll(reportDate: string, asOf: DateTime, lang: 'ar' | 'en'): CarrierAnalysis[] {
    const branches = this.branchInfo(lang);
    return this.companies
      .list()
      .filter((c) => c.active)
      .map((c) => this.analyze(c, reportDate, asOf, lang, branches))
      .filter((a) => a.kpis.awaitingNow || a.kpis.collectedDay || a.kpis.createdDay || a.trend.some((t) => t.collected || t.created));
  }

  companyData(a: CarrierAnalysis, design: CarrierDesign): CompanyData {
    const company = this.companies.get(a.company.id);
    const wants = (id: string) => design.sheets.some((s) => s.id === id && s.enabled);
    const from = DateTime.fromISO(a.reportDate, { zone: a.timezone }).minus({ days: 1 }).toMillis();
    const orders = company && (wants('orders') || wants('history')) ? this.shipments.ordersFor(company.aliases, from) : [];
    const events = wants('history') ? this.shipments.events(orders.map((o) => o.orderId)) : [];
    return { analysis: a, orders: wants('orders') ? orders : [], events };
  }

  /* ------------------------------------------------------------ files */

  fileBase(audience: Audience, reportDate: string, a?: CarrierAnalysis): string {
    return audience === 'internal' ? `cardial-pickup-internal-${reportDate}` : `cardial-pickup-${a?.company.key ?? 'company'}-${reportDate}`;
  }

  async externalFiles(a: CarrierAnalysis, design: CarrierDesign, notes: string | undefined, formats: { xlsx: boolean; pdf: boolean }): Promise<ReportFile[]> {
    const base = this.fileBase('external', a.reportDate, a);
    const out: ReportFile[] = [];
    if (formats.xlsx) out.push({ name: `${base}.xlsx`, type: XLSX, content: await buildWorkbook({ design, companies: [this.companyData(a, design)], notes }) });
    if (formats.pdf) out.push({ name: `${base}.pdf`, type: 'application/pdf', content: await this.ctx.renderer.pdf(carrierReportHtml(a, design, notes)) });
    return out;
  }

  async internalFiles(list: CarrierAnalysis[], overview: CarrierOverview, design: CarrierDesign, notes: string | undefined, formats: { xlsx: boolean; pdf: boolean }): Promise<ReportFile[]> {
    const base = this.fileBase('internal', overview.reportDate);
    const out: ReportFile[] = [];
    if (formats.xlsx) out.push({ name: `${base}.xlsx`, type: XLSX, content: await buildWorkbook({ design, companies: list.map((a) => this.companyData(a, design)), overview, notes }) });
    if (formats.pdf) out.push({ name: `${base}.pdf`, type: 'application/pdf', content: await this.ctx.renderer.pdf(internalReportHtml(overview, list, design, notes)) });
    return out;
  }

  /** Preview HTML for the designer (no files, no e-mail). */
  preview(audience: Audience, opts: { companyId?: number; reportDate?: string; design?: Partial<CarrierDesign>; notes?: string }) {
    const design = this.design(audience, opts.design);
    const { reportDate, asOf } = this.period(opts.reportDate);
    if (audience === 'internal') {
      const list = this.analyzeAll(reportDate, asOf, design.language);
      const overview = buildOverview(reportDate, asOf.toISO()!, list);
      return { html: internalReportHtml(overview, list, design, opts.notes), reportDate, overview, analysis: null };
    }
    const company = opts.companyId ? this.companies.get(opts.companyId) : this.companies.list().find((c) => c.active);
    if (!company) throw new HttpError(404, 'No delivery company yet. Extract the OTO data first.');
    const a = this.analyze(company, reportDate, asOf, design.language);
    return { html: carrierReportHtml(a, design, opts.notes), reportDate, overview: null, analysis: a };
  }

  /** One file for download from the designer. */
  async exportFile(audience: Audience, format: 'xlsx' | 'pdf', opts: { companyId?: number; reportDate?: string; design?: Partial<CarrierDesign>; notes?: string }): Promise<ReportFile> {
    const design = this.design(audience, opts.design);
    const { reportDate, asOf } = this.period(opts.reportDate);
    const formats = { xlsx: format === 'xlsx', pdf: format === 'pdf' };
    if (audience === 'internal') {
      const list = this.analyzeAll(reportDate, asOf, design.language);
      return (await this.internalFiles(list, buildOverview(reportDate, asOf.toISO()!, list), design, opts.notes, formats))[0];
    }
    const company = opts.companyId ? this.companies.get(opts.companyId) : null;
    if (!company) throw new HttpError(400, 'Choose a delivery company');
    return (await this.externalFiles(this.analyze(company, reportDate, asOf, design.language), design, opts.notes, formats))[0];
  }

  /* ------------------------------------------------------------ runs */

  isRunning(): boolean {
    return !!this.running;
  }

  run(opts: CarrierRunOptions): Promise<CarrierRun> {
    if (this.running) throw new HttpError(409, 'A delivery-company report is already being prepared. Try again in a minute.');
    this.running = this.doRun(opts).finally(() => (this.running = null));
    return this.running;
  }

  private async doRun(opts: CarrierRunOptions): Promise<CarrierRun> {
    const s = this.ctx.settings.all();
    const { reportDate, asOf } = this.period(opts.reportDate);
    const runId = Number(this.ctx.db.prepare("INSERT INTO carrier_runs (report_date, trigger, status) VALUES (?, ?, 'running')").run(reportDate, opts.trigger).lastInsertRowid);
    const audiences = opts.audiences ?? (['external', 'internal'] as Audience[]);
    const dir = path.join(this.dir, String(runId));
    fs.mkdirSync(dir, { recursive: true });
    const formats = { xlsx: s['carrier.attachExcel'], pdf: s['carrier.attachPdf'] };
    if (!formats.xlsx && !formats.pdf) formats.xlsx = true;
    let failures = 0;
    try {
      let extract: ExtractResult | null = null;
      if (opts.extract) {
        extract = await this.extract(undefined, opts.user);
        this.ctx.db.prepare('UPDATE carrier_runs SET extract_json = ? WHERE id = ?').run(JSON.stringify(extract), runId);
      }
      const canMail = opts.send && this.brevoReady();
      if (opts.send && !this.brevoReady()) this.ctx.activity.warn('carrier', 'Delivery-company reports were built but not e-mailed: set up Brevo in Settings first');
      const sender = { email: s['brevo.senderEmail'], name: s['brevo.senderName'] || 'Cardial SCM' };
      const replyTo = s['brevo.replyTo'] ? { email: s['brevo.replyTo'] } : undefined;
      const defaultCc = splitEmails(s['brevo.defaultCc']);
      const test = opts.testTo ? splitEmails(opts.testTo) : null;

      const addItem = (audience: Audience, company: { id: number | null; name: string }, status: CarrierRunItem['status'], extra: Partial<{ to: string[]; messageId: string; error: string; files: string[]; kpis: unknown; profileId: number }>) => {
        this.ctx.db
          .prepare('INSERT INTO carrier_run_items (run_id, audience, profile_id, company_id, company_name, status, email_to, message_id, error, files, kpis_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(runId, audience, extra.profileId ?? null, company.id, company.name, status, JSON.stringify(extra.to ?? []), extra.messageId ?? '', extra.error ?? '', JSON.stringify(extra.files ?? []), extra.kpis ? JSON.stringify(extra.kpis) : null);
      };
      const save = (files: ReportFile[]) => {
        for (const f of files) fs.writeFileSync(path.join(dir, f.name), f.content);
        return files.map((f) => f.name);
      };

      /* external: one report per company */
      if (audiences.includes('external')) {
        const design = this.design('external', opts.designs?.external);
        const branches = this.branchInfo(design.language);
        let list = this.companies.list().filter((c) => c.active);
        if (opts.companyIds?.length) list = list.filter((c) => opts.companyIds!.includes(c.id));
        for (const company of list) {
          const label = { id: company.id, name: company.name };
          try {
            const a = this.analyze(company, reportDate, asOf, design.language, branches);
            const active = a.kpis.awaitingNow || a.kpis.collectedDay || a.kpis.createdDay;
            if (!active && !opts.companyIds?.length) {
              addItem('external', label, 'skipped', { error: 'No shipments to report', kpis: a.kpis });
              continue;
            }
            const notes = opts.notes?.external?.[company.id];
            const files = await this.externalFiles(a, design, notes, formats);
            const names = save(files);
            const to = test ?? company.emails;
            const wantMail = canMail && (test ? true : s['carrier.sendExternal'] && company.sendEmail);
            if (!wantMail || !to.length) {
              addItem('external', label, 'built', { files: names, kpis: a.kpis, error: opts.send && !to.length ? 'No e-mail address for this company' : '' });
              continue;
            }
            const name = design.language === 'ar' && company.nameAr ? company.nameAr : company.name;
            const sent = await this.brevo().send({
              sender,
              replyTo,
              to: to.map((email) => ({ email })),
              cc: test ? [] : splitEmails([...company.cc, ...defaultCc]).filter((e) => !to.includes(e)).map((email) => ({ email })),
              subject: (test ? '[TEST] ' : '') + fillTemplate(s['carrier.emailSubject'], { company: name, date: reportDate }),
              htmlContent: carrierEmailHtml(a, design, notes, names),
              attachments: files.map((f) => ({ name: f.name, content: f.content })),
              tags: ['carrier-report', company.key],
            });
            addItem('external', label, 'sent', { to, messageId: sent.messageId, files: names, kpis: a.kpis });
          } catch (e) {
            failures++;
            addItem('external', label, 'failed', { error: errorMessage(e) });
            this.ctx.activity.error('carrier', `${company.name} report failed: ${errorMessage(e)}`);
          }
        }
      }

      /* internal: every company in one report */
      if (audiences.includes('internal')) {
        const label = { id: null, name: 'Cardial (internal)' };
        try {
          const design = this.design('internal', opts.designs?.internal);
          const list = this.analyzeAll(reportDate, asOf, design.language);
          const overview = buildOverview(reportDate, asOf.toISO()!, list);
          const files = await this.internalFiles(list, overview, design, opts.notes?.internal, formats);
          const names = save(files);
          const to = test ?? splitEmails(s['carrier.internalEmails']);
          if (canMail && to.length && (test || s['carrier.sendInternal'])) {
            const sent = await this.brevo().send({
              sender,
              replyTo,
              to: to.map((email) => ({ email })),
              subject: (test ? '[TEST] ' : '') + fillTemplate(s['carrier.internalSubject'], { date: reportDate, company: '' }),
              htmlContent: overviewEmailHtml(overview, design, opts.notes?.internal, list, names),
              attachments: files.map((f) => ({ name: f.name, content: f.content })),
              tags: ['carrier-report', 'internal'],
            });
            addItem('internal', label, 'sent', { to, messageId: sent.messageId, files: names, kpis: overview.totals });
          } else {
            addItem('internal', label, 'built', { files: names, kpis: overview.totals, error: opts.send && !to.length ? 'No internal recipients set' : '' });
          }
        } catch (e) {
          failures++;
          addItem('internal', label, 'failed', { error: errorMessage(e) });
          this.ctx.activity.error('carrier', `Internal delivery-company report failed: ${errorMessage(e)}`);
        }
      }

      /* saved layouts with their own recipients */
      const profiles = opts.profiles === true ? this.profiles.list().filter((p) => p.daily) : Array.isArray(opts.profiles) ? this.profiles.list().filter((p) => (opts.profiles as number[]).includes(p.id)) : [];
      for (const p of profiles) {
        try {
          const r = await this.sendProfile(p, reportDate, asOf, { send: !!opts.send && this.brevoReady(), testTo: opts.testTo, formats, dir });
          for (const it of r) addItem(p.audience, { id: it.companyId, name: `${p.name}${it.companyName ? ` — ${it.companyName}` : ''}` }, it.status, { ...it, profileId: p.id });
        } catch (e) {
          failures++;
          addItem(p.audience, { id: null, name: p.name }, 'failed', { error: errorMessage(e), profileId: p.id });
          this.ctx.activity.error('carrier', `Saved layout "${p.name}" failed: ${errorMessage(e)}`);
        }
      }

      const status = failures ? 'partial' : 'done';
      this.ctx.db.prepare("UPDATE carrier_runs SET status = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(status, runId);
      const run = this.getRun(runId)!;
      const sent = run.items.filter((i) => i.status === 'sent').length;
      this.ctx.activity[failures ? 'warn' : 'success'](
        'carrier',
        `Delivery-company reports for ${reportDate}: ${run.items.filter((i) => i.status !== 'skipped').length} built, ${sent} e-mailed${failures ? `, ${failures} failed` : ''}${opts.testTo ? ' (test)' : ''}`,
        { runId },
      );
      return run;
    } catch (e) {
      this.ctx.db.prepare("UPDATE carrier_runs SET status = 'failed', error = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(errorMessage(e), runId);
      this.ctx.activity.error('carrier', `Delivery-company reports for ${reportDate} failed: ${errorMessage(e)}`, { runId });
      throw e;
    }
  }

  /** Build and (optionally) e-mail one saved layout: one combined file, or one per company. */
  async sendProfile(
    p: CarrierProfile,
    reportDate: string,
    asOf: DateTime,
    o: { send: boolean; testTo?: string; formats: { xlsx: boolean; pdf: boolean }; dir: string },
  ): Promise<Array<{ status: CarrierRunItem['status']; companyId: number | null; companyName: string; to?: string[]; messageId?: string; files: string[]; error?: string }>> {
    const s = this.ctx.settings.all();
    const design = p.design;
    let list = this.analyzeAll(reportDate, asOf, design.language);
    if (p.companyIds.length) list = list.filter((a) => p.companyIds.includes(a.company.id));
    const slug = p.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || `layout-${p.id}`;
    const groups = p.perCompany ? list.map((a) => [a]) : [list];
    const to = o.testTo ? splitEmails(o.testTo) : p.emails;
    const out = [];
    for (const group of groups) {
      if (!group.length) continue;
      const one = group.length === 1 && p.perCompany ? group[0] : null;
      const overview = buildOverview(reportDate, asOf.toISO()!, group);
      const base = `${slug}${one ? `-${one.company.key}` : ''}-${reportDate}`;
      const files: ReportFile[] = [];
      if (o.formats.xlsx) files.push({ name: `${base}.xlsx`, type: XLSX, content: await buildWorkbook({ design, companies: group.map((a) => this.companyData(a, design)), overview }) });
      if (o.formats.pdf)
        files.push({ name: `${base}.pdf`, type: 'application/pdf', content: await this.ctx.renderer.pdf(one ? carrierReportHtml(one, design) : internalReportHtml(overview, group, design)) });
      for (const f of files) fs.writeFileSync(path.join(o.dir, f.name), f.content);
      const names = files.map((f) => f.name);
      const label = { companyId: one?.company.id ?? null, companyName: one?.company.name ?? '' };
      if (!o.send || !to.length) {
        out.push({ status: 'built' as const, ...label, files: names });
        continue;
      }
      const cname = one ? (design.language === 'ar' && one.company.nameAr ? one.company.nameAr : one.company.name) : p.name;
      const sent = await this.brevo().send({
        sender: { email: s['brevo.senderEmail'], name: s['brevo.senderName'] || 'Cardial SCM' },
        replyTo: s['brevo.replyTo'] ? { email: s['brevo.replyTo'] } : undefined,
        to: to.map((email) => ({ email })),
        subject: (o.testTo ? '[TEST] ' : '') + fillTemplate(p.subject || `${p.name} — {date}`, { company: cname, date: reportDate }),
        htmlContent: one ? carrierEmailHtml(one, design, undefined, names) : overviewEmailHtml(overview, design, undefined, group, names),
        attachments: files.map((f) => ({ name: f.name, content: f.content })),
        tags: ['carrier-report', 'saved-layout'],
      });
      out.push({ status: 'sent' as const, ...label, to, messageId: sent.messageId, files: names });
    }
    if (!o.testTo && out.some((x) => x.status === 'sent')) this.profiles.markSent(p.id);
    if (!out.length) out.push({ status: 'skipped' as const, companyId: null, companyName: '', files: [], error: 'No company has shipments to report' });
    return out;
  }

  private mapRun(r: RunRow): CarrierRun {
    const items = (this.ctx.db.prepare('SELECT * FROM carrier_run_items WHERE run_id = ? ORDER BY id').all(r.id) as ItemRow[]).map(
      (i): CarrierRunItem => ({
        id: i.id,
        audience: i.audience as Audience,
        profileId: i.profile_id,
        companyId: i.company_id,
        companyName: i.company_name,
        status: i.status as CarrierRunItem['status'],
        emailTo: JSON.parse(i.email_to),
        messageId: i.message_id,
        error: i.error,
        files: JSON.parse(i.files),
        kpis: i.kpis_json ? JSON.parse(i.kpis_json) : null,
      }),
    );
    return {
      id: r.id,
      reportDate: r.report_date,
      trigger: r.trigger as CarrierRun['trigger'],
      status: r.status as CarrierRun['status'],
      error: r.error,
      createdAt: r.created_at,
      finishedAt: r.finished_at,
      extract: r.extract_json ? JSON.parse(r.extract_json) : null,
      items,
    };
  }

  listRuns(limit = 30): CarrierRun[] {
    return (this.ctx.db.prepare('SELECT * FROM carrier_runs ORDER BY id DESC LIMIT ?').all(limit) as RunRow[]).map((r) => this.mapRun(r));
  }

  getRun(id: number): CarrierRun | null {
    const r = this.ctx.db.prepare('SELECT * FROM carrier_runs WHERE id = ?').get(id) as RunRow | undefined;
    return r ? this.mapRun(r) : null;
  }

  /** Path of a stored report file, only if it belongs to that run. */
  runFile(runId: number, name: string): string | null {
    const run = this.getRun(runId);
    if (!run || !run.items.some((i) => i.files.includes(name))) return null;
    const file = path.join(this.dir, String(runId), path.basename(name));
    return fs.existsSync(file) ? file : null;
  }

  /** Is the daily run due (time reached, not yet done today)? */
  due(now: DateTime): boolean {
    const s = this.ctx.settings.all();
    if (!s['carrier.enabled'] || !s['carrier.days'].includes(now.weekday % 7)) return false;
    const [h, m] = s['carrier.time'].split(':').map(Number);
    if (now < now.startOf('day').set({ hour: h, minute: m })) return false;
    return getState<string>(this.ctx.db, 'carrier.lastDay', '') !== now.toFormat('yyyy-MM-dd');
  }

  markDone(now: DateTime): void {
    setState(this.ctx.db, 'carrier.lastDay', now.toFormat('yyyy-MM-dd'));
  }

  nextRunAt(now: DateTime): string | null {
    const s = this.ctx.settings.all();
    if (!s['carrier.enabled'] || !s['carrier.days'].length) return null;
    const [h, m] = s['carrier.time'].split(':').map(Number);
    for (let i = 0; i < 8; i++) {
      const d = now.plus({ days: i }).startOf('day').set({ hour: h, minute: m });
      if (!s['carrier.days'].includes(d.weekday % 7)) continue;
      if (i === 0 && (d < now || getState<string>(this.ctx.db, 'carrier.lastDay', '') === d.toFormat('yyyy-MM-dd'))) continue;
      return d.toISO();
    }
    return null;
  }

  status() {
    const tz = this.ctx.settings.get('general.timezone');
    return {
      ...this.shipments.stats(),
      companies: this.companies.list().length,
      lastExtractAt: getState<number>(this.ctx.db, 'carrier.lastExtractAt', 0) || null,
      lastExtract: getState<unknown>(this.ctx.db, 'carrier.lastExtract', null),
      extractError: getState<string | null>(this.ctx.db, 'carrier.extractError', null),
      extracting: !!this.extracting,
      running: !!this.running,
      progress: this.progress,
      nextRunAt: this.nextRunAt(DateTime.now().setZone(tz)),
      nextFullAt: this.nextFullAt(DateTime.now().setZone(tz)),
      lastFullAt: getState<number>(this.ctx.db, 'carrier.lastFullAt', 0) || null,
      brevoReady: this.brevoReady(),
      lastRun: this.listRuns(1)[0] ?? null,
    };
  }

  prune(): void {
    const days = this.ctx.settings.get('carrier.retentionDays');
    this.shipments.prune(Date.now() - days * 86400_000);
    const old = this.ctx.db.prepare("SELECT id FROM carrier_runs WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)").all(`-${Math.max(7, days)} days`) as { id: number }[];
    for (const r of old) {
      fs.rmSync(path.join(this.dir, String(r.id)), { recursive: true, force: true });
      this.ctx.db.prepare('DELETE FROM carrier_runs WHERE id = ?').run(r.id);
    }
  }
}
