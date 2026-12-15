import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'ar' | 'en';

interface I18n {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  setLang: (l: Lang) => void;
  /** Inline bilingual strings keep each label next to its translation. */
  t: (en: string, ar: string) => string;
  fmtDateTime: (iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions) => string;
  fmtNumber: (n: number) => string;
}

const Ctx = createContext<I18n | null>(null);
const KEY = 'cardial.lang';

export function I18nProvider({ children, fallback = 'ar' }: { children: ReactNode; fallback?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(KEY) as Lang) || fallback);
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(KEY, l);
    setLangState(l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const value = useMemo<I18n>(() => {
    const locale = lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB';
    return {
      lang,
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      setLang,
      t: (en, ar) => (lang === 'ar' ? ar : en),
      fmtDateTime: (iso, opts) => {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return iso;
        return d.toLocaleString(locale, opts ?? { dateStyle: 'medium', timeStyle: 'short' });
      },
      fmtNumber: (n) => n.toLocaleString(locale),
    };
  }, [lang, setLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}

export const DAYS: [string, string][] = [
  ['Sun', 'الأحد'],
  ['Mon', 'الاثنين'],
  ['Tue', 'الثلاثاء'],
  ['Wed', 'الأربعاء'],
  ['Thu', 'الخميس'],
  ['Fri', 'الجمعة'],
  ['Sat', 'السبت'],
];
