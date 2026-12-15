import type { DB } from '../db/database.js';
import type { Branch, Recipient, Region, Supervisor } from '../../shared/types.js';
import { HttpError } from './users.js';
import { SEED_REGIONS } from '../db/seedData.js';
import { normalizeCode, toJid } from '../lib/util.js';
export { normalizeCode };

interface RegionRow { id: number; name: string; name_en: string; sort_order: number; color: string }
interface SupervisorRow { id: number; name: string; phone: string; region_id: number | null; active: number; notes: string }
interface BranchRow {
  code: string; name: string; name_en: string; region_id: number | null; supervisor_id: number | null; sort_order: number;
  active: number; city: string; oto_name: string; in_oto: number; updated_at: string;
}
interface RecipientRow { id: number; name: string; jid: string; kind: string; images: string; active: number; send_caption: number }

const mapRegion = (r: RegionRow): Region => ({ id: r.id, name: r.name, nameEn: r.name_en, sortOrder: r.sort_order, color: r.color });
const mapSupervisor = (r: SupervisorRow): Supervisor => ({
  id: r.id, name: r.name, phone: r.phone, regionId: r.region_id, active: !!r.active, notes: r.notes,
});
const mapBranch = (r: BranchRow): Branch => ({
  code: r.code, name: r.name, nameEn: r.name_en, regionId: r.region_id, supervisorId: r.supervisor_id, sortOrder: r.sort_order,
  active: !!r.active, city: r.city, otoName: r.oto_name, inOto: !!r.in_oto, updatedAt: r.updated_at,
});
const mapRecipient = (r: RecipientRow): Recipient => ({
  id: r.id, name: r.name, jid: r.jid, kind: r.kind === 'group' ? 'group' : 'person',
  images: JSON.parse(r.images), active: !!r.active, sendCaption: !!r.send_caption,
});

function req(value: unknown, field: string): string {
  const v = String(value ?? '').trim();
  if (!v) throw new HttpError(400, `${field} is required`);
  return v;
}

export class MasterData {
  constructor(private db: DB) {}

  /* ---------------- Regions ---------------- */
  regions(): Region[] {
    return (this.db.prepare('SELECT * FROM regions ORDER BY sort_order, id').all() as RegionRow[]).map(mapRegion);
  }
  createRegion(input: Partial<Region>): Region {
    const max = (this.db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM regions').get() as { m: number }).m;
    const info = this.db
      .prepare('INSERT INTO regions (name, name_en, sort_order, color) VALUES (?, ?, ?, ?)')
      .run(req(input.name, 'Name'), input.nameEn?.trim() ?? '', input.sortOrder ?? max + 1, input.color || '#2E5E4E');
    return this.regions().find((r) => r.id === Number(info.lastInsertRowid))!;
  }
  updateRegion(id: number, input: Partial<Region>): Region {
    const cur = this.regions().find((r) => r.id === id);
    if (!cur) throw new HttpError(404, 'Region not found');
    this.db
      .prepare('UPDATE regions SET name = ?, name_en = ?, sort_order = ?, color = ? WHERE id = ?')
      .run(
        input.name !== undefined ? req(input.name, 'Name') : cur.name,
        input.nameEn ?? cur.nameEn,
        input.sortOrder ?? cur.sortOrder,
        input.color ?? cur.color,
        id,
      );
    return this.regions().find((r) => r.id === id)!;
  }
  deleteRegion(id: number): void {
    if (!this.db.prepare('DELETE FROM regions WHERE id = ?').run(id).changes) throw new HttpError(404, 'Region not found');
  }
  reorderRegions(ids: number[]): Region[] {
    const stmt = this.db.prepare('UPDATE regions SET sort_order = ? WHERE id = ?');
    this.db.transaction(() => ids.forEach((id, i) => stmt.run(i + 1, id)))();
    return this.regions();
  }

  /* ---------------- Supervisors ---------------- */
  supervisors(): Supervisor[] {
    return (this.db.prepare('SELECT * FROM supervisors ORDER BY name').all() as SupervisorRow[]).map(mapSupervisor);
  }
  createSupervisor(input: Partial<Supervisor>): Supervisor {
    const info = this.db
      .prepare('INSERT INTO supervisors (name, phone, region_id, active, notes) VALUES (?, ?, ?, ?, ?)')
      .run(req(input.name, 'Name'), input.phone?.trim() ?? '', input.regionId ?? null, input.active === false ? 0 : 1, input.notes ?? '');
    return this.supervisors().find((s) => s.id === Number(info.lastInsertRowid))!;
  }
  updateSupervisor(id: number, input: Partial<Supervisor>): Supervisor {
    const cur = this.supervisors().find((s) => s.id === id);
    if (!cur) throw new HttpError(404, 'Supervisor not found');
    this.db
      .prepare('UPDATE supervisors SET name = ?, phone = ?, region_id = ?, active = ?, notes = ? WHERE id = ?')
      .run(
        input.name !== undefined ? req(input.name, 'Name') : cur.name,
        input.phone ?? cur.phone,
        input.regionId !== undefined ? input.regionId : cur.regionId,
        (input.active ?? cur.active) ? 1 : 0,
        input.notes ?? cur.notes,
        id,
      );
    return this.supervisors().find((s) => s.id === id)!;
  }
  deleteSupervisor(id: number): void {
    if (!this.db.prepare('DELETE FROM supervisors WHERE id = ?').run(id).changes) throw new HttpError(404, 'Supervisor not found');
  }

  /* ---------------- Branches ---------------- */
  branches(): Branch[] {
    return (this.db.prepare('SELECT * FROM branches ORDER BY sort_order, code').all() as BranchRow[]).map(mapBranch);
  }
  branch(code: string): Branch | null {
    const r = this.db.prepare('SELECT * FROM branches WHERE code = ?').get(code) as BranchRow | undefined;
    return r ? mapBranch(r) : null;
  }
  /** Find a branch by code, ignoring leading zeros ("4" matches "04"). */
  findBranch(code: string): Branch | null {
    const exact = this.branch(code);
    if (exact) return exact;
    const n = normalizeCode(code);
    return this.branches().find((b) => normalizeCode(b.code) === n) ?? null;
  }
  createBranch(input: Partial<Branch>): Branch {
    const code = req(input.code, 'Branch code');
    if (this.branch(code)) throw new HttpError(409, `Branch ${code} already exists`);
    const max = (this.db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM branches').get() as { m: number }).m;
    this.db
      .prepare(
        'INSERT INTO branches (code, name, name_en, region_id, supervisor_id, sort_order, active, city) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(code, req(input.name, 'Branch name'), input.nameEn?.trim() ?? '', input.regionId ?? null, input.supervisorId ?? null, input.sortOrder ?? max + 1, input.active === false ? 0 : 1, input.city ?? '');
    return this.branch(code)!;
  }
  updateBranch(code: string, input: Partial<Branch>): Branch {
    const cur = this.branch(code);
    if (!cur) throw new HttpError(404, 'Branch not found');
    const newCode = input.code !== undefined ? req(input.code, 'Branch code') : code;
    if (newCode !== code && this.branch(newCode)) throw new HttpError(409, `Branch ${newCode} already exists`);
    this.db
      .prepare(
        "UPDATE branches SET code = ?, name = ?, name_en = ?, region_id = ?, supervisor_id = ?, sort_order = ?, active = ?, city = ?, updated_at = datetime('now') WHERE code = ?",
      )
      .run(
        newCode,
        input.name !== undefined ? req(input.name, 'Branch name') : cur.name,
        input.nameEn !== undefined ? input.nameEn.trim() : cur.nameEn,
        input.regionId !== undefined ? input.regionId : cur.regionId,
        input.supervisorId !== undefined ? input.supervisorId : cur.supervisorId,
        input.sortOrder ?? cur.sortOrder,
        (input.active ?? cur.active) ? 1 : 0,
        input.city ?? cur.city,
        code,
      );
    return this.branch(newCode)!;
  }
  deleteBranch(code: string): void {
    if (!this.db.prepare('DELETE FROM branches WHERE code = ?').run(code).changes) throw new HttpError(404, 'Branch not found');
  }
  bulkUpdateBranches(codes: string[], patch: { regionId?: number | null; supervisorId?: number | null; active?: boolean }): number {
    let n = 0;
    this.db.transaction(() => {
      for (const code of codes) {
        if (!this.branch(code)) continue;
        this.updateBranch(code, patch);
        n++;
      }
    })();
    return n;
  }

  /** Upsert branches from OTO's getPickupLocationList (branches[]). New ones arrive unassigned. */
  syncOtoBranches(list: { code: string; name: string; city?: string }[]): { added: number; updated: number } {
    let added = 0;
    let updated = 0;
    this.db.transaction(() => {
      this.db.prepare('UPDATE branches SET in_oto = 0').run();
      for (const b of list) {
        let code = String(b.code).trim();
        if (!code) continue;
        code = this.findBranch(code)?.code ?? code;
        if (this.branch(code)) {
          this.db
            .prepare("UPDATE branches SET oto_name = ?, city = CASE WHEN city = '' THEN ? ELSE city END, in_oto = 1, updated_at = datetime('now') WHERE code = ?")
            .run(b.name ?? '', b.city ?? '', code);
          updated++;
        } else {
          const max = (this.db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM branches').get() as { m: number }).m;
          this.db
            .prepare('INSERT INTO branches (code, name, sort_order, city, oto_name, in_oto) VALUES (?, ?, ?, ?, ?, 1)')
            .run(code, b.name || code, max + 1, b.city ?? '', b.name ?? '');
          added++;
        }
      }
    })();
    return { added, updated };
  }

  exportBranchesCsv(): string {
    const regions = new Map(this.regions().map((r) => [r.id, r.name]));
    const sups = new Map(this.supervisors().map((s) => [s.id, s.name]));
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = ['code,name,name_en,region,supervisor,city,active,sort_order'];
    for (const b of this.branches()) {
      lines.push(
        [b.code, b.name, b.nameEn, regions.get(b.regionId ?? -1) ?? '', sups.get(b.supervisorId ?? -1) ?? '', b.city, b.active ? 1 : 0, b.sortOrder]
          .map(esc)
          .join(','),
      );
    }
    return lines.join('\n') + '\n';
  }

  /**
   * Import branches from CSV (code,name,region,supervisor[,city,active,sort_order]).
   * Regions and supervisors are matched by name and created when missing.
   */
  importBranchesCsv(csv: string): { created: number; updated: number; errors: string[] } {
    const rows = parseCsv(csv);
    if (!rows.length) throw new HttpError(400, 'CSV is empty');
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (n: string) => header.indexOf(n);
    if (idx('code') < 0 || (idx('name') < 0 && idx('name_en') < 0)) throw new HttpError(400, 'CSV must have "code" and "name" columns');
    let created = 0;
    let updated = 0;
    const errors: string[] = [];
    this.db.transaction(() => {
      rows.slice(1).forEach((cols, i) => {
        const get = (n: string) => (idx(n) >= 0 ? (cols[idx(n)] ?? '').trim() : '');
        const code = get('code');
        if (!code) return;
        try {
          const regionName = get('region');
          const supName = get('supervisor');
          let regionId: number | null = null;
          if (regionName) {
            regionId = this.regions().find((r) => r.name === regionName || r.nameEn === regionName)?.id ?? this.createRegion({ name: regionName }).id;
          }
          let supervisorId: number | null = null;
          if (supName) {
            supervisorId = this.supervisors().find((s) => s.name === supName)?.id ?? this.createSupervisor({ name: supName, regionId }).id;
          }
          const activeRaw = get('active');
          const patch: Partial<Branch> = {
            code,
            name: get('name') || get('name_en') || code,
            ...(idx('name_en') >= 0 ? { nameEn: get('name_en') } : {}),
            regionId,
            supervisorId,
            city: get('city'),
            active: activeRaw === '' ? true : !['0', 'false', 'no'].includes(activeRaw.toLowerCase()),
            ...(get('sort_order') ? { sortOrder: Number(get('sort_order')) } : {}),
          };
          if (this.branch(code)) {
            this.updateBranch(code, patch);
            updated++;
          } else {
            this.createBranch(patch);
            created++;
          }
        } catch (e) {
          errors.push(`Row ${i + 2}: ${(e as Error).message}`);
        }
      });
    })();
    return { created, updated, errors };
  }

  /* ---------------- Recipients ---------------- */
  recipients(): Recipient[] {
    return (this.db.prepare('SELECT * FROM recipients ORDER BY id').all() as RecipientRow[]).map(mapRecipient);
  }
  recipient(id: number): Recipient | null {
    return this.recipients().find((r) => r.id === id) ?? null;
  }
  private normaliseRecipient(input: Partial<Recipient>, cur?: Recipient) {
    const jidRaw = input.jid !== undefined ? req(input.jid, 'WhatsApp number or group ID') : cur!.jid;
    const jid = toJid(jidRaw);
    if (!/^[\d-]+@(s\.whatsapp\.net|g\.us)$/.test(jid)) throw new HttpError(400, 'Enter a phone number with country code (e.g. 9665…) or a group ID ending in @g.us');
    const images = input.images ?? cur?.images ?? ['summary'];
    if (!Array.isArray(images) || !images.length) throw new HttpError(400, 'Choose at least one report image');
    return {
      name: input.name !== undefined ? req(input.name, 'Name') : cur!.name,
      jid,
      kind: jid.endsWith('@g.us') ? 'group' : 'person',
      images: JSON.stringify(images),
      active: (input.active ?? cur?.active ?? true) ? 1 : 0,
      send_caption: (input.sendCaption ?? cur?.sendCaption ?? true) ? 1 : 0,
    };
  }
  createRecipient(input: Partial<Recipient>): Recipient {
    const r = this.normaliseRecipient(input);
    const info = this.db
      .prepare('INSERT INTO recipients (name, jid, kind, images, active, send_caption) VALUES (?, ?, ?, ?, ?, ?)')
      .run(r.name, r.jid, r.kind, r.images, r.active, r.send_caption);
    return this.recipient(Number(info.lastInsertRowid))!;
  }
  updateRecipient(id: number, input: Partial<Recipient>): Recipient {
    const cur = this.recipient(id);
    if (!cur) throw new HttpError(404, 'Recipient not found');
    const r = this.normaliseRecipient(input, cur);
    this.db
      .prepare('UPDATE recipients SET name = ?, jid = ?, kind = ?, images = ?, active = ?, send_caption = ? WHERE id = ?')
      .run(r.name, r.jid, r.kind, r.images, r.active, r.send_caption, id);
    return this.recipient(id)!;
  }
  deleteRecipient(id: number): void {
    if (!this.db.prepare('DELETE FROM recipients WHERE id = ?').run(id).changes) throw new HttpError(404, 'Recipient not found');
  }

  /* ---------------- Seed ---------------- */
  isEmpty(): boolean {
    return (this.db.prepare('SELECT COUNT(*) c FROM regions').get() as { c: number }).c === 0;
  }

  seedDefaults(): void {
    let sort = 0;
    this.db.transaction(() => {
      SEED_REGIONS.forEach((region, ri) => {
        const regionId = this.createRegion({ name: region.name, nameEn: region.nameEn, color: region.color, sortOrder: ri + 1 }).id;
        for (const sup of region.supervisors) {
          const supervisorId = this.createSupervisor({ name: sup.name, regionId }).id;
          for (const [name, nameEn, code] of sup.branches) {
            this.createBranch({ code, name, nameEn, regionId, supervisorId, sortOrder: ++sort });
          }
        }
      });
    })();
  }
}


/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}
