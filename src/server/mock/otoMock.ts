/**
 * A small in-memory imitation of the OTO API v2, used by tests and `npm run dev:mock`.
 * It follows the behaviours seen on the real API: UTC timestamps, an exclusive maxDate,
 * 409 from /orderHistory when no id exists, and a placeholder row for empty pages.
 */
import http from 'node:http';
import { DateTime } from 'luxon';

export const MOCK_OTO_REFRESH_TOKEN = 'mock-refresh-token';

interface MockEvent {
  date: string; // 'yyyy-MM-dd HH:mm:ss' UTC
  status: string;
  description: string;
}

interface MockOrder {
  orderId: string;
  id: number;
  status: string;
  pickupLocationCode: string;
  pickupLocation: string;
  orderDate: string;
  modifiedDate: string;
  history: MockEvent[];
}

const BRANCHES = [
  { code: '0144', name: 'Hayat mall 144 / C', city: 'Riyadh' },
  { code: '0045', name: 'Jaw Mall 45 / C', city: 'Riyadh' },
  { code: '0110', name: 'Atiaf Mall 110 / C', city: 'Riyadh' },
  { code: '0003', name: 'HO-Riyadh-C-3', city: 'Riyadh' },
];

const fmt = (d: DateTime) => d.toUTC().toFormat('yyyy-MM-dd HH:mm:ss');

export interface OtoMockState {
  orders: MockOrder[];
  webhooks: { id: number; url: string; method: string; webhookType: string }[];
  requests: { method: string; path: string }[];
  /** Make /refreshToken fail (to test error handling). */
  failAuth: boolean;
}

/** Today's demo orders: 2 pending at Hayat, 1 completed at Jaw, 1 rejected by Atiaf then pending at Jaw. */
export function demoOrders(now = DateTime.utc()): MockOrder[] {
  const at = (minutesAgo: number) => fmt(now.minus({ minutes: minutesAgo }));
  const assigned = (b: (typeof BRANCHES)[number], m: number): MockEvent => ({ date: at(m), status: 'branchAssigned', description: `Order Assigned to ${b.name} by OTO Order Automation` });
  const [hayat, jaw, atiaf] = BRANCHES;
  const mk = (n: number, status: string, branch: (typeof BRANCHES)[number], history: MockEvent[]): MockOrder => ({
    orderId: `MOCK-${n}`,
    id: 9000 + n,
    status,
    pickupLocationCode: branch.code,
    pickupLocation: branch.name,
    orderDate: history[0].date,
    modifiedDate: history[history.length - 1].date,
    history,
  });
  return [
    mk(1, 'branchAssigned', hayat, [{ date: at(50), status: 'new', description: 'Order created' }, assigned(hayat, 45)]),
    mk(2, 'branchAssigned', hayat, [{ date: at(30), status: 'new', description: 'Order created' }, assigned(hayat, 28)]),
    mk(3, 'shipmentCreated', jaw, [{ date: at(40), status: 'new', description: 'Order created' }, assigned(jaw, 38), { date: at(20), status: 'shipmentCreated', description: 'Shipment created' }]),
    mk(4, 'branchAssigned', jaw, [
      { date: at(35), status: 'new', description: 'Order created' },
      assigned(atiaf, 33),
      { date: at(25), status: 'notAvailableBR', description: `Order Not Available in ${atiaf.name} by 3838` },
      { date: at(24), status: 'branchAssigned', description: `Order Reassigned to ${jaw.name} by OTO Order Automation` },
    ]),
  ];
}

export function createOtoMock(initial: Partial<OtoMockState> = {}) {
  const state: OtoMockState = { orders: demoOrders(), webhooks: [], requests: [], failAuth: false, ...initial };
  let webhookSeq = 1;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/^\/rest\/v2/, '');
    state.requests.push({ method: req.method ?? 'GET', path });
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    if (path === '/refreshToken' && req.method === 'POST') {
      if (state.failAuth || body.refresh_token !== MOCK_OTO_REFRESH_TOKEN) return send(401, { success: false, otoErrorCode: 'OTO1001', otoErrorMessage: 'Invalid refresh token' });
      return send(200, { access_token: 'mock-access-token', expires_in: 3600, token_type: 'Bearer' });
    }
    if (req.headers.authorization !== 'Bearer mock-access-token') return send(401, { success: false, message: 'Unauthorized' });

    if (path === '/healthCheck') return send(200, { status: 'UP' });
    if (path === '/accountInfo') return send(200, { success: true, account: { name: 'Mock Store' } });
    if (path === '/getPickupLocationList') {
      return send(200, { success: true, warehouses: [{ code: '00', name: 'Main Warehouse', city: 'Riyadh' }], branches: BRANCHES });
    }
    if (path === '/orders') {
      const status = url.searchParams.get('status');
      const modified = url.searchParams.get('modifiedDate');
      const perPage = Math.min(100, Number(url.searchParams.get('perPage') ?? 100));
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
      let list = state.orders;
      if (status) list = list.filter((o) => o.status === status);
      if (modified) list = list.filter((o) => o.modifiedDate.startsWith(modified));
      const slice = list.slice((page - 1) * perPage, page * perPage).map(({ history: _h, ...o }) => o);
      const totalPage = Math.ceil(list.length / perPage);
      // The real API answers an empty page with one placeholder order that has no orderId.
      return send(200, { success: true, totalCount: list.length, totalPage, currentPage: page, orders: slice.length ? slice : [{ status: null }] });
    }
    if (path === '/orderHistory' && req.method === 'POST') {
      const ids: string[] = body.orderIds ?? [];
      const items = state.orders
        .filter((o) => ids.includes(o.orderId))
        .map((o) => ({ orderId: o.orderId, otoId: String(o.id), status: o.status, branchName: o.pickupLocation, history: [...o.history].reverse() }));
      if (!items.length) return send(409, { success: false, otoErrorMessage: 'No orders found' });
      return send(200, { success: true, items });
    }
    if (path === '/webhook') {
      if (req.method === 'GET') return send(200, { success: true, webhooks: state.webhooks });
      if (req.method === 'POST') {
        const w = { id: webhookSeq++, url: body.url, method: body.method ?? 'post', webhookType: body.webhookType ?? 'orderStatus' };
        state.webhooks.push(w);
        return send(200, { success: true, id: w.id });
      }
      if (req.method === 'DELETE') {
        state.webhooks = state.webhooks.filter((w) => String(w.id) !== url.searchParams.get('id'));
        return send(200, { success: true });
      }
    }
    send(404, { success: false, message: `Mock OTO: no route ${req.method} ${path}` });
  });

  return {
    state,
    server,
    async listen(port = 0): Promise<string> {
      await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
      const addr = server.address() as { port: number };
      return `http://127.0.0.1:${addr.port}/rest/v2`;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
