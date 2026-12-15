import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT_DIR } from '../lib/paths.js';

/**
 * Only bootstrap values live in the environment. Everything else (OTO, GOWA, schedule,
 * branches, templates…) is configured from the UI and stored in the database.
 */
export interface Env {
  port: number;
  host: string;
  dataDir: string;
  appSecret: string;
  nodeEnv: string;
  disableScheduler: boolean;
  logLevel: string;
}

function loadOrCreateSecret(dataDir: string): string {
  const file = path.join(dataDir, '.app-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export function loadEnv(overrides: Partial<Env> = {}): Env {
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? path.join(ROOT_DIR, 'data'));
  fs.mkdirSync(dataDir, { recursive: true });
  return {
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? '0.0.0.0',
    appSecret: process.env.APP_SECRET || loadOrCreateSecret(dataDir),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    disableScheduler: process.env.DISABLE_SCHEDULER === 'true',
    logLevel: process.env.LOG_LEVEL ?? 'info',
    ...overrides,
    dataDir,
  };
}
