import { chromium, type Browser } from 'playwright';

/**
 * Renders report HTML to PNG with a single shared headless Chromium. Fonts and the logo are
 * embedded in the HTML, so rendering never touches the network.
 */
export class Renderer {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private opts: { scale?: number; executablePath?: string } = {}) {}

  private async getBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (!this.launching) {
      this.launching = chromium
        .launch({
          headless: true,
          executablePath: this.opts.executablePath || process.env.CHROMIUM_PATH || undefined,
          args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
        })
        .then((b) => {
          this.browser = b;
          return b;
        })
        .finally(() => {
          this.launching = null;
        });
    }
    return this.launching;
  }

  /** Render one HTML page; calls are serialised to keep memory flat. */
  render(html: string): Promise<Buffer> {
    const job = this.queue.then(() => this.renderNow(html));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async renderNow(html: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    const context = await browser.newContext({ deviceScaleFactor: this.opts.scale ?? 2, viewport: { width: 1200, height: 800 } });
    try {
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const el = await page.$('#report');
      if (!el) throw new Error('Report template has no #report element');
      return await el.screenshot({ type: 'png', animations: 'disabled' });
    } finally {
      await context.close();
    }
  }

  /** Render a full HTML document to an A4 PDF (used by the delivery-company reports). */
  pdf(html: string): Promise<Buffer> {
    const job = this.queue.then(async () => {
      const browser = await this.getBrowser();
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.setContent(html, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        return await page.pdf({ format: 'A4', printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' }, preferCSSPageSize: true });
      } finally {
        await context.close();
      }
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }
}
