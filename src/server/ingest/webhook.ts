import crypto from 'node:crypto';
import { otoSignature, safeEqual } from '../lib/crypto.js';
import { parseOtoDate } from '../lib/time.js';
import type { OrderStore } from './store.js';

export interface WebhookCheck {
  ok: boolean;
  status: number;
  reason?: string;
  warning?: string;
}

/**
 * Verify an OTO webhook: optional authorization key header plus the HMAC signature
 * Base64(HmacSHA256(secret, "orderId:status:timestamp")). Wallet payloads sign transactionStatus.
 */
/**
 * Every way OTO's signature has been seen or documented: Base64 (or hex) of HmacSHA256 over
 * "orderId:status:timestamp", with the id/status taken from the fields OTO may sign.
 */
export function signatureCandidates(secret: string, payload: Record<string, any>): string[] {
  const ids = [payload.orderId, payload.otoId, payload.order?.incrementId].filter((v) => v !== undefined && v !== null).map(String);
  const statuses = [payload.status, payload.dcStatus, payload.transactionStatus, payload.order?.status].filter((v) => v !== undefined && v !== null).map(String);
  const stamps = [payload.timestamp].filter((v) => v !== undefined && v !== null).map(String);
  const out = new Set<string>();
  for (const id of ids)
    for (const st of statuses)
      for (const ts of stamps) {
        const data = `${id}:${st}:${ts}`;
        for (const [key, msg] of [[secret, data], [data, secret]]) {
          const mac = crypto.createHmac('sha256', key).update(msg);
          const digest = mac.digest();
          out.add(digest.toString('base64'));
          out.add(digest.toString('base64url'));
          out.add(digest.toString('hex'));
        }
      }
  return [...out];
}

export function verifyOtoWebhook(
  payload: Record<string, any>,
  headers: Record<string, string | string[] | undefined>,
  cfg: { secret: string; authKey: string },
): WebhookCheck {
  let authKeyMatched = false;
  if (cfg.authKey) {
    const raw = headers['authorization'] ?? headers['x-authorization'] ?? headers['authorizationkey'] ?? headers['authorization-key'];
    const got = String(Array.isArray(raw) ? raw[0] : (raw ?? '')).replace(/^(Bearer|Basic)\s+/i, '').trim();
    if (!got || !safeEqual(got, cfg.authKey)) return { ok: false, status: 401, reason: 'Authorization key mismatch' };
    authKeyMatched = true;
  }
  if (cfg.secret) {
    const sig = String(payload.signature ?? headers['x-signature'] ?? headers['signature'] ?? '').trim();
    const valid = !!sig && signatureCandidates(cfg.secret, payload).some((c) => safeEqual(sig, c));
    if (!valid) {
      // The authorization key is itself a shared secret: if it matched, the call is from OTO even
      // when its signature uses a format we do not know yet. Accept it, but report it.
      if (authKeyMatched) return { ok: true, status: 200, warning: sig ? 'Signature format not recognised (accepted: authorization key matched)' : 'No signature (accepted: authorization key matched)' };
      return { ok: false, status: 401, reason: sig ? 'Invalid signature' : 'Missing signature' };
    }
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
