import type { FastifyInstance } from 'fastify';
import type { Services } from '../app.js';
import { ingestOtoWebhook, verifyOtoWebhook } from '../ingest/webhook.js';

let lastRejectLog = 0;

/** Public endpoint OTO posts order status changes to (register it from Settings → OTO). */
export async function webhookRoutes(app: FastifyInstance, { ctx }: Services) {
  const handler = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    const s = ctx.settings.all();
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const check = verifyOtoWebhook(payload as Record<string, any>, req.headers, { secret: s['oto.webhookSecret'], authKey: s['oto.webhookAuthKey'] });
    if (!check.ok) {
      if (Date.now() - lastRejectLog > 60_000) {
        lastRejectLog = Date.now();
        ctx.activity.warn('webhook', `Rejected an OTO webhook: ${check.reason}`, { ip: req.ip });
      }
      return reply.status(check.status).send({ success: false, error: check.reason });
    }
    const res = ingestOtoWebhook(ctx.store, payload as Record<string, any>, s['oto.historyTimezone']);
    return { success: true, stored: res.stored };
  };
  app.post('/webhooks/oto', handler);
  app.put('/webhooks/oto', handler);
}
