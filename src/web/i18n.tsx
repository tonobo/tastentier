// React side of the i18n core (src/shared/i18n/core.ts).
//
// The language comes from the learner's settings (`settings.language`). Before login and before the settings are
// loaded it comes from localStorage (last used language) or the browser. AppProvider calls `setLang` once the
// settings are known; the Settings page offers the selector.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Bundle, type Lang, type Messages, type Translate } from '../shared/i18n/core';

const STORAGE_KEY = 'tastentier.lang';

export function initialLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch {
    /* storage blocked */
  }
  return pickLang(typeof navigator !== 'undefined' ? navigator.languages : null);
}

let current: Lang | null = null;

/** The language in use, for code outside React (API client, error texts). Follows LangProvider. */
export function currentLang(): Lang {
  return (current ??= initialLang());
}

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const LangContext = createContext<LangContextValue>({ lang: 'de', setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang);
  const setLang = useCallback((l: Lang) => {
    current = l;
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* storage blocked */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): Lang {
  return useContext(LangContext).lang;
}

export function useSetLang(): (lang: Lang) => void {
  return useContext(LangContext).setLang;
}

/** Translator for one message bundle in the current language. */
export function useT<D extends Messages>(bundle: Bundle<D>): Translate<D> {
  const lang = useLang();
  return useMemo(() => translator(bundle, lang), [bundle, lang]);
}
