import React, { createContext, useContext, useMemo, useCallback } from 'react';
import type { Lang } from '../types/gtd';
import en from '../locales/en.json';
import it from '../locales/it.json';
import es from '../locales/es.json';
import pt from '../locales/pt.json';

type Dict = Record<string, unknown>;

const DICTS: Record<Lang, Dict> = { EN: en, IT: it, ES: es, PT: pt };

function lookup(dict: Dict, path: string): string | undefined {
  const parts = path.split('.');
  let cur: unknown = dict;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Dict)) {
      cur = (cur as Dict)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === 'string' ? cur : undefined;
}

function interpolate(str: string, vars?: Record<string, string | number>): string {
  if (!vars) return str;
  return str.replace(/\{\{(\w+)\}\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`,
  );
}

export function translateForLang(
  targetLang: Lang,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const value = lookup(DICTS[targetLang], key) ?? lookup(DICTS.EN, key) ?? key;
  return interpolate(value, vars);
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{
  lang: Lang;
  setLang: (lang: Lang) => void;
  children: React.ReactNode;
}> = ({ lang, setLang, children }) => {
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translateForLang(lang, key, vars),
    [lang],
  );

  const ctx = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={ctx}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
