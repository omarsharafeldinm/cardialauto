import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import ExcelJS from 'exceljs';
import { buildShipment } from '../../src/server/carrier/extract';
import { analyzeCarrier, attachPrevious, awaitingAt, changeOf, gradeFor } from '../../src/server/carrier/analysis';
import { buildWorkbook } from '../../src/server/carrier/excel';
import { carrierEmailHtml, carrierReportHtml } from '../../src/server/carrier/html';
import { BrevoClient } from '../../src/server/carrier/brevo';
import { createBrevoMock, MOCK_BREVO_KEY } from '../../src/server/mock/brevoMock';
import { carrierDemoOrders } from '../../src/server/mock/otoMock';
import {
  DEFAULT_EXTERNAL_DESIGN, DEFAULT_INTERNAL_DESIGN, carrierAlias, carrierDisplayName, normalizeDesign, type ShipmentRecord,
} from '../../src/shared/carrier';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const RULES = {
  awaiting: DEFAULT_SETTINGS['carrier.awaitingStatuses'],
  collected: DEFAULT_SETTINGS['carrier.collectedStatuses'],
  canceled: DEFAULT_SETTINGS['carrier.canceledStatuses'],
};
const utc = (s: string) => DateTime.fromFormat(s, 'yyyy-MM-dd HH:mm:ss', { zone: 'utc' }).toMillis();

describe('delivery company names', () => {
  it('normalises OTO delivery names', () => {
    expect(carrierAlias('( Naqel ( SA')).toBe('naqelsa');
    expect(carrierDisplayName('( Naqel ( SA')).toBe('Naqel SA');
    expect(carrierDisplayName('AJEX ( CA )')).toBe('AJEX CA');
    expect(carrierAlias('AJEX ( CA )')).not.toBe(carrierAlias('AJEX ( AMN )'));
  });
});

describe('building a shipment from the OTO history', () => {
  // Shape copied from a real Naqel order: reassigned between stores, then shipped and picked up.
  const order = {
    orderId: '297233241', id: '41422793', status: 'delivered', deliveryName: '( Naqel ( SA', pickupLocationCode: '0220', pickupLocation: 'Barak Plaza 220 / E',
    orderDate: '2026-11-01 10:30:22', modifiedDate: '2026-12-15 14:29:35', shipmentNumber: '417337696', shipmentCreationDate: '2026-11-01 11:23:06', grandTotal: 399,
  };
  const history = {
    orderId: '297233241',
    history: [
      { date: '2026-11-04 13:50:43', status: 'delivered', description: 'Delivered', deliveryCompany: 'naqel' },
      { date: '2026-11-02 20:17:00', status: 'pickedUp', description: 'Picked up by Naqel', deliveryCompany: 'naqel' },
      { date: '2026-11-01 11:23:07', status: 'searchingDriver', description: 'created', deliveryCompany: 'naqel' },
      { date: '2026-11-01 11:23:06', status: 'shipmentCreated', description: 'Waybill created', deliveryCompany: 'naqel' },
      { date: '2026-11-01 11:19:17', status: 'branchAssigned', description: 'Order Assigned to Barak Plaza 220 / E' },
      { date: '2026-11-01 11:19:16', status: 'notAvailableBR', description: 'Order Not Available in Unaizah' },
      { date: '2026-11-01 10:30:25', status: 'branchAssigned', description: 'Order Assigned to Unaizah' },
    ],
  };
  it('takes creation, pickup, delivery and store-preparation times from the history', () => {
    const s = buildShipment(order as never, history as never, 'UTC', RULES);
    expect(s.shipmentAt).toBe(utc('2026-11-01 11:23:06'));
    expect(s.pickedAt).toBe(utc('2026-11-02 20:17:00'));
    expect(s.pickedInferred).toBe(false);
    expect(s.deliveredAt).toBe(utc('2026-11-04 13:50:43'));
    expect(s.assignedAt).toBe(utc('2026-11-01 11:19:17'));
    expect(s.dcCode).toBe('naqel');
    expect(s.carrier).toBe('( Naqel ( SA');
  });
  it('uses the first transit scan when the carrier sends no pickedUp event', () => {
    const h = { ...history, history: history.history.filter((x) => x.status !== 'pickedUp').concat([{ date: '2026-11-03 07:55:39', status: 'arrivedTerminal', description: 'Arrived', deliveryCompany: 'naqel' }]) };
    const s = buildShipment(order as never, h as never, 'UTC', RULES);
    expect(s.pickedAt).toBe(utc('2026-11-03 07:55:39'));
    expect(s.pickedInferred).toBe(true);
  });
  it('restarts the clock when the shipment is re-created with another carrier', () => {
    const h = {
      orderId: 'X',
      history: [
        { date: '2026-11-01 08:00:00', status: 'shipmentCreated', description: 'a', deliveryCompany: 'secom' },
        { date: '2026-11-01 12:00:00', status: 'shipmentCreated', description: 'b', deliveryCompany: 'naqel' },
      ],
    };
    const s = buildShipment({ ...order, status: 'shipmentCreated' } as never, h as never, 'UTC', RULES);
    expect(s.shipmentAt).toBe(utc('2026-11-01 12:00:00'));
    expect(s.pickedAt).toBeNull();
  });
  it('falls back to the order fields without history', () => {
    const s = buildShipment(order as never, undefined, 'UTC', RULES);
    expect(s.shipmentAt).toBe(utc('2026-11-01 11:23:06'));
    expect(s.pickedAt).not.toBeNull();
    expect(s.pickedInferred).toBe(true);
  });
});

/** The mock shipments, as the extractor would store them. */
function mockShipments(now: DateTime): ShipmentRecord[] {
  return carrierDemoOrders(now).map((o) => buildShipment(o as never, { orderId: o.orderId, history: o.history } as never, 'UTC', RULES));
}

describe('carrier analysis', () => {
  const now = DateTime.fromISO('2026-12-16T08:30:00', { zone: 'Asia/Riyadh' });
  const yesterday = now.minus({ days: 1 }).toFormat('yyyy-MM-dd');
  const all = mockShipments(now.toUTC());
  const branches = new Map([
    ['110', { name: 'العطايف 110', region: 'الرياض', supervisor: 'أحمد' }],
    ['144', { name: 'حياة مول 144', region: 'الرياض', supervisor: 'خالد' }],
  ]);
  const run = (carrier: string, asOf = now, reportDate = yesterday) =>
    analyzeCarrier({
      company: { id: 1, key: 'k', name: carrier, nameAr: '', color: '#000000' },
      slaHours: 24,
      shipments: all.filter((s) => s.carrier === carrier),
      branches,
      reportDate,
      asOf,
      timezone: 'Asia/Riyadh',
      cutoff: '16:00',
      trendDays: 7,
    });

  it('finds the partial collection, the missed pickup and the overdue shipments', () => {
    const a = run('Sahab');
    const atiaf = a.stores.find((s) => s.code === '0110')!;
    expect(atiaf).toMatchObject({ visit: 'partial', ready: 5, collected: 4, leftBehind: 1, name: 'العطايف 110', supervisor: 'أحمد' });
    expect(atiaf.leftBehindIds).toHaveLength(1);
    const hayat = a.stores.find((s) => s.code === '0144')!;
    expect(hayat).toMatchObject({ visit: 'missed', ready: 2, collected: 0, awaitingNow: 2, overdueNow: 2 });
    expect(a.kpis).toMatchObject({ awaitingNow: 3, overdueNow: 2, collectedDay: 4, storesPartial: 1, storesMissed: 1, leftBehind: 3, readyDay: 7 });
    expect(a.kpis.collectionRate).toBeCloseTo(57.1, 1);
    expect(a.stores[0].visit).toBe('partial'); // problems first
    expect(a.insights.some((i) => i.audience === 'internal' && /not prepared/.test(i.en))).toBe(true);
    expect(a.insights.some((i) => i.audience === 'external')).toBe(true);
  });

  it('counts a full collection and pickup times', () => {
    const a = run('AJEX ( CA )');
    expect(a.stores[0]).toMatchObject({ visit: 'full', ready: 3, collected: 3, leftBehind: 0 });
    expect(a.kpis.onTimePct).toBe(100);
    expect(a.kpis.avgPickupHours).toBeGreaterThan(3);
    expect(a.kpis.deliveredDay).toBe(1);
    expect(a.kpis.score).toBe(100);
  });

  it('does not blame a store for shipments created after the cut-off', () => {
    const a = run('( Naqel ( SA');
    const ho = a.stores.find((s) => s.code === '0003')!;
    expect(ho.visit).toBe('full'); // collected 1; the 18:00 shipment came after the last pickup
    expect(a.kpis.awaitingNow).toBe(1);
    expect(a.collected[0].inferred).toBe(true);
  });

  it('compares with the previous report for each store and shipment', () => {
    const cur = run('Sahab');
    const prev = run('Sahab', now.minus({ days: 1 }), now.minus({ days: 2 }).toFormat('yyyy-MM-dd'));
    attachPrevious(cur, prev, all);
    expect(prev.kpis.awaitingNow).toBe(2); // only the two Hayat shipments existed then
    expect(cur.stores.find((s) => s.code === '0144')).toMatchObject({ prevAwaiting: 2, change: 'same' });
    expect(cur.stores.find((s) => s.code === '0110')).toMatchObject({ prevAwaiting: 0, change: 'worse' });
    expect(cur.awaiting.find((l) => l.branchCode === '0144')!.compare).toBe('overdue');
    expect(cur.awaiting.find((l) => l.branchCode === '0110')!.compare).toBe('new');
    expect(cur.previous?.kpis.awaitingNow).toBe(2);
    expect(cur.changes!.length).toBe(3);
  });

  it('helpers', () => {
    expect(changeOf(0, 0)).toBeNull();
    expect(changeOf(2, 5)).toBe('better');
    expect(changeOf(5, 5)).toBe('same');
    expect(changeOf(6, 5)).toBe('worse');
    expect(gradeFor(95)).toBe('A');
    expect(gradeFor(55)).toBe('E');
    const s = all[0];
    expect(awaitingAt(s, s.shipmentAt! - 1)).toBe(false);
    expect(awaitingAt(s, s.shipmentAt!)).toBe(true);
  });

  it('builds the external and internal workbooks from the designer layout', async () => {
    const a = run('Sahab');
    attachPrevious(a, run('Sahab', now.minus({ days: 1 }), now.minus({ days: 2 }).toFormat('yyyy-MM-dd')), all);
    const design = normalizeDesign(
      { ...DEFAULT_EXTERNAL_DESIGN, sheets: DEFAULT_EXTERNAL_DESIGN.sheets.map((s) => (s.id === 'stores' ? { ...s, name: 'My stores', columns: ['code', 'name', 'awaitingNow', 'prevAwaiting', 'change'] } : s)) },
      'external',
    );
    const buf = await buildWorkbook({ design, companies: [{ analysis: a, orders: all, events: [] }], notes: 'note' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toContain('My stores');
    expect(names).not.toContain('مقارنة الشركات'); // overview is internal only
    const ws = wb.getWorksheet('My stores')!;
    expect(ws.getRow(1).values).toEqual([, 'رمز الفرع', 'الفرع', 'بانتظار الاستلام', 'المنتظرة (التقرير السابق)', 'الاتجاه']);
    const hayatRow = ws.getRows(2, ws.rowCount - 1)!.find((r) => r.getCell(1).value === '0144')!;
    expect((hayatRow.getCell(1).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFEF9C3'); // yellow = unchanged
    const atiafRow = ws.getRows(2, ws.rowCount - 1)!.find((r) => r.getCell(1).value === '0110')!;
    expect((atiafRow.getCell(1).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFEE2E2'); // red = worse
    expect(String(wb.getWorksheet('الملخص')!.getCell('A1').value)).toContain('Sahab');

    const internal = await buildWorkbook({
      design: DEFAULT_INTERNAL_DESIGN,
      companies: [{ analysis: a, orders: all, events: [] }, { analysis: run('AJEX ( CA )'), orders: [], events: [] }],
      overview: { reportDate: yesterday, generatedAt: now.toISO()!, companies: [], totals: { awaitingNow: 0, overdueNow: 0, collectedDay: 0, createdDay: 0, storesPartial: 0, storesMissed: 0 } },
    });
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(internal);
    expect(wb2.worksheets[0].name).toBe('مقارنة الشركات');
    const stores = wb2.getWorksheet('الفروع')!;
    expect(stores.getRow(1).getCell(1).value).toBe('الشركة'); // company column in the internal report
    expect(stores.getRow(1).values).toContain('المشرف');
  });

  it('renders the PDF/preview HTML and e-mail per audience', () => {
    const a = run('Sahab');
    const ext = carrierReportHtml(a, DEFAULT_EXTERNAL_DESIGN, 'hello');
    expect(ext).toContain('hello');
    expect(ext).not.toContain('لم تُجهّز من موظفي الفرع');
    const int = carrierReportHtml(a, { ...DEFAULT_INTERNAL_DESIGN, sections: DEFAULT_INTERNAL_DESIGN.sections.map((s) => ({ ...s, enabled: true })) });
    expect(int).toContain('لم تُجهّز من موظفي الفرع');
    expect(int).toContain('أحمد'); // supervisor only internally
    const mail = carrierEmailHtml(a, DEFAULT_EXTERNAL_DESIGN, undefined, ['x.xlsx']);
    expect(mail).toContain('x.xlsx');
    expect(mail).not.toContain('<svg');
  });
});

describe('design normalisation', () => {
  it('fills missing sheets/sections and drops unknown columns', () => {
    const d = normalizeDesign({ sheets: [{ id: 'stores', enabled: false, name: 'a/b', columns: ['code', 'bogus'] }] as never, maxRows: 9999 }, 'external');
    expect(d.sheets[0]).toEqual({ id: 'stores', enabled: false, name: 'a b', columns: ['code'] });
    expect(d.sheets.length).toBe(DEFAULT_EXTERNAL_DESIGN.sheets.length);
    expect(d.maxRows).toBe(500);
    expect(d.audience).toBe('external');
    expect(d.compareColors).toBe(true);
  });
});

describe('Brevo client', () => {
  it('sends with attachments and explains a bad key', async () => {
    const mock = createBrevoMock();
    const url = await mock.listen();
    try {
      const ok = new BrevoClient({ apiKey: MOCK_BREVO_KEY, baseUrl: url });
      expect((await ok.account()).companyName).toBe('Mock Cardial');
      const r = await ok.send({ sender: { email: 'a@x.com' }, to: [{ email: 'b@y.com' }], subject: 'S', htmlContent: '<p>x</p>', attachments: [{ name: 'r.xlsx', content: Buffer.from('abc') }] });
      expect(r.messageId).toMatch(/mock/);
      expect(mock.state.sent[0]).toMatchObject({ to: ['b@y.com'], attachments: ['r.xlsx'] });
      const bad = new BrevoClient({ apiKey: 'wrong', baseUrl: url });
      await expect(bad.account()).rejects.toThrow(/check the API key/);
      await expect(ok.send({ sender: { email: 'a@x.com' }, to: [], subject: 'S', htmlContent: '' })).rejects.toThrow(/No recipients/);
    } finally {
      await mock.close();
    }
  });
});
