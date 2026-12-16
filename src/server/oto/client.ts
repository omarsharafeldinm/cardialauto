import { sleep } from '../lib/util.js';

/**
 * Client for the OTO REST API v2 (https://apis.tryoto.com).
 * - Exchanges the permanent refresh token for a 1-hour access token, cached and refreshed early.
 * - Retries 401 once with a fresh token; backs off on 429 / OTO1105 / OTO1143 and 5xx.
 */
export interface OtoConfig {
  baseUrl: string;
  refreshToken: string;
  requestDelayMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  /** Override back-off waits (tests). */
  backoffMs?: (attempt: number, retryAfterSec?: number) => number;
}

export class OtoError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

export interface OtoOrder {
  orderId: string;
  id?: string | number;
  status: string;
  pickupLocationCode?: string;
  pickupLocation?: string;
  orderDate?: string;
  modifiedDate?: string;
  [k: string]: unknown;
}

export interface OtoHistoryItem {
  orderId: string;
  otoId?: string;
  status?: string;
  warehouseName?: string;
  history: { date: string; status: string; description?: string; deliveryCompany?: string }[];
  [k: string]: unknown;
}

export interface OtoPickupLocation {
  code: string;
  name: string;
  city?: string;
  id?: number;
  [k: string]: unknown;
}

/** Remove whitespace, quotes and invisible characters a copy-paste may add around or inside a token. */
export function cleanToken(raw: string | undefined): string {
  return String(raw ?? '')
    .replace(/^\s*(bearer\s+)?/i, '')
    .replace(/[\s\u200B-\u200F\u202A-\u202E\u2060\uFEFF"'`]/g, '');
}

export class OtoClient {
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private lastRequestAt = 0;
  private tokenPromise: Promise<string> | null = null;
  public requestCount = 0;

  constructor(private cfg: OtoConfig) {
    if (!cfg.baseUrl) throw new OtoError('OTO base URL is not configured', 0, 'CONFIG');
    // Tokens never contain whitespace; copying from a phone or e-mail often adds spaces,
    // line breaks, quotes or invisible characters, which OTO then rejects.
    this.cfg = { ...cfg, baseUrl: cfg.baseUrl.trim(), refreshToken: cleanToken(cfg.refreshToken) };
  }

  private url(path: string, query?: Record<string, unknown>): string {
    const u = new URL(this.cfg.baseUrl.replace(/\/+$/, '') + path);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  private async fetchJson(url: string, init: RequestInit): Promise<{ status: number; body: any; headers: Headers }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 30_000);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      const text = await res.text();
      let body: any = text;
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        /* non-JSON */
      }
      return { status: res.status, body, headers: res.headers };
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? 'OTO request timed out' : `Cannot reach OTO: ${(e as Error).message}`;
      throw new OtoError(msg, 0, 'NETWORK');
    } finally {
      clearTimeout(timer);
    }
  }

  /** POST /refreshToken → access_token (valid 3600s). */
  async getAccessToken(force = false): Promise<string> {
    if (!force && this.accessToken && Date.now() < this.tokenExpiresAt) return this.accessToken;
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = (async () => {
      if (!this.cfg.refreshToken) throw new OtoError('OTO refresh token is not configured', 0, 'CONFIG');
      const { status, body } = await this.fetchJson(this.url('/refreshToken'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh_token: this.cfg.refreshToken }),
      });
      this.requestCount++;
      if (status >= 400 || !body?.access_token) {
        if (body?.otoErrorCode === 'OTO1083' || body?.error?.message === 'INVALID_REFRESH_TOKEN') {
          throw new OtoError(
            `OTO does not accept this refresh token (INVALID_REFRESH_TOKEN). Copy the Refresh Token again from OTO → Settings → API Integrations (not the API key). If it was regenerated, the old one stops working. Received ${this.cfg.refreshToken.length} characters starting "${this.cfg.refreshToken.slice(0, 6)}…".`,
            status || 400,
            'OTO1083',
            body,
          );
        }
        throw new OtoError(
          `OTO rejected the refresh token (${status}${body?.otoErrorMessage ? `: ${body.otoErrorMessage}` : body?.message ? `: ${body.message}` : ''})`,
          status || 401,
          body?.otoErrorCode ?? 'AUTH',
          body,
        );
      }
      const ttl = Number(body.expires_in ?? 3600);
      this.accessToken = String(body.access_token);
      this.tokenExpiresAt = Date.now() + Math.max(60, ttl - 300) * 1000; // refresh 5 min early
      return this.accessToken;
    })();
    try {
      return await this.tokenPromise;
    } finally {
      this.tokenPromise = null;
    }
  }

  private async throttle(): Promise<void> {
    // Reserve the next slot first, so requests started in parallel stay `gap` apart.
    const gap = this.cfg.requestDelayMs ?? 0;
    const slot = Math.max(Date.now(), this.lastRequestAt + gap);
    this.lastRequestAt = slot;
    const wait = slot - Date.now();
    if (wait > 0) await sleep(wait);
  }

  async request<T = any>(method: string, path: string, opts: { query?: Record<string, unknown>; body?: unknown } = {}): Promise<T> {
    const maxRetries = this.cfg.maxRetries ?? 3;
    let authRetried = false;
    for (let attempt = 1; ; attempt++) {
      const token = await this.getAccessToken();
      await this.throttle();
      const { status, body, headers } = await this.fetchJson(this.url(path, opts.query), {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      this.requestCount++;
      const otoCode: string | undefined = body?.otoErrorCode ?? body?.errorCode;
      if (status === 401 && !authRetried) {
        authRetried = true;
        this.accessToken = null;
        await this.getAccessToken(true);
        attempt--;
        continue;
      }
      const throttled = status === 429 || otoCode === 'OTO1105' || otoCode === 'OTO1143';
      if ((throttled || status >= 500) && attempt < maxRetries) {
        const retryAfter = Number(headers.get('retry-after') ?? '') || undefined;
        const wait = this.cfg.backoffMs
          ? this.cfg.backoffMs(attempt, retryAfter)
          : throttled
            ? (retryAfter ?? 60) * 1000
            : 1000 * 2 ** attempt;
        await sleep(wait);
        continue;
      }
      if (status >= 400 || body?.success === false) {
        const msg = body?.otoErrorMessage ?? body?.errorMsg ?? body?.message ?? `HTTP ${status}`;
        throw new OtoError(`OTO ${method} ${path} failed: ${msg}`, status, otoCode, body);
      }
      return body as T;
    }
  }

  healthCheck(): Promise<{ status: string }> {
    return this.request('GET', '/healthCheck');
  }

  accountInfo(): Promise<Record<string, unknown>> {
    return this.request('GET', '/accountInfo');
  }

  async pickupLocations(status = 'active'): Promise<{ warehouses: OtoPickupLocation[]; branches: OtoPickupLocation[] }> {
    const body = await this.request('GET', '/getPickupLocationList', { query: { status } });
    return { warehouses: body?.warehouses ?? [], branches: body?.branches ?? [] };
  }

  /** One page of GET /orders. */
  async ordersPage(query: {
    page: number;
    perPage?: number;
    minDate?: string;
    maxDate?: string;
    status?: string;
    modifiedDate?: string;
  }): Promise<{ orders: OtoOrder[]; totalPage: number }> {
    const body = await this.request('GET', '/orders', { query: { perPage: 100, ...query } });
    // An empty result still contains one placeholder object without an orderId.
    const orders: OtoOrder[] = (body?.orders ?? []).filter((o: OtoOrder) => o && o.orderId !== undefined && o.orderId !== null && o.orderId !== '');
    const totalPage = Number(body?.totalPage ?? 0);
    return { orders, totalPage: Number.isFinite(totalPage) ? totalPage : 0 };
  }

  /** All pages of GET /orders (max 100 per page). After the first page the rest are fetched `concurrency` at a time. */
  async allOrders(query: { minDate?: string; maxDate?: string; status?: string; modifiedDate?: string }, maxPages = 500, concurrency = 1): Promise<OtoOrder[]> {
    const first = await this.ordersPage({ ...query, page: 1 });
    const out: OtoOrder[] = [...first.orders];
    const last = Math.min(maxPages, first.totalPage);
    if (!first.orders.length || last <= 1) return out;
    if (concurrency <= 1) {
      for (let page = 2; page <= last; page++) {
        const { orders } = await this.ordersPage({ ...query, page });
        out.push(...orders);
        if (!orders.length) break;
      }
      return out;
    }
    const pages = Array.from({ length: last - 1 }, (_, i) => i + 2);
    const results = new Map<number, OtoOrder[]>();
    let next = 0;
    const worker = async () => {
      while (next < pages.length) {
        const page = pages[next++];
        results.set(page, (await this.ordersPage({ ...query, page })).orders);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, worker));
    for (const p of pages) out.push(...(results.get(p) ?? []));
    return out;
  }

  async orderHistory(orderIds: string[]): Promise<OtoHistoryItem[]> {
    if (!orderIds.length) return [];
    try {
      const body = await this.request('POST', '/orderHistory', { body: { orderIds } });
      return body?.items ?? [];
    } catch (e) {
      // OTO answers 409 when none of the ids exist; treat that as "no history".
      if (e instanceof OtoError && e.status === 409) return [];
      throw e;
    }
  }

  listWebhooks(): Promise<any> {
    return this.request('GET', '/webhook');
  }

  registerWebhook(input: { url: string; secretKey?: string; authorizationKey?: string; webhookType?: string }): Promise<any> {
    return this.request('POST', '/webhook', {
      body: { method: 'post', webhookType: 'orderStatus', ...input },
    });
  }

  deleteWebhook(id: string): Promise<any> {
    return this.request('DELETE', '/webhook', { query: { id } });
  }
}
