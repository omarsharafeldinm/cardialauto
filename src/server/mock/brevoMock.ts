/** In-memory imitation of the Brevo v3 API (account + transactional e-mail) for tests and dev. */
import http from 'node:http';

export const MOCK_BREVO_KEY = 'xkeysib-mock-key';

export interface BrevoMockState {
  sent: Array<{ to: string[]; cc: string[]; subject: string; attachments: string[]; html: string; sender: string }>;
}

export function createBrevoMock() {
  const state: BrevoMockState = { sent: [] };
  let seq = 1;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/^\/v3/, '');
    let raw = '';
    for await (const c of req) raw += c;
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.headers['api-key'] !== MOCK_BREVO_KEY) return send(401, { code: 'unauthorized', message: 'Key not found' });
    if (path === '/account' && req.method === 'GET') return send(200, { email: 'ops@example.com', companyName: 'Mock Cardial', plan: [{ type: 'free', credits: 300 }] });
    if (path === '/smtp/email' && req.method === 'POST') {
      const b = JSON.parse(raw || '{}');
      if (!b.sender?.email || !b.to?.length || !b.subject) return send(400, { code: 'missing_parameter', message: 'sender, to and subject are required' });
      state.sent.push({
        to: b.to.map((t: { email: string }) => t.email),
        cc: (b.cc ?? []).map((t: { email: string }) => t.email),
        subject: b.subject,
        attachments: (b.attachment ?? []).map((a: { name: string }) => a.name),
        html: String(b.htmlContent ?? ''),
        sender: b.sender.email,
      });
      return send(201, { messageId: `<mock-${seq++}@smtp-relay.mailin.fr>` });
    }
    if (path === '/__sent') return send(200, state.sent);
    send(404, { message: `Mock Brevo: no route ${req.method} ${path}` });
  });
  return {
    state,
    server,
    async listen(port = 0): Promise<string> {
      await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
      return `http://127.0.0.1:${(server.address() as { port: number }).port}/v3`;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
