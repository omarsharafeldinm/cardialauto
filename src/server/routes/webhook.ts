import type { FastifyInstance } from 'fastify';
import type { Services } from '../app.js';
import { ingestOtoWebhook, verifyOtoWebhook } from '../ingest/webhook.js';

let lastRejectLog = 0;
let lastWarnLog = 0;

/** Public endpoint OTO posts order status changes to (register it from Settings → OTO). */
export async function webhookRoutes(app: FastifyInstance, { ctx }: Services) {
  const handler = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    const s = ctx.settings.all();
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const check = verifyOtoWebhook(payload as Record<string, any>, req.headers, { secret: s['oto.webhookSecret'], authKey: s['oto.webhookAuthKey'] });
    // Field names only (and the signature's length), to help diagnose format differences without storing data.
    const sample = () => ({ ip: req.ip, fields: Object.keys(payload), signatureLength: String(payload.signature ?? '').length, timestamp: payload.timestamp });
    if (check.warning && Date.now() - lastWarnLog > 3_600_000) {
      lastWarnLog = Date.now();
      ctx.activity.warn('webhook', `OTO webhook ${check.warning}`, sample());
    }
    if (!check.ok) {
      if (Date.now() - lastRejectLog > 60_000) {
        lastRejectLog = Date.now();
        ctx.activity.warn('webhook', `Rejected an OTO webhook: ${check.reason}`, sample());
      }
      return reply.status(check.status).send({ success: false, error: check.reason });
    }
    const res = ingestOtoWebhook(ctx.store, payload as Record<string, any>, s['oto.historyTimezone']);
    return { success: true, stored: res.stored };
  };
  app.post('/webhooks/oto', handler);
  app.put('/webhooks/oto', handler);
}
