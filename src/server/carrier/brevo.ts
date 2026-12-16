/**
 * Brevo (ex-Sendinblue) transactional e-mail API v3.
 *  - GET  /account     → checks the API key
 *  - POST /smtp/email  → sends one e-mail with attachments (base64), returns { messageId }
 */
export interface BrevoConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs?: number;
}

export interface BrevoAddress {
  email: string;
  name?: string;
}

export interface BrevoMail {
  sender: BrevoAddress;
  to: BrevoAddress[];
  cc?: BrevoAddress[];
  replyTo?: BrevoAddress;
  subject: string;
  htmlContent: string;
  attachments?: { name: string; content: Buffer }[];
  tags?: string[];
}

export class BrevoError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** Brevo rejects a message whose attachments exceed this (base64 grows data by a third). */
export const BREVO_MAX_ATTACHMENTS_BYTES = 9 * 1024 * 1024;

export class BrevoClient {
  constructor(private cfg: BrevoConfig) {
    if (!cfg.apiKey) throw new BrevoError('Brevo API key is not configured', 0, 'CONFIG');
    if (!cfg.baseUrl) throw new BrevoError('Brevo API URL is not configured', 0, 'CONFIG');
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 60_000);
    let res: Response;
    try {
      res = await fetch(this.cfg.baseUrl.replace(/\/+$/, '') + path, {
        method,
        signal: ctrl.signal,
        headers: { 'api-key': this.cfg.apiKey.trim(), accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new BrevoError((e as Error).name === 'AbortError' ? 'Brevo did not answer in time' : `Cannot reach Brevo: ${(e as Error).message}`, 0, 'NETWORK');
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: text };
    }
    if (!res.ok) {
      const hint = res.status === 401 ? ' — check the API key (Brevo → SMTP & API → API keys)' : '';
      throw new BrevoError(`Brevo ${res.status}: ${data?.message ?? res.statusText}${hint}`, res.status, data?.code);
    }
    return data as T;
  }

  account(): Promise<{ email?: string; companyName?: string; firstName?: string; lastName?: string; plan?: { type?: string; credits?: number }[] }> {
    return this.call('GET', '/account');
  }

  async send(mail: BrevoMail): Promise<{ messageId: string }> {
    if (!mail.to.length) throw new BrevoError('No recipients', 0, 'NO_RECIPIENTS');
    const size = (mail.attachments ?? []).reduce((s, a) => s + a.content.length, 0);
    if (size > BREVO_MAX_ATTACHMENTS_BYTES) throw new BrevoError(`Attachments are too large for e-mail (${Math.round(size / 1024 / 1024)} MB). Turn off a sheet such as the status history.`, 0, 'TOO_LARGE');
    const body = {
      sender: mail.sender,
      to: mail.to,
      ...(mail.cc?.length ? { cc: mail.cc } : {}),
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      subject: mail.subject,
      htmlContent: mail.htmlContent,
      ...(mail.attachments?.length ? { attachment: mail.attachments.map((a) => ({ name: a.name, content: a.content.toString('base64') })) } : {}),
      ...(mail.tags?.length ? { tags: mail.tags } : {}),
    };
    const r = await this.call<{ messageId?: string; messageIds?: string[] }>('POST', '/smtp/email', body);
    return { messageId: r.messageId ?? r.messageIds?.[0] ?? '' };
  }
}
