import { otoSignature, safeEqual } from '../lib/crypto.js';
import { parseOtoDate } from '../lib/time.js';
import type { OrderStore } from './store.js';

export interface WebhookCheck {
  ok: boolean;
  status: number;
  reason?: string;
}

/**
 * Verify an OTO webhook: optional authorization key header plus the HMAC signature
 * Base64(HmacSHA256(secret, "orderId:status:timestamp")). Wallet payloads sign transactionStatus.
 */
export function verifyOtoWebhook(
  payload: Record<string, any>,
  headers: Record<string, string | string[] | undefined>,
  cfg: { secret: string; authKey: string },
): WebhookCheck {
  if (cfg.authKey) {
    const raw = headers['authorization'] ?? headers['x-authorization'] ?? headers['authorizationkey'] ?? headers['authorization-key'];
    const got = String(Array.isArray(raw) ? raw[0] : (raw ?? '')).replace(/^Bearer\s+/i, '');
    if (!got || !safeEqual(got, cfg.authKey)) return { ok: false, status: 401, reason: 'Authorization key mismatch' };
  }
  if (cfg.secret) {
    const orderId = String(payload.orderId ?? payload.order?.incrementId ?? '');
    const status = String(payload.status ?? payload.transactionStatus ?? payload.order?.status ?? '');
    const ts = String(payload.timestamp ?? '');
    const sig = String(payload.signature ?? '');
    if (!sig) return { ok: false, status: 401, reason: 'Missing signature' };
    const expected = otoSignature(cfg.secret, orderId, status, ts);
    if (!safeEqual(sig, expected)) return { ok: false, status: 401, reason: 'Invalid signature' };
  }
  return { ok: true, status: 200 };
}

/** Store an orderStatus / newOrders webhook as an event. Returns false for ignored payloads. */
export function ingestOtoWebhook(store: OrderStore, payload: Record<string, any>, historyTz: string): { stored: boolean; orderId?: string; status?: string } {
  const order = payload.order;
  const orderId = String(payload.orderId ?? order?.incrementId ?? '').trim();
  const status = String(payload.status ?? order?.status ?? '').trim();
  if (!orderId || !status || payload.transactionStatus || payload.errorMessage) return { stored: false };
  const code = String(payload.pickupLocationCode ?? '').trim();
  const at = parseOtoDate(payload.timestamp, historyTz)?.toMillis() ?? Date.now();
  const inserted = store.insertEvent({
    orderId,
    status,
    branchCode: code || null,
    eventAt: at,
    source: 'webhook',
    description: String(payload.note ?? payload.dcStatus ?? ''),
    raw: payload,
  });
  if (code) store.recordLocation(orderId, code, at);
  const cur = store.currentOrder(orderId);
  if (!cur || (store.lastEvent(orderId)?.event_at ?? 0) <= at) {
    store.upsertOrder({ orderId, otoId: String(payload.otoId ?? order?.otoId ?? ''), status, code, raw: undefined });
  }
  return { stored: inserted, orderId, status };
}
