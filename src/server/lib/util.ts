export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export function fillTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Normalise a phone number or JID into a WhatsApp JID. */
export function toJid(input: string): string {
  const v = input.trim();
  if (v.includes('@')) return v;
  const digits = v.replace(/[^\d]/g, '');
  return `${digits}@s.whatsapp.net`;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Branch codes are compared without leading zeros: OTO "4" and report "04" are the same branch. */
export function normalizeCode(code: string): string {
  const c = String(code ?? '').trim();
  return /^\d+$/.test(c) ? String(Number(c)) : c.toLowerCase();
}
