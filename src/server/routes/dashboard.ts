import type { FastifyInstance } from 'fastify';
import { requireUser, type Services } from '../app.js';
import { errorMessage } from '../lib/util.js';

let gowaCache: { at: number; value: { ok: boolean; message: string; jid?: string } } | null = null;

export async function dashboardRoutes(api: FastifyInstance, { ctx, reports, scheduler }: Services) {
  async function gowaStatus(force = false) {
    const s = ctx.settings.all();
    if (!s['gowa.baseUrl']) return { ok: false, message: 'Not configured' };
    if (!force && gowaCache && Date.now() - gowaCache.at < 60_000) return gowaCache.value;
    let value: { ok: boolean; message: string; jid?: string };
    try {
      const st = await ctx.gowaClient().deviceStatus();
      value = st.is_logged_in
        ? { ok: true, message: st.is_connected ? 'Connected' : 'Logged in (offline)', jid: st.jid }
        : { ok: false, message: 'Device not logged in' };
    } catch (e) {
      value = { ok: false, message: errorMessage(e) };
    }
    gowaCache = { at: Date.now(), value };
    return value;
  }

  api.get('/dashboard', { preHandler: requireUser }, async (req) => {
    const s = ctx.settings.all();
    const now = reports.now();
    const today = reports.buildData(now.set({ second: 0, millisecond: 0 }), 'live');
    const sched = scheduler.status();
    const branches = ctx.master.branches();
    return {
      now: now.toISO(),
      today,
      scheduler: sched,
      schedule: { enabled: s['schedule.enabled'], from: s['schedule.activeFrom'], to: s['schedule.activeTo'], every: s['schedule.intervalMinutes'] },
      oto: {
        configured: scheduler.otoReady(),
        lastSyncAt: sched.lastReconcileAt,
        lastError: sched.lastReconcileError,
        store: ctx.store.stats(),
      },
      gowa: await gowaStatus((req.query as { refresh?: string }).refresh === '1'),
      counts: {
        regions: ctx.master.regions().length,
        supervisors: ctx.master.supervisors().length,
        branches: branches.length,
        activeBranches: branches.filter((b) => b.active).length,
        unassignedBranches: branches.filter((b) => b.active && b.regionId === null).length,
        recipients: ctx.master.recipients().filter((r) => r.active).length,
      },
      recentRuns: reports.listRuns(8),
      recentActivity: ctx.activity.list({ limit: 8 }),
    };
  });

  /** Public liveness probe for Coolify / Docker health checks. */
  api.get('/health', async () => ({ ok: true, time: new Date().toISOString() }));
}
