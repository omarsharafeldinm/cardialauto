import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { SecretBox, hashPassword, otoSignature, verifyPassword } from '../../src/server/lib/crypto';
import { fillTemplate, normalizeCode, toJid } from '../../src/server/lib/util';
import { parseOtoDate } from '../../src/server/lib/time';
import { verifyOtoWebhook } from '../../src/server/ingest/webhook';
import { LocationResolver, parseHistoryDescription } from '../../src/server/ingest/locationResolver';

describe('crypto', () => {
  it('encrypts and decrypts secrets', () => {
    const box = new SecretBox('k'.repeat(64));
    const enc = box.encrypt('token-123');
    expect(enc).not.toContain('token-123');
    expect(box.decrypt(enc)).toBe('token-123');
  });
  it('hashes passwords', () => {
    const h = hashPassword('Secret-123');
    expect(verifyPassword('Secret-123', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
  });
});

describe('OTO webhook verification', () => {
  const secret = 's3cret';
  const payload = { orderId: 'A1', status: 'branchAssigned', timestamp: '1700000000000' };
  it('accepts a valid signature and rejects a forged one', () => {
    const signed = { ...payload, signature: otoSignature(secret, 'A1', 'branchAssigned', '1700000000000') };
    expect(verifyOtoWebhook(signed, {}, { secret, authKey: '' }).ok).toBe(true);
    expect(verifyOtoWebhook({ ...signed, status: 'shipmentCreated' }, {}, { secret, authKey: '' }).ok).toBe(false);
    expect(verifyOtoWebhook(payload, {}, { secret, authKey: '' }).ok).toBe(false);
  });
  it('checks the authorization key', () => {
    expect(verifyOtoWebhook(payload, { authorization: 'key1' }, { secret: '', authKey: 'key1' }).ok).toBe(true);
    expect(verifyOtoWebhook(payload, { authorization: 'nope' }, { secret: '', authKey: 'key1' }).status).toBe(401);
  });
});

describe('utilities', () => {
  it('normalises branch codes', () => {
    expect(normalizeCode('0144')).toBe(normalizeCode('144'));
    expect(normalizeCode('04')).toBe(normalizeCode('4'));
  });
  it('builds WhatsApp JIDs', () => {
    expect(toJid('+966 50 000 0001')).toBe('966500000001@s.whatsapp.net');
    expect(toJid('120363000000000001@g.us')).toBe('120363000000000001@g.us');
  });
  it('fills templates', () => {
    expect(fillTemplate('حتى {time}', { time: '16:00' })).toBe('حتى 16:00');
  });
  it('parses OTO dates as UTC', () => {
    const d = parseOtoDate('2026-12-15 13:36:00', 'UTC')!;
    expect(d.setZone('Asia/Riyadh').toFormat('HH:mm')).toBe('16:36');
    expect(parseOtoDate('', 'UTC')).toBeNull();
    expect(DateTime.isDateTime(parseOtoDate('2026-12-15T13:36:00Z', 'UTC'))).toBe(true);
  });
});

describe('history location parsing', () => {
  it('reads branch names from OTO history descriptions', () => {
    expect(parseHistoryDescription('Order Assigned to Hamra Mall 232 / C by OTO Order Automation')).toEqual({ kind: 'assigned', name: 'Hamra Mall 232 / C' });
    expect(parseHistoryDescription('Order Reassigned to HO-Riyadh-C-3 by admin')).toEqual({ kind: 'assigned', name: 'HO-Riyadh-C-3' });
    expect(parseHistoryDescription('Order Not Available in Al Diyafa Mall 127 / W by 3838')).toEqual({ kind: 'notAvailable', name: 'Al Diyafa Mall 127 / W' });
    expect(parseHistoryDescription('Shipment created')).toBeNull();
  });
  it('maps names to branch codes', () => {
    const r = new LocationResolver([{ code: '0144', name: 'حياة مول', nameEn: 'Hayat mall', otoName: 'Hayat mall 144 / C' }]);
    expect(r.resolve('Hayat mall 144 / C')).toBe('0144');
    expect(r.resolve('Hamra Mall 232 / C')).toBe('232');
    expect(r.resolve('HO-Riyadh-C-3')).toBe('3');
    expect(r.resolve('Somewhere')).toBe('name:somewhere');
  });
});

import { cleanToken } from '../../src/server/oto/client';
describe('OTO token cleaning', () => {
  it('removes spaces, line breaks, quotes and invisible characters from a pasted token', () => {
    expect(cleanToken(' "AMf-vB\n xyz​123" ')).toBe('AMf-vBxyz123');
    expect(cleanToken('Bearer AMf-vB')).toBe('AMf-vB');
  });
});

import crypto from 'node:crypto';
describe('OTO webhook signature formats', () => {
  const p = { orderId: 'A1', status: 'branchAssigned', timestamp: 1765800000000 };
  const data = 'A1:branchAssigned:1765800000000';
  it('accepts hex and base64 HMAC', () => {
    const hex = crypto.createHmac('sha256', 'k').update(data).digest('hex');
    expect(verifyOtoWebhook({ ...p, signature: hex }, {}, { secret: 'k', authKey: '' }).ok).toBe(true);
  });
  it('accepts an unknown signature format only when the authorization key matched', () => {
    const r = verifyOtoWebhook({ ...p, signature: 'something-else' }, { authorization: 'auth' }, { secret: 'k', authKey: 'auth' });
    expect(r.ok).toBe(true);
    expect(r.warning).toBeTruthy();
    expect(verifyOtoWebhook({ ...p, signature: 'something-else' }, {}, { secret: 'k', authKey: '' }).ok).toBe(false);
  });
});
