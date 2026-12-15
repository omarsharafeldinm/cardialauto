import { loadEnv } from './config/env.js';
import { buildApp } from './app.js';

const env = loadEnv();
const { app, services } = await buildApp(env, { logger: true });

if (!env.disableScheduler) services.scheduler.start();

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port: env.port, host: env.host });
app.log.info(`Cardial SCM Automation listening on http://${env.host}:${env.port}`);
