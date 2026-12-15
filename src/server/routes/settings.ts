import type { FastifyInstance } from 'fastify';
import { requireAdmin, requireUser, type Services } from '../app.js';
import { OTO_STATUSES } from '../../shared/otoStatuses.js';
import { templateInfo } from '../report/templates.js';
import { FONTS } from '../report/assets.js';
import { SECRET_KEYS, type SettingKey } from '../../shared/settings.js';

/** Settings that regular users may change (report design); everything else needs an admin. */
const USER_EDITABLE_PREFIXES = ['report.'];

export async function settingsRoutes(api: FastifyInstance, { ctx }: Services) {
  api.get('/settings', { preHandler: requireUser }, async () => ctx.settings.publicView());

  api.put('/settings', { preHandler: requireUser }, async (req, reply) => {
    const patch = (req.body ?? {}) as Partial<Record<SettingKey, unknown>>;
    const keys = Object.keys(patch);
    if (req.user!.role !== 'admin' && keys.some((k) => !USER_EDITABLE_PREFIXES.some((p) => k.startsWith(p)))) {
      return reply.status(403).send({ error: 'Only administrators can change integration and schedule settings' });
    }
    const changed = ctx.settings.update(patch);
    if (changed.length) {
      ctx.activity.info('settings', `${req.user!.username} updated ${changed.length} setting(s)`, {
        keys: changed.map((k) => ((SECRET_KEYS as string[]).includes(k) ? `${k} (secret)` : k)),
      });
    }
    return ctx.settings.publicView();
  });

  api.get('/meta', { preHandler: requireUser }, async () => ({
    statuses: OTO_STATUSES,
    templates: templateInfo(),
    fonts: FONTS.map(({ id, name }) => ({ id, name })),
    timezones: Intl.supportedValuesOf('timeZone'),
    version: process.env.npm_package_version ?? '1.0.0',
  }));

  api.get('/activity', { preHandler: requireUser }, async (req) => {
    const q = req.query as { limit?: string; category?: string; level?: string };
    return ctx.activity.list({ limit: Number(q.limit ?? 200), category: q.category || undefined, level: q.level || undefined });
  });

  /** Export everything except secrets and users, for backup or moving to another server. */
  api.get('/backup', { preHandler: requireAdmin }, async (req, reply) => {
    const s = ctx.settings.all() as unknown as Record<string, unknown>;
    const settings = Object.fromEntries(Object.entries(s).filter(([k]) => !(SECRET_KEYS as string[]).includes(k)));
    reply.header('Content-Disposition', 'attachment; filename="cardial-scm-backup.json"');
    return {
      exportedAt: new Date().toISOString(),
      settings,
      regions: ctx.master.regions(),
      supervisors: ctx.master.supervisors(),
      branches: ctx.master.branches(),
      recipients: ctx.master.recipients(),
    };
  });
}
