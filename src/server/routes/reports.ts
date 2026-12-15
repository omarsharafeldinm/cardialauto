import fs from 'node:fs';
import { DateTime } from 'luxon';
import type { FastifyInstance } from 'fastify';
import { idParam, requireUser, type Services } from '../app.js';
import { HttpError } from '../services/users.js';
import type { TemplateOptions } from '../report/templates.js';
import { computeWindows } from '../report/engine.js';
import { normalizeCode } from '../lib/util.js';

export async function reportRoutes(api: FastifyInstance, { ctx, reports }: Services) {
  const opts = { preHandler: requireUser };

  /** "16:00" (today), an ISO date-time, or empty (current hour). */
  function parseSlot(v: unknown): DateTime {
    const tz = ctx.settings.get('general.timezone');
    const now = DateTime.now().setZone(tz);
    if (!v) return now.startOf('hour');
    const s = String(v);
    const hm = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (hm) return now.startOf('day').set({ hour: Number(hm[1]), minute: Number(hm[2]) });
    const dt = DateTime.fromISO(s, { setZone: true });
    if (!dt.isValid) throw new HttpError(400, 'Invalid report time');
    return dt.setZone(tz).set({ second: 0, millisecond: 0 });
  }

  api.get('/reports/runs', opts, async (req) => reports.listRuns(Math.min(Number((req.query as { limit?: string }).limit ?? 50), 500)));

  api.get('/reports/runs/:id', opts, async (req) => {
    const run = reports.getRun(idParam(req));
    if (!run) throw new HttpError(404, 'Run not found');
    return run;
  });

  api.get('/reports/runs/:id/images/:key', opts, async (req, reply) => {
    const key = String((req.params as { key: string }).key).replace(/\.png$/, '').replace('-', ':');
    const file = reports.runImagePath(idParam(req), key);
    if (!file) throw new HttpError(404, 'Image not found');
    reply.type('image/png').header('Cache-Control', 'private, max-age=86400');
    return reply.send(fs.createReadStream(file));
  });

  /** Live preview for the designer: render any template/overrides without saving or sending. */
  api.post('/reports/preview', opts, async (req) => {
    const b = (req.body ?? {}) as { source?: 'live' | 'sample'; slot?: string; keys?: string[]; overrides?: Partial<TemplateOptions>; hideZeroRows?: boolean };
    const data = reports.buildData(parseSlot(b.slot), b.source === 'live' ? 'live' : 'sample', { hideZeroRows: typeof b.hideZeroRows === 'boolean' ? b.hideZeroRows : undefined });
    // Every image can be previewed, whatever the saved send sequence.
    const all = ['summary', ...data.regions.map((r) => `region:${r.id}`)];
    const keys = Array.isArray(b.keys) && b.keys.length ? b.keys.filter((k) => all.includes(k)) : all;
    const images = await reports.renderImages(data, reports.templateOptions(b.overrides ?? {}), keys);
    return { data, images: images.map((i) => ({ key: i.key, title: i.title, dataUrl: `data:image/png;base64,${i.png.toString('base64')}` })) };
  });

  api.get('/reports/data', opts, async (req) => {
    const q = req.query as { slot?: string; source?: string };
    return reports.buildData(parseSlot(q.slot), q.source === 'sample' ? 'sample' : 'live');
  });

  /** Which orders were counted for a branch (for checking numbers with a supervisor). */
  api.get('/reports/drilldown', opts, async (req) => {
    const q = req.query as { slot?: string; code?: string };
    if (!q.code) throw new HttpError(400, 'Branch code is required');
    const slot = parseSlot(q.slot);
    const w = computeWindows(slot, reports.rules());
    const from = w.completedFrom.minus({ days: ctx.settings.get('oto.lookbackDays') }).toMillis();
    const code = normalizeCode(q.code);
    const events = ctx.store.resolvedEvents(from, slot.toMillis()).filter((e) => e.branchCode && normalizeCode(e.branchCode) === code);
    return events.map((e) => ({ ...e, at: DateTime.fromMillis(e.eventAt).setZone(ctx.settings.get('general.timezone')).toISO() }));
  });

  api.post('/reports/run', opts, async (req) => {
    const b = (req.body ?? {}) as { send?: boolean; slot?: string; recipientIds?: number[]; source?: 'live' | 'sample' };
    const run = await reports.run({
      slot: parseSlot(b.slot),
      trigger: 'manual',
      send: !!b.send,
      recipientIds: Array.isArray(b.recipientIds) && b.recipientIds.length ? b.recipientIds.map(Number) : undefined,
      source: b.source === 'sample' ? 'sample' : 'live',
    });
    ctx.activity.info('report', `${req.user!.username} ${b.send ? 'sent' : 'generated'} the ${run.slot.slice(11, 16)} report manually`, { runId: run.id });
    return run;
  });

  api.post('/reports/runs/:id/resend', opts, async (req) => {
    const ids = (req.body as { recipientIds?: number[] } | undefined)?.recipientIds;
    return reports.resend(idParam(req), Array.isArray(ids) && ids.length ? ids.map(Number) : undefined);
  });
}
