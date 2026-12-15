import type { FastifyInstance } from 'fastify';
import { idParam, requireAdmin, requireUser, type Services } from '../app.js';
import { OtoClient } from '../oto/client.js';
import { GowaClient } from '../gowa/client.js';
import { otoSignature } from '../lib/crypto.js';
import { verifyOtoWebhook } from '../ingest/webhook.js';
import { errorMessage, toJid } from '../lib/util.js';
import { HttpError } from '../services/users.js';
import type { TestResult } from '../../shared/types.js';

/** Run a check and report it in the uniform shape the UI's "Test" buttons display. */
async function check(fn: () => Promise<{ message: string; details?: Record<string, unknown> }>): Promise<TestResult> {
  const started = Date.now();
  try {
    const r = await fn();
    return { ok: true, message: r.message, details: r.details, durationMs: Date.now() - started };
  } catch (e) {
    return { ok: false, message: errorMessage(e), durationMs: Date.now() - started };
  }
}

/** Form values override saved ones; masked/empty secrets fall back to the saved secret. */
function pick(body: Record<string, unknown>, key: string, saved: string): string {
  const v = body[key];
  if (typeof v === 'string' && v.trim()) return v.trim();
  return saved;
}

export async function integrationRoutes(api: FastifyInstance, { ctx, reports, scheduler }: Services) {
  const s = () => ctx.settings.all();

  /* ------------------------------ OTO ------------------------------ */

  api.post('/integrations/oto/test', { preHandler: requireUser }, async (req) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    return check(async () => {
      const client = new OtoClient({
        baseUrl: pick(b, 'baseUrl', s()['oto.baseUrl']),
        refreshToken: pick(b, 'refreshToken', s()['oto.refreshToken']),
        timeoutMs: 20_000,
        maxRetries: 1,
      });
      await client.getAccessToken(true);
      const health = await client.healthCheck();
      const loc = await client.pickupLocations('active');
      return {
        message: `Connected to OTO. ${loc.branches.length} active branches and ${loc.warehouses.length} warehouse(s) found.`,
        details: { health: health?.status, branches: loc.branches.length, warehouses: loc.warehouses.length },
      };
    });
  });

  api.post('/integrations/oto/sync-branches', { preHandler: requireAdmin }, async () =>
    check(async () => {
      const r = await scheduler.syncBranches();
      return { message: `Synced ${r.total} OTO branches: ${r.added} new, ${r.updated} updated.`, details: r };
    }),
  );

  api.post('/integrations/oto/reconcile', { preHandler: requireUser }, async (req) => {
    const full = !!(req.body as { full?: boolean } | undefined)?.full;
    return check(async () => {
      const r = await scheduler.reconcileNow(full);
      return {
        message: `Fetched ${r.ordersFetched} orders (${r.ordersChanged} changed) and stored ${r.eventsInserted} new status events in ${(r.durationMs / 1000).toFixed(1)}s.`,
        details: { ...r },
      };
    });
  });

  /** Live look at pending orders per branch straight from OTO (no storage). */
  api.get('/integrations/oto/pending', { preHandler: requireUser }, async () =>
    check(async () => {
      const statuses = s()['metrics.atBranchStatuses'];
      const perBranch = new Map<string, { code: string; name: string; count: number }>();
      let total = 0;
      for (const status of statuses) {
        for (const o of await ctx.otoClient().allOrders({ status }, 20)) {
          total++;
          const code = String(o.pickupLocationCode ?? '');
          const cur = perBranch.get(code) ?? { code, name: String(o.pickupLocation ?? ''), count: 0 };
          cur.count++;
          perBranch.set(code, cur);
        }
      }
      return {
        message: `${total} pending order(s) at branches right now.`,
        details: { total, branches: [...perBranch.values()].sort((a, b) => b.count - a.count) },
      };
    }),
  );

  api.get('/integrations/oto/webhooks', { preHandler: requireAdmin }, async () =>
    check(async () => {
      const body = await ctx.otoClient().listWebhooks();
      const list = Array.isArray(body?.webhooks) ? body.webhooks : body?.webhooks ? [body.webhooks] : [];
      return { message: `${list.length} webhook(s) registered in OTO.`, details: { webhooks: list } };
    }),
  );

  api.post('/integrations/oto/webhooks', { preHandler: requireAdmin }, async () =>
    check(async () => {
      const cfg = s();
      if (!cfg['oto.publicBaseUrl']) throw new Error('Set the public URL of this app first (Settings → OTO → Public URL).');
      const url = `${cfg['oto.publicBaseUrl']}/webhooks/oto`;
      const res = await ctx.otoClient().registerWebhook({
        url,
        secretKey: cfg['oto.webhookSecret'] || undefined,
        authorizationKey: cfg['oto.webhookAuthKey'] || undefined,
      });
      ctx.activity.success('oto', `Webhook registered in OTO → ${url}`);
      return { message: `Webhook registered (id ${res?.id ?? '?'}) → ${url}`, details: res };
    }),
  );

  api.delete('/integrations/oto/webhooks/:id', { preHandler: requireAdmin }, async (req) =>
    check(async () => {
      const id = String((req.params as { id: string }).id);
      await ctx.otoClient().deleteWebhook(id);
      ctx.activity.warn('oto', `Webhook ${id} removed from OTO`);
      return { message: `Webhook ${id} deleted.` };
    }),
  );

  /** Signs a sample payload with the saved secret and verifies it exactly like a real delivery. */
  api.post('/integrations/oto/webhook-self-test', { preHandler: requireUser }, async () =>
    check(async () => {
      const cfg = s();
      const payload = { orderId: 'TEST-1', status: 'branchAssigned', timestamp: String(Date.now()), pickupLocationCode: '0144' } as Record<string, string>;
      if (cfg['oto.webhookSecret']) payload.signature = otoSignature(cfg['oto.webhookSecret'], payload.orderId, payload.status, payload.timestamp);
      const headers: Record<string, string> = cfg['oto.webhookAuthKey'] ? { authorization: cfg['oto.webhookAuthKey'] } : {};
      const r = verifyOtoWebhook(payload, headers, { secret: cfg['oto.webhookSecret'], authKey: cfg['oto.webhookAuthKey'] });
      if (!r.ok) throw new Error(r.reason);
      const parts = [cfg['oto.webhookSecret'] ? 'signature' : null, cfg['oto.webhookAuthKey'] ? 'authorization key' : null].filter(Boolean);
      return {
        message: parts.length
          ? `Webhook verification works (${parts.join(' + ')}).`
          : 'Webhook endpoint accepts payloads, but no secret is set — add one so only OTO can post.',
        details: { endpoint: `${cfg['oto.publicBaseUrl'] || '<public-url>'}/webhooks/oto` },
      };
    }),
  );

  /* ------------------------------ GOWA ------------------------------ */

  const gowaFrom = (b: Record<string, unknown>) =>
    new GowaClient({
      baseUrl: pick(b, 'baseUrl', s()['gowa.baseUrl']),
      username: pick(b, 'username', s()['gowa.username']),
      password: pick(b, 'password', s()['gowa.password']),
      deviceId: pick(b, 'deviceId', s()['gowa.deviceId']),
      timeoutMs: 20_000,
    });

  api.post('/integrations/gowa/test', { preHandler: requireUser }, async (req) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    return check(async () => {
      const client = gowaFrom(b);
      const info = await client.appInfo();
      const deviceId = pick(b, 'deviceId', s()['gowa.deviceId']);
      if (!deviceId) {
        const devices = await client.devices();
        return {
          message: `Connected to GOWA ${info.version ?? ''}. Choose a device: ${devices.map((d) => d.id).join(', ') || 'none yet'}.`,
          details: { version: info.version, devices },
        };
      }
      const st = await client.deviceStatus(deviceId);
      if (!st.is_logged_in) {
        throw new Error(`GOWA ${info.version ?? ''} reached, but device "${deviceId}" is not logged in to WhatsApp. Pair it from the WhatsApp settings.`);
      }
      return {
        message: `Connected to GOWA ${info.version ?? ''}. Device "${deviceId}" is ${st.is_connected ? 'online' : 'logged in but offline'} as ${String(st.jid ?? '').split('@')[0]}.`,
        details: { version: info.version, ...st },
      };
    });
  });

  api.get('/integrations/gowa/devices', { preHandler: requireUser }, async () =>
    check(async () => {
      const devices = await ctx.gowaClient().devices();
      return { message: `${devices.length} device(s).`, details: { devices } };
    }),
  );

  api.post('/integrations/gowa/devices', { preHandler: requireAdmin }, async (req) =>
    check(async () => {
      const id = String((req.body as { deviceId?: string })?.deviceId ?? '').trim();
      if (!/^[\w.-]{2,64}$/.test(id)) throw new Error('Device ID: 2-64 letters, digits, dot, dash or underscore');
      const d = await ctx.gowaClient().createDevice(id);
      return { message: `Device "${id}" created in GOWA.`, details: d };
    }),
  );

  api.get('/integrations/gowa/groups', { preHandler: requireUser }, async () =>
    check(async () => {
      const groups = await ctx.gowaClient().groups();
      return { message: `${groups.length} group(s).`, details: { groups: groups.sort((a, b) => a.name.localeCompare(b.name)) } };
    }),
  );

  api.post('/integrations/gowa/login', { preHandler: requireAdmin }, async () =>
    check(async () => {
      const r = await ctx.gowaClient().loginQr();
      return {
        message: `Scan the QR code with WhatsApp within ${r.qr_duration ?? 30}s.`,
        details: { qr: `/api/integrations/gowa/qr?link=${encodeURIComponent(r.qr_link)}`, duration: r.qr_duration },
      };
    }),
  );

  api.get('/integrations/gowa/qr', { preHandler: requireAdmin }, async (req, reply) => {
    const link = String((req.query as { link?: string }).link ?? '');
    const file = await ctx.gowaClient().fetchStatic(link);
    reply.header('Cache-Control', 'no-store').type(file.contentType).send(file.data);
  });

  api.post('/integrations/gowa/pair-code', { preHandler: requireAdmin }, async (req) =>
    check(async () => {
      const phone = String((req.body as { phone?: string })?.phone ?? '').replace(/[^\d]/g, '');
      if (phone.length < 8) throw new Error('Enter the WhatsApp number with country code');
      const r = await ctx.gowaClient().loginWithCode(phone);
      return { message: `Pairing code: ${r.pair_code ?? '(see GOWA)'} — enter it in WhatsApp → Linked devices.`, details: r };
    }),
  );

  api.post('/integrations/gowa/send-test', { preHandler: requireUser }, async (req) => {
    const b = (req.body ?? {}) as { to?: string; message?: string };
    return check(async () => {
      if (!b.to) throw new Error('Enter a number or group ID');
      const jid = toJid(b.to);
      const res = await ctx.gowaClient().sendMessage(jid, b.message?.trim() || `✅ رسالة تجريبية من ${s()['general.appName']}`);
      ctx.activity.info('whatsapp', `${req.user!.username} sent a test message to ${jid}`);
      return { message: `Test message sent to ${jid}.`, details: res };
    });
  });

  /** Send a test to one recipient: text only, or the sample report images it is subscribed to. */
  api.post('/recipients/:id/test', { preHandler: requireUser }, async (req) => {
    const id = idParam(req);
    const withImages = !!(req.body as { withImages?: boolean } | undefined)?.withImages;
    return check(async () => {
      const rec = ctx.master.recipient(id);
      if (!rec) throw new HttpError(404, 'Recipient not found');
      const gowa = ctx.gowaClient();
      if (!withImages) {
        await gowa.sendMessage(rec.jid, `✅ ${s()['general.appName']}: اختبار الإرسال إلى ${rec.name}`);
        return { message: `Test message sent to ${rec.name}.` };
      }
      const data = reports.buildData(reports.now().startOf('hour'), 'sample');
      const images = await reports.renderImages(data, reports.templateOptions(), rec.images.filter((k) => reports.imageKeys(data).includes(k)));
      for (const img of images) {
        await gowa.sendImage(rec.jid, img.png, { caption: `🧪 ${img.title} (sample)`, filename: `sample-${img.key.replace(':', '-')}.png` });
      }
      ctx.activity.info('whatsapp', `${req.user!.username} sent ${images.length} sample image(s) to ${rec.name}`);
      return { message: `${images.length} sample image(s) sent to ${rec.name}.` };
    });
  });

  /* ---------------------------- Scheduler ---------------------------- */
  api.get('/scheduler/status', { preHandler: requireUser }, async () => scheduler.status());
}
