import fs from 'node:fs';
import path from 'node:path';
import { BRAND_DIR, ROOT_DIR } from '../lib/paths.js';
import type { FontInfo } from '../../shared/types.js';

export const FONTS: (FontInfo & { family: string; pkg: string })[] = [
  { id: 'ibm-plex-sans-arabic', name: 'IBM Plex Sans Arabic', family: 'IBM Plex Sans Arabic', pkg: 'ibm-plex-sans-arabic' },
  { id: 'cairo', name: 'Cairo', family: 'Cairo', pkg: 'cairo' },
  { id: 'tajawal', name: 'Tajawal', family: 'Tajawal', pkg: 'tajawal' },
  { id: 'noto-sans-arabic', name: 'Noto Sans Arabic', family: 'Noto Sans Arabic', pkg: 'noto-sans-arabic' },
];

const cache = new Map<string, string>();

function fontFile(pkg: string, subset: string, weight: number): string | null {
  const file = path.join(ROOT_DIR, 'node_modules', '@fontsource', pkg, 'files', `${pkg}-${subset}-${weight}-normal.woff2`);
  return fs.existsSync(file) ? file : null;
}

/** @font-face rules with the font embedded as base64, so rendering never needs the network. */
export function fontFaceCss(fontId: string): { css: string; family: string } {
  const font = FONTS.find((f) => f.id === fontId) ?? FONTS[0];
  const key = `font:${font.id}`;
  if (!cache.has(key)) {
    const rules: string[] = [];
    for (const weight of [400, 500, 700]) {
      for (const subset of ['arabic', 'latin']) {
        const file = fontFile(font.pkg, subset, weight);
        if (!file) continue;
        const b64 = fs.readFileSync(file).toString('base64');
        const range =
          subset === 'arabic'
            ? 'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0898-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC'
            : 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
        rules.push(
          `@font-face{font-family:'${font.family}';font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range};}`,
        );
      }
    }
    cache.set(key, rules.join('\n'));
  }
  return { css: cache.get(key)!, family: font.family };
}

export type LogoVariant = 'logo-navy' | 'logo-white' | 'logo-gold' | 'wordmark-navy' | 'wordmark-white' | 'wordmark-gold' | 'mark-gold' | 'mark-navy' | 'mark-white';

export function logoDataUri(variant: LogoVariant): string {
  const key = `logo:${variant}`;
  if (!cache.has(key)) {
    const file = path.join(BRAND_DIR, `${variant}.png`);
    cache.set(key, fs.existsSync(file) ? `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` : '');
  }
  return cache.get(key)!;
}
