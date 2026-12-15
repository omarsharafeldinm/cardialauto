/** In-memory imitation of GOWA v10 (go-whatsapp-web-multidevice) for tests and `npm run dev:mock`. */
import http from 'node:http';

export const MOCK_GOWA_USER = 'admin';
export const MOCK_GOWA_PASSWORD = 'secret';
export const MOCK_GOWA_DEVICE = 'cardial';

// 1×1 transparent PNG, enough to stand in for the login QR code.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

export interface SentMessage {
  kind: 'text' | 'image';
  device: string;
  phone: string;
  message?: string;
  caption?: string;
  bytes?: number;
  idempotencyKey?: string;
}

export function createGowaMock() {
  const state = {
    devices: [{ id: MOCK_GOWA_DEVICE, display_name: 'Cardial reports', state: 'logged_in', jid: '966500000000:1@s.whatsapp.net' }] as { id: string; display_name?: string; state: string; jid?: string }[],
    groups: [
      { JID: '120363000000000001@g.us', Name: 'Cardial Operations', Participants: [{}, {}, {}] },
      { JID: '120363000000000002@g.us', Name: 'Regional Supervisors', Participants: [{}, {}] },
    ],
    sent: [] as SentMessage[],
    seenKeys: new Set<string>(),
  };
  const expected = 'Basic ' + Buffer.from(`${MOCK_GOWA_USER}:${MOCK_GOWA_PASSWORD}`).toString('base64');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const ok = (results: unknown, message = 'Success') => send(200, { code: 'SUCCESS', message, results });

    if (req.headers.authorization !== expected) return send(401, { code: 'UNAUTHORIZED', message: 'Unauthorized' });
    const device = String(req.headers['x-device-id'] ?? '');
    const p = url.pathname;

    if (p === '/app/info') return ok({ version: 'v10.0.0-mock', os: 'linux' });
    if (p === '/devices' && req.method === 'GET') return ok(state.devices);
    if (p === '/devices' && req.method === 'POST') {
      const id = JSON.parse(raw.toString() || '{}').device_id;
      if (state.devices.some((d) => d.id === id)) return send(409, { code: 'DEVICE_EXISTS', message: 'Device already exists' });
      state.devices.push({ id, state: 'disconnected' });
      return ok({ id });
    }
    const m = /^\/devices\/([^/]+)\/(status|login|login\/code)$/.exec(p);
    if (m) {
      const d = state.devices.find((x) => x.id === decodeURIComponent(m[1]));
      if (!d) return send(404, { code: 'NOT_FOUND', message: 'Device not found' });
      if (m[2] === 'status') return ok({ device_id: d.id, is_connected: d.state === 'logged_in', is_logged_in: d.state === 'logged_in', jid: d.jid });
      if (m[2] === 'login') return ok({ qr_link: '/statics/qrcode/scan-qr-mock.png', qr_duration: 30 });
      return ok({ pair_code: 'MOCK-1234' });
    }
    if (p.startsWith('/statics/')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    if (p === '/user/my/groups') return ok({ data: state.groups });

    if (p === '/send/message' || p === '/send/image') {
      if (!state.devices.some((d) => d.id === device && d.state === 'logged_in')) return send(400, { code: 'NOT_LOGGED_IN', message: 'Device is not logged in' });
      const key = String(req.headers['idempotency-key'] ?? '');
      if (key && state.seenKeys.has(key)) return ok({ message_id: `dup-${key}`, status: 'duplicate' });
      if (key) state.seenKeys.add(key);
      if (p === '/send/message') {
        const b = JSON.parse(raw.toString() || '{}');
        state.sent.push({ kind: 'text', device, phone: b.phone, message: b.message, idempotencyKey: key || undefined });
      } else {
        const form = await new Response(raw, { headers: { 'content-type': String(req.headers['content-type']) } }).formData();
        const image = form.get('image') as Blob | null;
        state.sent.push({ kind: 'image', device, phone: String(form.get('phone')), caption: String(form.get('caption') ?? ''), bytes: image?.size ?? 0, idempotencyKey: key || undefined });
      }
      return ok({ message_id: `mock-${state.sent.length}`, status: 'sent' });
    }
    send(404, { code: 'NOT_FOUND', message: `Mock GOWA: no route ${req.method} ${p}` });
  });

  return {
    state,
    server,
    async listen(port = 0): Promise<string> {
      await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
      return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
