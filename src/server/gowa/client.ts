/**
 * Client for an existing GOWA (go-whatsapp-web-multidevice v10) instance, e.g. one hosted as a
 * separate resource on Coolify. Uses Basic Auth and the X-Device-Id header.
 */
export interface GowaConfig {
  baseUrl: string;
  username?: string;
  password?: string;
  deviceId?: string;
  timeoutMs?: number;
}

export class GowaError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

export interface GowaGroup {
  jid: string;
  name: string;
  participantCount?: number;
}

export class GowaClient {
  constructor(private cfg: GowaConfig) {
    if (!cfg.baseUrl) throw new GowaError('GOWA URL is not configured', 0, 'CONFIG');
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json', ...extra };
    if (this.cfg.username || this.cfg.password) {
      h.Authorization = `Basic ${Buffer.from(`${this.cfg.username ?? ''}:${this.cfg.password ?? ''}`).toString('base64')}`;
    }
    if (this.cfg.deviceId) h['X-Device-Id'] = this.cfg.deviceId;
    return h;
  }

  url(path: string): string {
    return this.cfg.baseUrl.replace(/\/+$/, '') + path;
  }

  private async call<T = any>(method: string, path: string, init: { json?: unknown; form?: FormData; headers?: Record<string, string> } = {}): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 60_000);
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        method,
        headers: this.headers({ ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...init.headers }),
        body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
        signal: ctrl.signal,
      });
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? 'GOWA request timed out' : `Cannot reach GOWA: ${(e as Error).message}`;
      throw new GowaError(msg, 0, 'NETWORK');
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let body: any = text;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      /* non-JSON */
    }
    if (res.status === 401) throw new GowaError('GOWA rejected the username/password (401)', 401, 'AUTH');
    if (!res.ok || (body?.code && body.code !== 'SUCCESS')) {
      throw new GowaError(`GOWA ${path} failed: ${body?.message ?? `HTTP ${res.status}`}`, res.status, body?.code);
    }
    return body as T;
  }

  async appInfo(): Promise<Record<string, unknown>> {
    return (await this.call('GET', '/app/info')).results ?? {};
  }

  async devices(): Promise<Array<{ id: string; display_name?: string; state?: string; jid?: string }>> {
    const body = await this.call('GET', '/devices');
    const r = body.results;
    return Array.isArray(r) ? r : (r?.data ?? []);
  }

  async deviceStatus(deviceId = this.cfg.deviceId): Promise<{ device_id: string; is_connected: boolean; is_logged_in: boolean; jid?: string }> {
    if (!deviceId) throw new GowaError('Device ID is not configured', 0, 'CONFIG');
    return (await this.call('GET', `/devices/${encodeURIComponent(deviceId)}/status`)).results;
  }

  async createDevice(deviceId: string): Promise<Record<string, unknown>> {
    return (await this.call('POST', '/devices', { json: { device_id: deviceId } })).results ?? {};
  }

  async loginQr(deviceId = this.cfg.deviceId): Promise<{ qr_link: string; qr_duration: number }> {
    if (!deviceId) throw new GowaError('Device ID is not configured', 0, 'CONFIG');
    return (await this.call('GET', `/devices/${encodeURIComponent(deviceId)}/login`)).results;
  }

  async loginWithCode(phone: string, deviceId = this.cfg.deviceId): Promise<{ pair_code?: string }> {
    if (!deviceId) throw new GowaError('Device ID is not configured', 0, 'CONFIG');
    return (await this.call('POST', `/devices/${encodeURIComponent(deviceId)}/login/code`, { json: { phone } })).results ?? {};
  }

  async groups(): Promise<GowaGroup[]> {
    const body = await this.call('GET', '/user/my/groups');
    const r = body.results;
    const list: any[] = Array.isArray(r) ? r : (r?.data ?? []);
    return list
      .map((g) => ({
        jid: String(g.jid ?? g.JID ?? ''),
        name: String(g.name ?? g.Name ?? g.subject ?? ''),
        participantCount: g.participant_count ?? g.Participants?.length,
      }))
      .filter((g) => g.jid);
  }

  async sendMessage(phone: string, message: string, idempotencyKey?: string): Promise<{ message_id: string }> {
    const body = await this.call('POST', '/send/message', {
      json: { phone, message },
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    });
    return body.results ?? {};
  }

  async sendImage(
    phone: string,
    png: Buffer,
    opts: { caption?: string; filename?: string; compress?: boolean; idempotencyKey?: string } = {},
  ): Promise<{ message_id: string }> {
    const form = new FormData();
    form.set('phone', phone);
    if (opts.caption) form.set('caption', opts.caption);
    form.set('compress', String(opts.compress ?? false));
    form.set('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), opts.filename ?? 'report.png');
    const body = await this.call('POST', '/send/image', {
      form,
      headers: opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {},
    });
    return body.results ?? {};
  }

  /** Fetch a GOWA static file (e.g. login QR) with credentials, for proxying to the browser. */
  async fetchStatic(link: string): Promise<{ contentType: string; data: Buffer }> {
    const base = new URL(this.cfg.baseUrl);
    const target = new URL(link, base);
    // Only proxy files from the configured GOWA host, never arbitrary URLs.
    if (target.origin !== base.origin && !target.pathname.startsWith('/statics/')) {
      throw new GowaError('Refusing to fetch a file outside the GOWA server', 400, 'BAD_URL');
    }
    const url = target.origin === base.origin ? target : new URL(target.pathname, base);
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new GowaError(`Could not load ${url.pathname} (${res.status})`, res.status);
    return { contentType: res.headers.get('content-type') ?? 'image/png', data: Buffer.from(await res.arrayBuffer()) };
  }
}
