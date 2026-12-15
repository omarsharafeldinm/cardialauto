import path from 'node:path';
import type { Env } from './config/env.js';
import { openDatabase, type DB } from './db/database.js';
import { SecretBox } from './lib/crypto.js';
import { SettingsService } from './services/settings.js';
import { ActivityLog } from './services/activity.js';
import { UserService } from './services/users.js';
import { MasterData } from './services/masterData.js';
import { OrderStore } from './ingest/store.js';
import { Renderer } from './report/renderer.js';
import { OtoClient } from './oto/client.js';
import { GowaClient } from './gowa/client.js';

/** Everything the services share. One instance per running app (or per test). */
export class AppContext {
  readonly db: DB;
  readonly settings: SettingsService;
  readonly activity: ActivityLog;
  readonly users: UserService;
  readonly master: MasterData;
  readonly store: OrderStore;
  readonly renderer: Renderer;
  private oto: OtoClient | null = null;

  constructor(readonly env: Env) {
    this.db = openDatabase(path.join(env.dataDir, 'cardial.db'));
    this.settings = new SettingsService(this.db, new SecretBox(env.appSecret));
    this.activity = new ActivityLog(this.db);
    this.users = new UserService(this.db);
    this.master = new MasterData(this.db);
    this.store = new OrderStore(this.db);
    this.renderer = new Renderer();
    if (this.master.isEmpty()) this.master.seedDefaults();
    // Rebuild API clients whenever their settings change.
    this.settings.onChange((keys) => {
      if (keys.some((k) => k.startsWith('oto.'))) this.oto = null;
    });
  }

  get reportsDir(): string {
    return path.join(this.env.dataDir, 'reports');
  }

  /** OTO client (cached so the access token is reused until settings change). */
  otoClient(): OtoClient {
    if (!this.oto) {
      const s = this.settings.all();
      this.oto = new OtoClient({ baseUrl: s['oto.baseUrl'], refreshToken: s['oto.refreshToken'], requestDelayMs: s['oto.requestDelayMs'] });
    }
    return this.oto;
  }

  gowaClient(): GowaClient {
    const s = this.settings.all();
    return new GowaClient({ baseUrl: s['gowa.baseUrl'], username: s['gowa.username'], password: s['gowa.password'], deviceId: s['gowa.deviceId'] });
  }

  async close(): Promise<void> {
    await this.renderer.close();
    this.db.close();
  }
}
