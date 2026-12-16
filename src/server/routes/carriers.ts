import fs from 'node:fs';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { idParam, requireAdmin, requireUser, type Services } from '../app.js';
import { HttpError } from '../services/users.js';
import { EMAIL, splitEmails } from '../services/settings.js';
import { errorMessage } from '../lib/util.js';
import type { Audience, CarrierDesign, CarrierProfile, DeliveryCompany } from '../../shared/carrier.js';
import type { TestResult } from '../../shared/types.js';

interface ReportBody {
  audience?: Audience;
  companyId?: number;
  reportDate?: string;
  design?: Partial<CarrierDesign>;
  notes?: string;
  format?: 'xlsx' | 'pdf';
}

const audienceOf = (v: unknown): Audience => (v === 'internal' ? 'internal' : 'external');

export async function carrierRoutes(api: FastifyInstance, { ctx, carriers }: Services) {
  const user = { preHandler: requireUser };
  const admin = { preHandler: requireAdmin };
  const log = (u: string, msg: string) => ctx.activity.info('carrier', `${u} ${msg}`);

  /* ------------------------------------------------------------ companies */
  api.get('/carriers/companies', user, async () => carriers.companies.list());
  api.get('/carriers/seen', user, async () => carriers.companies.seenCarriers());
  api.post('/carriers/companies', admin, async (req) => {
    const c = carriers.companies.create(req.body as Partial<DeliveryCompany>);
    log(req.user!.username, `added delivery company "${c.name}"`);
    return c;
  });
  api.put('/carriers/companies/:id', admin, async (req) => carriers.companies.update(idParam(req), req.body as Partial<DeliveryCompany>));
  api.delete('/carriers/companies/:id', admin, async (req) => {
    carriers.companies.delete(idParam(req));
    log(req.user!.username, `deleted delivery company #${idParam(req)}`);
    return { ok: true };
  });
  api.post('/carriers/companies/:id/merge', admin, async (req) => {
    const into = Number((req.body as { intoId?: number })?.intoId);
    const c = carriers.companies.merge(idParam(req), into);
    log(req.user!.username, `merged delivery company #${idParam(req)} into "${c.name}"`);
    return c;
  });

  /* ------------------------------------------------------------ saved layouts */
  api.get('/carriers/profiles', user, async () => carriers.profiles.list());
  api.post('/carriers/profiles', admin, async (req) => {
    const p = carriers.profiles.save(req.body as Partial<CarrierProfile>);
    log(req.user!.username, `saved report layout "${p.name}"${p.daily ? ` (daily to ${p.emails.join(', ')})` : ''}`);
    return p;
  });
  api.put('/carriers/profiles/:id', admin, async (req) => {
    const p = carriers.profiles.save(req.body as Partial<CarrierProfile>, idParam(req));
    log(req.user!.username, `updated report layout "${p.name}"`);
    return p;
  });
  api.delete('/carriers/profiles/:id', admin, async (req) => {
    carriers.profiles.delete(idParam(req));
    log(req.user!.username, `deleted report layout #${idParam(req)}`);
    return { ok: true };
  });
  /** Send one saved layout now (to its recipients, or to a test address). */
  api.post('/carriers/profiles/:id/send', admin, async (req) => {
    const p = carriers.profiles.get(idParam(req));
    if (!p) throw new HttpError(404, 'Saved layout not found');
    const b = (req.body ?? {}) as { testTo?: string; reportDate?: string };
    if (b.testTo && splitEmails(b.testTo).some((e) => !EMAIL.test(e))) throw new HttpError(400, 'Enter a valid e-mail address for the test');
    const run = await carriers.run({ trigger: 'manual', reportDate: b.reportDate || undefined, send: true, audiences: [], profiles: [p.id], testTo: b.testTo || undefined, user: req.user!.username });
    log(req.user!.username, `sent report layout "${p.name}"${b.testTo ? ` as a test to ${b.testTo}` : ''}`);
    return run;
  });

  /* ------------------------------------------------------------ data + status */
  api.get('/carriers/status', user, async () => carriers.status());

  api.post('/carriers/extract', user, async (req) => {
    if (!ctx.settings.get('oto.refreshToken')) throw new HttpError(400, 'Set the OTO refresh token in Settings → OTO first');
    const b = (req.body ?? {}) as { days?: number; full?: boolean; mode?: 'quick' | 'recent' | 'full' };
    const days = Number(b.days) || undefined;
    try {
      const r = b.mode && ['quick', 'recent', 'full'].includes(b.mode) ? await carriers.extractMode(b.mode, req.user!.username) : await carriers.extract(days, req.user!.username, !!b.full);
      const per = (r.perCompany ?? []).slice(0, 6).map((c) => `${c.company} ${c.orders}`).join(' · ');
      return {
        ok: true,
        message: `Fetched ${r.orders} orders and ${r.events} new status events in ${Math.round(r.durationMs / 1000)}s (${r.skipped ?? 0} unchanged skipped)${per ? ` — ${per}` : ''}`,
        details: { orders: r.orders, open: r.openOrders ?? 0, skipped: r.skipped ?? 0, historyRequests: r.historyRequests, events: r.events },
        perCompany: r.perCompany ?? [],
      };
    } catch (e) {
      return { ok: false, message: errorMessage(e) } satisfies TestResult;
    }
  });

  /* ------------------------------------------------------------ designer */
  api.post('/carriers/preview', user, async (req) => {
    const b = (req.body ?? {}) as ReportBody;
    return carriers.preview(audienceOf(b.audience), { companyId: b.companyId ? Number(b.companyId) : undefined, reportDate: b.reportDate || undefined, design: b.design, notes: b.notes });
  });

  const sendFile = (reply: FastifyReply, f: { name: string; type: string; content: Buffer }) =>
    reply
      .header('Content-Type', f.type)
      .header('Content-Disposition', `attachment; filename="${f.name}"`)
      .header('Cache-Control', 'no-store')
      .send(f.content);

  api.post('/carriers/export', user, async (req, reply) => {
    const b = (req.body ?? {}) as ReportBody;
    const f = await carriers.exportFile(audienceOf(b.audience), b.format === 'pdf' ? 'pdf' : 'xlsx', {
      companyId: b.companyId ? Number(b.companyId) : undefined,
      reportDate: b.reportDate || undefined,
      design: b.design,
      notes: b.notes,
    });
    log(req.user!.username, `downloaded ${f.name}`);
    return sendFile(reply, f);
  });

  /** Build (and optionally e-mail) reports now. Used by "Send now", "Send test" and "Run full daily report". */
  api.post('/carriers/send', user, async (req) => {
    const b = (req.body ?? {}) as ReportBody & { companyIds?: number[]; send?: boolean; extract?: boolean; testTo?: string; audiences?: Audience[] };
    if (b.testTo) {
      const bad = splitEmails(b.testTo).filter((e) => !EMAIL.test(e));
      if (bad.length || !splitEmails(b.testTo).length) throw new HttpError(400, 'Enter a valid e-mail address for the test');
    }
    if (b.send !== false && req.user!.role !== 'admin' && !b.testTo) throw new HttpError(403, 'Only administrators can e-mail the reports to delivery companies');
    const audiences = Array.isArray(b.audiences) && b.audiences.length ? b.audiences.map(audienceOf) : b.audience ? [audienceOf(b.audience)] : undefined;
    const companyIds = Array.isArray(b.companyIds) ? b.companyIds.map(Number) : b.companyId ? [Number(b.companyId)] : undefined;
    const run = await carriers.run({
      trigger: 'manual',
      reportDate: b.reportDate || undefined,
      extract: !!b.extract,
      send: b.send !== false,
      audiences,
      companyIds,
      designs: b.design && audiences?.length === 1 ? { [audiences[0]]: b.design } : undefined,
      notes:
        b.notes !== undefined && audiences?.length === 1
          ? audiences[0] === 'internal'
            ? { internal: b.notes }
            : { external: Object.fromEntries((companyIds ?? []).map((id) => [id, b.notes!])) }
          : undefined,
      testTo: b.testTo || undefined,
      user: req.user!.username,
    });
    log(req.user!.username, `${b.send === false ? 'built' : b.testTo ? 'sent a test of' : 'sent'} the delivery-company reports for ${run.reportDate}`);
    return run;
  });

  api.get('/carriers/runs', user, async (req) => carriers.listRuns(Math.min(Number((req.query as { limit?: string }).limit ?? 30), 200)));
  api.get('/carriers/runs/:id', user, async (req) => {
    const run = carriers.getRun(idParam(req));
    if (!run) throw new HttpError(404, 'Run not found');
    return run;
  });
  api.get('/carriers/runs/:id/files/:name', user, async (req, reply) => {
    const name = String((req.params as { name: string }).name);
    const file = carriers.runFile(idParam(req), name);
    if (!file) throw new HttpError(404, 'File not found');
    reply
      .header('Content-Type', name.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="${name}"`);
    return reply.send(fs.createReadStream(file));
  });

  /* ------------------------------------------------------------ Brevo */
  api.post('/integrations/brevo/test', admin, async (req) => {
    const b = (req.body ?? {}) as { apiKey?: string; baseUrl?: string };
    const started = Date.now();
    try {
      const acc = await carriers.brevo({ apiKey: b.apiKey || undefined, baseUrl: b.baseUrl || undefined }).account();
      const credits = acc.plan?.map((p) => `${p.type ?? 'plan'}${p.credits !== undefined ? ` (${p.credits} credits)` : ''}`).join(', ');
      return { ok: true, message: `Connected to Brevo as ${acc.companyName || acc.email || 'your account'}${credits ? ` — ${credits}` : ''}`, durationMs: Date.now() - started, details: { email: acc.email ?? '' } } satisfies TestResult;
    } catch (e) {
      return { ok: false, message: errorMessage(e), durationMs: Date.now() - started } satisfies TestResult;
    }
  });

  api.post('/integrations/brevo/send-test', admin, async (req) => {
    const to = splitEmails((req.body as { to?: string })?.to);
    if (!to.length || to.some((e) => !EMAIL.test(e))) throw new HttpError(400, 'Enter a valid e-mail address');
    const s = ctx.settings.all();
    if (!s['brevo.senderEmail']) return { ok: false, message: 'Set the sender e-mail first (it must be a verified sender in Brevo)' } satisfies TestResult;
    const started = Date.now();
    try {
      const r = await carriers.brevo().send({
        sender: { email: s['brevo.senderEmail'], name: s['brevo.senderName'] || 'Cardial SCM' },
        to: to.map((email) => ({ email })),
        subject: 'Cardial SCM Automation — Brevo test',
        htmlContent: `<div style="font-family:Tahoma,Arial;padding:20px"><h2 style="color:#1D213B">✓ Brevo is connected</h2><p>This test e-mail was sent by Cardial SCM Automation. The daily delivery-company reports will be sent from <b>${s['brevo.senderEmail']}</b>.</p><p dir="rtl">تم ربط Brevo بنجاح، وسيتم إرسال تقارير شركات الشحن اليومية من هذا البريد.</p></div>`,
        tags: ['test'],
      });
      return { ok: true, message: `Test e-mail sent to ${to.join(', ')}${r.messageId ? ` (id ${r.messageId})` : ''}`, durationMs: Date.now() - started } satisfies TestResult;
    } catch (e) {
      return { ok: false, message: errorMessage(e), durationMs: Date.now() - started } satisfies TestResult;
    }
  });
}
