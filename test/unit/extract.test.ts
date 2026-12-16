import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { openDatabase } from '../../src/server/db/database';
import { CompanyRepo, ShipmentRepo } from '../../src/server/carrier/repo';
import { deriveExtras, extractCarrierData } from '../../src/server/carrier/extract';
import { failReasonOf } from '../../src/shared/carrier';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { OtoClient, OtoOrder } from '../../src/server/oto/client';

const rules = { awaiting: DEFAULT_SETTINGS['carrier.awaitingStatuses'], collected: DEFAULT_SETTINGS['carrier.collectedStatuses'], canceled: DEFAULT_SETTINGS['carrier.canceledStatuses'] };

function fakeClient(orders: OtoOrder[]) {
  const calls = { orders: [] as Record<string, unknown>[], history: [] as string[][] };
  const client = {
    async allOrders(q: Record<string, unknown>) {
      calls.orders.push(q);
      if (q.status) return orders.filter((o) => o.status === q.status);
      return orders.filter((o) => String(o.modifiedDate).startsWith(String(q.modifiedDate)));
    },
    async orderHistory(ids: string[]) {
      calls.history.push(ids);
      return ids.map((id) => ({
        orderId: id,
        history: [
          { date: '2026-12-14 08:00:00', status: 'shipmentCreated', deliveryCompany: 'naqel' },
          { date: '2026-12-14 12:00:00', status: 'pickedUp', deliveryCompany: 'naqel' },
          { date: '2026-12-15 10:00:00', status: 'undeliveredAttempt', description: 'Delivery attempted – Consignee premises are closed' },
        ],
      }));
    },
  };
  return { client: client as unknown as OtoClient, calls };
}

describe('incremental extraction', () => {
  const now = DateTime.fromISO('2026-12-15T09:00:00', { zone: 'Asia/Riyadh' });
  const orders: OtoOrder[] = [
    { orderId: 'A1', status: 'delivered', deliveryName: '( Naqel ( SA', modifiedDate: '2026-12-15 08:00:00', pickupLocationCode: '0110' },
    { orderId: 'A2', status: 'outForDelivery', deliveryName: '( Naqel ( SA', modifiedDate: '2026-11-20 08:00:00', pickupLocationCode: '0110' },
    { orderId: 'B1', status: 'shipmentCreated', deliveryName: 'Sahab', modifiedDate: '2026-12-15 07:00:00', pickupLocationCode: '0144' },
  ];

  it('fetches the last days plus every open order, counts per company, and skips unchanged orders next time', async () => {
    const db = openDatabase(':memory:');
    const shipments = new ShipmentRepo(db);
    const companies = new CompanyRepo(db);
    const opts = { historyTimezone: 'Asia/Riyadh', days: 10, batchSize: 100, rules, now, openStatuses: ['outForDelivery'], concurrency: 3 };
    const { client, calls } = fakeClient(orders);

    const first = await extractCarrierData(client, shipments, companies, opts);
    expect(first.orders).toBe(3); // A2 is older than 10 days but still open
    expect(first.skipped).toBe(0);
    expect(first.openOrders).toBe(2);
    expect(calls.orders.filter((q) => q.modifiedDate)).toHaveLength(10);
    const naqel = first.perCompany!.find((c) => c.company === 'Naqel SA')!;
    expect(naqel).toMatchObject({ orders: 2, open: 1, awaiting: 0, refreshed: 2 });
    expect(first.perCompany!.find((c) => c.company === 'Sahab')).toMatchObject({ orders: 1, open: 1, awaiting: 1 });

    const second = await extractCarrierData(client, shipments, companies, opts);
    expect(second.skipped).toBe(3);
    expect(second.historyRequests).toBe(0);

    orders[2] = { ...orders[2], status: 'pickedUp', modifiedDate: '2026-12-15 08:30:00' };
    const third = await extractCarrierData(client, shipments, companies, opts);
    expect(third.skipped).toBe(2);
    expect(calls.history.at(-1)).toEqual(['B1']);

    const full = await extractCarrierData(client, shipments, companies, { ...opts, full: true });
    expect(full.skipped).toBe(0);

    const a1 = shipments.forAliases(['naqelsa'], 0).find((s) => s.orderId === 'A1')!;
    expect(a1.deliveryAttempts).toBe(1);
    expect(a1.failReason).toBe('closed');
    expect(a1.modifiedAt).not.toBeNull();
  });
});

describe('delivery facts from the history', () => {
  it('classifies failed-delivery reasons', () => {
    expect(failReasonOf('162 Delivery attempted – Consignee premises are closed')).toBe('closed');
    expect(failReasonOf('Delivery failed ( arrived at address - no answer )')).toBe('noAnswer');
    expect(failReasonOf('Delivery attempted – Consignee moved to new and known address')).toBe('address');
    expect(failReasonOf('Delivery was unsuccessful due to  RESCHEDULE.')).toBe('reschedule');
    expect(failReasonOf('Consignee is not at home')).toBe('notHome');
    expect(failReasonOf('Hold ( remote area delivery)')).toBe('remote');
    expect(failReasonOf('FAILED')).toBe('other');
  });

  it('derives attempts, returns, customer returns and store availability', () => {
    const e = deriveExtras([
      { at: 1, status: 'notAvailableBR' },
      { at: 2, status: 'pickedUp' },
      { at: 3, status: 'undeliveredAttempt', description: 'no answer' },
      { at: 4, status: 'shipmentOnHold' },
      { at: 5, status: 'undeliveredAttempt', description: 'Customer refused' },
      { at: 6, status: 'returnProcessing' },
      { at: 7, status: 'returned' },
    ]);
    expect(e).toMatchObject({ deliveryAttempts: 2, failReason: 'refused', rtoAt: 6, returnedAt: 7, reverseAt: null, notAvailable: 1, holds: 1 });
    expect(deriveExtras([{ at: 9, status: 'reversePickedUp' }]).reverseAt).toBe(9);
  });
});
