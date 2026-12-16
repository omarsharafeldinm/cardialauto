import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { AppContext } from '../../src/server/context';
import { CarrierService } from '../../src/server/carrier/service';
import { AnalyticsService } from '../../src/server/analytics/service';
import { buildShipment } from '../../src/server/carrier/extract';
import { quantile, speedScore } from '../../src/server/analytics/engine';
import { gradeOf } from '../../src/shared/analytics';
import { apiAllowed } from '../../src/shared/screens';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const RULES = {
  awaiting: DEFAULT_SETTINGS['carrier.awaitingStatuses'],
  collected: DEFAULT_SETTINGS['carrier.collectedStatuses'],
  canceled: DEFAULT_SETTINGS['carrier.canceledStatuses'],
};

describe('rating maths', () => {
  it('scores speed against the target', () => {
    expect(speedScore(null, 24)).toBeNull();
    expect(speedScore(12, 24)).toBe(100); // half the target or faster
    expect(speedScore(48, 24)).toBe(0); // twice the target or slower
    expect(speedScore(30, 24)).toBe(50);
  });
  it('grades and medians', () => {
    expect(gradeOf(95)).toBe('A');
    expect(gradeOf(80)).toBe('B');
    expect(gradeOf(59.9)).toBe('E');
    expect(gradeOf(null)).toBe('—');
    expect(quantile([5, 1, 3], 0.5)).toBe(3);
    expect(quantile([], 0.5)).toBeNull();
  });
});

describe('analytics screen permissions', () => {
  const u = { role: 'user', screens: ['ratings', 'stuck'] };
  it('opens only the analytics screens a user was given', () => {
    expect(apiAllowed(u, 'GET', '/api/analytics/ratings?from=2026-12-01')).toBe(true);
    expect(apiAllowed(u, 'GET', '/api/analytics/ratings/export.xlsx')).toBe(true);
    expect(apiAllowed(u, 'GET', '/api/analytics/overview')).toBe(false);
    expect(apiAllowed(u, 'GET', '/api/analytics/delivery/export.xlsx')).toBe(false);
    expect(apiAllowed(u, 'GET', '/api/analytics/shipments/123')).toBe(true); // shipment timeline from the stuck screen
    expect(apiAllowed(u, 'GET', '/api/analytics/monthly')).toBe(false);
    expect(apiAllowed({ role: 'user', screens: ['carriers'] }, 'GET', '/api/analytics/monthly?months=6')).toBe(true);
  });
});

describe('analytics service', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardial-analytics-'));
  const ctx = new AppContext({ port: 0, host: '127.0.0.1', dataDir: dir, appSecret: 'test-secret-test-secret-test-secret', nodeEnv: 'test', disableScheduler: true, logLevel: 'silent' });
  const carriers = new CarrierService(ctx);
  const analytics = new AnalyticsService(ctx, carriers);
  afterAll(async () => {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const tz = ctx.settings.get('general.timezone');
  const now = DateTime.now().setZone(tz);
  const f = (d: DateTime) => d.toFormat('yyyy-MM-dd HH:mm:ss');
  let seq = 1;
  function add(carrier: string, created: DateTime, opts: { delivered?: boolean } = {}) {
    const id = String(900000 + seq++);
    const picked = created.plus({ hours: 3 });
    const delivered = created.plus({ hours: 30 });
    const history = [
      ...(opts.delivered ? [{ date: f(delivered), status: 'delivered', description: 'Delivered' }] : []),
      { date: f(picked), status: 'pickedUp', description: 'Picked up' },
      { date: f(created), status: 'shipmentCreated', description: 'Created' },
    ];
    const order = { orderId: id, id, status: opts.delivered ? 'delivered' : 'pickedUp', deliveryName: carrier, pickupLocationCode: '0001', pickupLocation: 'Store 1', customerCity: 'Riyadh', orderDate: f(created.minus({ hours: 1 })), modifiedDate: f(now), shipmentNumber: `S${id}`, shipmentCreationDate: f(created), grandTotal: 100 };
    carriers.companies.forCarrier(carrier);
    carriers.shipments.upsert(buildShipment(order as never, { orderId: id, history } as never, tz, RULES), true);
  }

  const thisMonth = now.startOf('month').plus({ hours: 12 });
  const lastMonth = thisMonth.minus({ months: 1 });
  for (let i = 0; i < 25; i++) add('Alpha Express', thisMonth.plus({ minutes: i }), { delivered: true });
  for (let i = 0; i < 5; i++) add('Alpha Express', lastMonth.plus({ minutes: i }), { delivered: true });
  for (let i = 0; i < 4; i++) add('Beta Cargo', thisMonth.plus({ minutes: i }));

  it('counts shipments per company per month', () => {
    const m = analytics.monthly(analytics.filter({}), { months: 2, month: now.toFormat('yyyy-MM') });
    expect(m.months).toEqual([lastMonth.toFormat('yyyy-MM'), now.toFormat('yyyy-MM')]);
    const alpha = m.rows.find((r) => r.company.name === 'Alpha Express')!;
    expect(alpha.created).toEqual([5, 25]);
    expect(alpha.delivered).toEqual([5, 25]);
    expect(m.rows.find((r) => r.company.name === 'Beta Cargo')!.created).toEqual([0, 4]);
    expect(m.totals.created).toEqual([5, 29]);
  });

  it('rates companies and leaves small ones unranked', () => {
    const q = { from: thisMonth.toFormat('yyyy-MM-dd'), to: now.toFormat('yyyy-MM-dd') };
    const r = analytics.ratings(analytics.filter(q));
    const alpha = r.ratings.find((x) => x.company.name === 'Alpha Express')!;
    const beta = r.ratings.find((x) => x.company.name === 'Beta Cargo')!;
    expect(alpha.insufficient).toBe(false);
    expect(alpha.score).toBeGreaterThan(80);
    expect(alpha.rank).toBe(1);
    expect(beta.insufficient).toBe(true); // under the 20-shipment minimum
    expect(beta.rank).toBeNull();
  });

  it('hides a company from every analysis when the admin switches it off', () => {
    const q = analytics.filter({ from: thisMonth.toFormat('yyyy-MM-dd'), to: now.toFormat('yyyy-MM-dd') });
    expect(analytics.overview(q).totals.shipments).toBe(29);
    const beta = carriers.companies.list().find((c) => c.name === 'Beta Cargo')!;
    carriers.companies.update(beta.id, { active: false });
    const o = analytics.overview(q);
    expect(o.totals.shipments).toBe(25);
    expect(o.companies.map((c) => c.name)).not.toContain('Beta Cargo');
    expect(analytics.shipments(q, {}).rows.every((s) => s.company !== 'Beta Cargo')).toBe(true);
    expect(analytics.monthly(q, { months: 1 }).rows.map((r) => r.company.name)).toEqual(['Alpha Express']);
    carriers.companies.update(beta.id, { active: true });
    expect(analytics.overview(q).totals.shipments).toBe(29);
  });
});
