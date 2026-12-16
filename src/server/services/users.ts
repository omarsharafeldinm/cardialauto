import type { DB } from '../db/database.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/crypto.js';
import type { User, UserRole } from '../../shared/types.js';
import { cleanScreens } from '../../shared/screens.js';

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  role: UserRole;
  active: number;
  screens: string | null;
  created_at: string;
  last_login_at: string | null;
}

const SESSION_DAYS = 14;

function screensJson(v: unknown): string | null {
  const s = cleanScreens(v);
  return s === null ? null : JSON.stringify(s);
}

function toUser(r: UserRow): User {
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    active: !!r.active,
    screens: r.screens ? cleanScreens(JSON.parse(r.screens)) : null,
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at,
  };
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function validateCredentials(username: string, password: string | undefined) {
  if (!/^[a-zA-Z0-9._@-]{3,40}$/.test(username)) {
    throw new HttpError(400, 'Username must be 3-40 characters: letters, digits, dot, dash, underscore or @');
  }
  if (password !== undefined && password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
}

/**
 * Users & sessions. There is no public sign-up: the very first account is created through the
 * one-time setup screen and is always an admin; after that only admins can create users.
 */
export class UserService {
  constructor(private db: DB) {}

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) c FROM users').get() as { c: number }).c;
  }

  needsSetup(): boolean {
    return this.count() === 0;
  }

  setupFirstAdmin(input: { username: string; password: string; displayName?: string }): User {
    return this.db.transaction(() => {
      if (!this.needsSetup()) throw new HttpError(403, 'Setup has already been completed');
      return this.create({ ...input, role: 'admin' });
    })();
  }

  list(): User[] {
    return (this.db.prepare('SELECT * FROM users ORDER BY id').all() as UserRow[]).map(toUser);
  }

  get(id: number): User | null {
    const r = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return r ? toUser(r) : null;
  }

  create(input: { username: string; password: string; displayName?: string; role?: UserRole; screens?: string[] | null }): User {
    const username = input.username.trim().toLowerCase();
    validateCredentials(username, input.password);
    if (this.db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      throw new HttpError(409, 'This username already exists');
    }
    const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
    const info = this.db
      .prepare('INSERT INTO users (username, display_name, password_hash, role, screens) VALUES (?, ?, ?, ?, ?)')
      .run(username, input.displayName?.trim() || username, hashPassword(input.password), role, screensJson(input.screens));
    return this.get(Number(info.lastInsertRowid))!;
  }

  update(id: number, patch: { displayName?: string; role?: UserRole; active?: boolean; password?: string; screens?: string[] | null }, actorId: number): User {
    const user = this.get(id);
    if (!user) throw new HttpError(404, 'User not found');
    if (id === actorId && (patch.role === 'user' || patch.active === false)) {
      throw new HttpError(400, 'You cannot demote or deactivate your own account');
    }
    if ((patch.role === 'user' || patch.active === false) && user.role === 'admin' && this.activeAdminCount() <= 1) {
      throw new HttpError(400, 'At least one active admin is required');
    }
    if (patch.password !== undefined) validateCredentials(user.username, patch.password);
    this.db.transaction(() => {
      if (patch.displayName !== undefined) this.db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(patch.displayName.trim(), id);
      if (patch.screens !== undefined) this.db.prepare('UPDATE users SET screens = ? WHERE id = ?').run(screensJson(patch.screens), id);
      if (patch.role) this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(patch.role === 'admin' ? 'admin' : 'user', id);
      if (patch.active !== undefined) {
        this.db.prepare('UPDATE users SET active = ? WHERE id = ?').run(patch.active ? 1 : 0, id);
        if (!patch.active) this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
      if (patch.password) {
        this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(patch.password), id);
        if (id !== actorId) this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
    })();
    return this.get(id)!;
  }

  remove(id: number, actorId: number): void {
    const user = this.get(id);
    if (!user) throw new HttpError(404, 'User not found');
    if (id === actorId) throw new HttpError(400, 'You cannot delete your own account');
    if (user.role === 'admin' && this.activeAdminCount() <= 1) throw new HttpError(400, 'At least one active admin is required');
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  changeOwnPassword(id: number, current: string, next: string): void {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!row || !verifyPassword(current, row.password_hash)) throw new HttpError(400, 'Current password is incorrect');
    validateCredentials(row.username, next);
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), id);
  }

  private activeAdminCount(): number {
    return (this.db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1").get() as { c: number }).c;
  }

  /** Returns a session token on success. */
  login(username: string, password: string): { token: string; user: User } {
    const row = this.db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim().toLowerCase()) as UserRow | undefined;
    // Always run a hash comparison so response time doesn't reveal whether the user exists.
    const ok = verifyPassword(password, row?.password_hash ?? hashPassword('timing-equaliser'));
    if (!row || !ok) throw new HttpError(401, 'Invalid username or password');
    if (!row.active) throw new HttpError(403, 'This account is disabled');
    const token = randomToken();
    const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), row.id, expires);
    this.db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(row.id);
    return { token, user: toUser(row) };
  }

  userForToken(token: string | undefined): User | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1',
      )
      .get(sha256(token), new Date().toISOString()) as UserRow | undefined;
    return row ? toUser(row) : null;
  }

  logout(token: string | undefined): void {
    if (token) this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  pruneSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  }
}
