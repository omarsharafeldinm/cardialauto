import type { Branch } from '../../shared/types.js';
import { normalizeCode } from '../lib/util.js';

/**
 * OTO's order history carries no pickup-location code, but its descriptions name the branch:
 *   "Order Assigned to Hamra Mall 232 / C by OTO Order Automation"
 *   "Order Reassigned to HO-Riyadh-C-3 by …"
 *   "Order Not Available in Al Diyafa Mall 127 / W by 3838"
 * These names are exactly OTO's pickup-location names, so they can be mapped back to codes.
 */
export interface ParsedHistoryLocation {
  kind: 'assigned' | 'notAvailable';
  name: string;
}

const ASSIGN_RE = /Order\s+(?:Re)?assigned\s+to\s+(.+?)\s+by\s/i;
const NOT_AVAILABLE_RE = /Order\s+Not\s+Available\s+in\s+(.+?)\s+by\s/i;

export function parseHistoryDescription(description: string | undefined): ParsedHistoryLocation | null {
  const d = ` ${String(description ?? '').replace(/\s+/g, ' ').trim()} `;
  let m = NOT_AVAILABLE_RE.exec(d);
  if (m) return { kind: 'notAvailable', name: m[1].trim() };
  m = ASSIGN_RE.exec(d);
  if (m && !/^warehouse$/i.test(m[1].trim())) return { kind: 'assigned', name: m[1].trim() };
  return null;
}

const clean = (s: string) =>
  s
    .replace(/[​-‏ٌ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export class LocationResolver {
  private byName = new Map<string, string>();

  constructor(branches: Pick<Branch, 'code' | 'name' | 'nameEn' | 'otoName'>[]) {
    for (const b of branches) {
      for (const n of [b.otoName, b.nameEn, b.name]) {
        if (n && !this.byName.has(clean(n))) this.byName.set(clean(n), b.code);
      }
    }
  }

  /** Map an OTO location name to a branch code. Unknown places return a stable "name:" key. */
  resolve(name: string): string {
    const key = clean(name);
    const known = this.byName.get(key);
    if (known) return known;
    // "Hamra Mall 232 / C" → 232
    const m = /(\d+)\s*\/\s*[a-z]$/i.exec(name.trim()) ?? /-(\d+)$/.exec(name.trim());
    if (m) return normalizeCode(m[1]);
    if (/^\d+$/.test(name.trim())) return name.trim();
    return `name:${key}`;
  }
}
