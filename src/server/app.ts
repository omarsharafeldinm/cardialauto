import { apiAllowed } from '../shared/screens.js';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { AppContext } from './context.js';
import type { Env } from './config/env.js';
import { HttpError } from './services/users.js';
import { ReportService } from './report/service.js';
import { Scheduler } from './scheduler/scheduler.js';
import { WEB_DIST_DIR } from './lib/paths.js';
import { authRoutes } from './routes/auth.js';
import { settingsRoutes } from './routes/settings.js';
import { masterRoutes } from './routes/master.js';
import { integrationRoutes } from './routes/integrations.js';
import { reportRoutes } from './routes/reports.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { webhookRoutes } from './routes/webhook.js';
import { carrierRoutes } from './routes/carriers.js';
import { analyticsRoutes } from './routes/analytics.js';
import { AnalyticsService } from './analytics/service.js';
import { CarrierService } from './carrier/service.js';
import type { User } from '../shared/types.js';

export const SESSION_COOKIE = 'cardial_session';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
}

export interface Services {
  ctx: AppContext;
  reports: ReportService;
  scheduler: Scheduler;
  carriers: CarrierService;
  analytics: AnalyticsService;
}

export async function buildApp(env: Env, opts: { logger?: boolean } = {}): Promise<{ app: FastifyInstance; services: Services }> {
  const ctx = new AppContext(env);
  const reports = new ReportService(ctx);
  const carriers = new CarrierService(ctx);
  const scheduler = new Scheduler(ctx, reports, carriers);
  const analytics = new AnalyticsService(ctx, carriers);
  const services: Services = { ctx, reports, scheduler, carriers, analytics };

  const app = Fastify({
    logger: opts.logger ? { level: env.logLevel } : false,
    bodyLimit: 10 * 1024 * 1024,
    trustProxy: true,
  });
  await app.register(cookie);

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req, reply) => {
    req.user = ctx.users.userForToken(req.cookies[SESSION_COOKIE]);
    // Screens the administrator has not given this user are closed on the server too.
    if (req.user && req.url.startsWith('/api/') && !apiAllowed(req.user, req.method, req.url)) {
      return reply.status(403).send({ error: 'You do not have access to this screen' });
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    const status = err instanceof HttpError ? err.statusCode : (err.statusCode ?? 500);
    if (status >= 500) req.log.error(err);
    reply.status(status).send({ error: err.message || 'Unexpected error' });
  });

  await app.register(
    async (api) => {
      await authRoutes(api, services);
      await settingsRoutes(api, services);
      await masterRoutes(api, services);
      await integrationRoutes(api, services);
      await reportRoutes(api, services);
      await dashboardRoutes(api, services);
      await carrierRoutes(api, services);
      await analyticsRoutes(api, services);
    },
    { prefix: '/api' },
  );
  await webhookRoutes(app, services);

  // Single-page app (built by Vite) with history-API fallback.
  if (fs.existsSync(path.join(WEB_DIST_DIR, 'index.html'))) {
    await app.register(fastifyStatic, { root: WEB_DIST_DIR, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api') || req.url.startsWith('/webhooks')) return reply.status(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', async () => {
    scheduler.stop();
    await ctx.close();
  });

  return { app, services };
}

/* ---------------- auth guards ---------------- */

export async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!req.user) {
    reply.status(401).send({ error: 'Please sign in' });
  }
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!req.user) {
    reply.status(401).send({ error: 'Please sign in' });
    return;
  }
  if (req.user.role !== 'admin') {
    reply.status(403).send({ error: 'Only administrators can do this' });
  }
}

export function idParam(req: FastifyRequest): number {
  const id = Number((req.params as { id?: string }).id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid id');
  return id;
}
