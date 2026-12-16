import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { idParam, requireAdmin, requireUser, SESSION_COOKIE, type Services } from '../app.js';
import { HttpError } from '../services/users.js';
import type { UserRole } from '../../shared/types.js';

const attempts = new Map<string, { count: number; until: number }>();

function rateLimit(ip: string): void {
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.until > now && a.count >= 8) throw new HttpError(429, 'Too many sign-in attempts. Try again in a minute.');
  if (!a || a.until <= now) attempts.set(ip, { count: 1, until: now + 60_000 });
  else a.count++;
}

function setSession(req: FastifyRequest, reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: 14 * 86400,
  });
}

export async function authRoutes(api: FastifyInstance, { ctx }: Services) {
  /** Public: tells the UI whether to show the one-time admin setup screen or the sign-in page. */
  api.get('/auth/status', async (req) => ({
    needsSetup: ctx.users.needsSetup(),
    user: req.user,
    appName: ctx.settings.get('general.appName'),
    defaultLanguage: ctx.settings.get('general.defaultLanguage'),
  }));

  /** One-time first-admin creation. Disabled forever once any user exists. */
  api.post('/auth/setup', async (req, reply) => {
    rateLimit(req.ip);
    const b = (req.body ?? {}) as { username?: string; password?: string; displayName?: string };
    const user = ctx.users.setupFirstAdmin({ username: String(b.username ?? ''), password: String(b.password ?? ''), displayName: b.displayName });
    const { token } = ctx.users.login(user.username, String(b.password));
    setSession(req, reply, token);
    ctx.activity.success('auth', `Administrator account "${user.username}" created during setup`);
    return { user };
  });

  api.post('/auth/login', async (req, reply) => {
    rateLimit(req.ip);
    const b = (req.body ?? {}) as { username?: string; password?: string };
    const { token, user } = ctx.users.login(String(b.username ?? ''), String(b.password ?? ''));
    attempts.delete(req.ip);
    setSession(req, reply, token);
    ctx.activity.info('auth', `${user.username} signed in`);
    return { user };
  });

  api.post('/auth/logout', async (req, reply) => {
    ctx.users.logout(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  api.get('/auth/me', { preHandler: requireUser }, async (req) => ({ user: req.user }));

  api.post('/auth/password', { preHandler: requireUser }, async (req) => {
    const b = (req.body ?? {}) as { currentPassword?: string; newPassword?: string };
    ctx.users.changeOwnPassword(req.user!.id, String(b.currentPassword ?? ''), String(b.newPassword ?? ''));
    ctx.activity.info('auth', `${req.user!.username} changed their password`);
    return { ok: true };
  });

  /* ---------- user management: admins only (there is no public sign-up) ---------- */
  api.get('/users', { preHandler: requireAdmin }, async () => ctx.users.list());

  api.post('/users', { preHandler: requireAdmin }, async (req) => {
    const b = (req.body ?? {}) as { username?: string; password?: string; displayName?: string; role?: UserRole; screens?: string[] | null };
    const user = ctx.users.create({ username: String(b.username ?? ''), password: String(b.password ?? ''), displayName: b.displayName, role: b.role, screens: b.screens });
    ctx.activity.info('users', `${req.user!.username} created user "${user.username}" (${user.role})`);
    return user;
  });

  api.patch('/users/:id', { preHandler: requireAdmin }, async (req) => {
    const b = (req.body ?? {}) as { displayName?: string; role?: UserRole; active?: boolean; password?: string; screens?: string[] | null };
    const user = ctx.users.update(idParam(req), b, req.user!.id);
    ctx.activity.info('users', `${req.user!.username} updated user "${user.username}"`);
    return user;
  });

  api.delete('/users/:id', { preHandler: requireAdmin }, async (req) => {
    const id = idParam(req);
    const name = ctx.users.get(id)?.username;
    ctx.users.remove(id, req.user!.id);
    ctx.activity.warn('users', `${req.user!.username} deleted user "${name}"`);
    return { ok: true };
  });
}
