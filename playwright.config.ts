import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const dataDir = path.join(os.tmpdir(), `cardial-e2e-${process.pid}`);

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:8091', locale: 'en-GB', viewport: { width: 1440, height: 900 } },
  webServer: [
    { command: 'npx tsx src/server/mock/runMocks.ts', port: 4020, reuseExistingServer: true },
    {
      command: 'node dist/server/server/index.js',
      port: 8091,
      reuseExistingServer: false,
      env: { PORT: '8091', HOST: '127.0.0.1', DATA_DIR: dataDir, DISABLE_SCHEDULER: 'true', NODE_ENV: 'production', LOG_LEVEL: 'warn' },
    },
  ],
});
