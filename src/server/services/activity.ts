import type { DB } from '../db/database.js';
import type { ActivityEntry } from '../../shared/types.js';

export class ActivityLog {
  constructor(private db: DB) {}

  log(level: ActivityEntry['level'], category: string, message: string, meta?: Record<string, unknown>): void {
    this.db
      .prepare('INSERT INTO activity (level, category, message, meta) VALUES (?, ?, ?, ?)')
      .run(level, category, message, meta ? JSON.stringify(meta) : null);
  }
  info(category: string, message: string, meta?: Record<string, unknown>) {
    this.log('info', category, message, meta);
  }
  success(category: string, message: string, meta?: Record<string, unknown>) {
    this.log('success', category, message, meta);
  }
  warn(category: string, message: string, meta?: Record<string, unknown>) {
    this.log('warn', category, message, meta);
  }
  error(category: string, message: string, meta?: Record<string, unknown>) {
    this.log('error', category, message, meta);
  }

  list(opts: { limit?: number; category?: string; level?: string } = {}): ActivityEntry[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.category) {
      where.push('category = ?');
      params.push(opts.category);
    }
    if (opts.level) {
      where.push('level = ?');
      params.push(opts.level);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM activity ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
      )
      .all(...params, Math.min(opts.limit ?? 100, 1000)) as Array<Omit<ActivityEntry, 'meta'> & { meta: string | null }>;
    return rows.map((r) => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null }));
  }

  prune(days: number): void {
    this.db.prepare(`DELETE FROM activity WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`).run(`-${days} days`);
  }
}
