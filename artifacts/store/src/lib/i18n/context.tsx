import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { TranslationKey } from "./messages";
import azStorefront from "./messages/az/storefront";

type Dict = Record<string, unknown>;

interface I18nContextValue {
  locale: string;
  t: (key: TranslationKey) => string;
  ready: boolean;
}

function makeT(dict: Dict): (key: TranslationKey) => string {
  return function t(key: TranslationKey): string {
    const parts = key.split(".");
    let cur: unknown = dict;
    for (const p of parts) {
      cur = (cur as Dict | undefined)?.[p];
      if (cur === undefined) return key;
    }
    return typeof cur === "string" ? cur : key;
  };
}

const loadedStorefront: Record<string, Dict> = { az: azStorefront };
const loadedAdmin: Record<string, Dict> = {};

/** Test-only hook (used by `src/lib/i18n/test-setup.ts`) so Vitest renders all locales/admin synchronously. */
export function registerSyncDictionaries(all: Record<string, Dict & { Admin?: Dict }>) {
  for (const [loc, full] of Object.entries(all)) {
    loadedStorefront[loc] = full;
    if (full.Admin) loadedAdmin[loc] = full.Admin;
  }
}

const storefrontLoaders: Record<string, () => Promise<{ default: Dict }>> = {
  ru: () => import("./messages/ru/storefront"),
  en: () => import("./messages/en/storefront"),
};

const adminLoaders: Record<string, () => Promise<{ default: Dict }>> = {
  az: () => import("./messages/az/admin"),
  ru: () => import("./messages/ru/admin"),
  en: () => import("./messages/en/admin"),
};

const I18nContext = createContext<I18nContextValue>({
  locale: "az",
  t: makeT(azStorefront),
  ready: true,
});

export function I18nProvider({
  locale,
  includeAdmin = false,
  children,
}: {
  locale: string;
  includeAdmin?: boolean;
  children: ReactNode;
}) {
  const normalized = locale === "ru" || locale === "en" ? locale : "az";
  const loadKey = `${normalized}:${includeAdmin ? 1 : 0}`;
  const [, setVersion] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof document !== "undefined" && locale) {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    const tasks: Array<Promise<unknown>> = [];

    if (!loadedStorefront[normalized] && storefrontLoaders[normalized]) {
      tasks.push(
        storefrontLoaders[normalized]().then((m) => {
          loadedStorefront[normalized] = m.default;
        }),
      );
    }
    if (includeAdmin && !loadedAdmin[normalized] && adminLoaders[normalized]) {
      tasks.push(
        adminLoaders[normalized]().then((m) => {
          loadedAdmin[normalized] = m.default;
        }),
      );
    }

    if (tasks.length > 0) {
      setFailedKey((cur) => (cur === loadKey ? null : cur));
      Promise.all(tasks)
        .then(() => {
          if (!cancelled) {
            setFailedKey(null);
            setVersion((v) => v + 1);
          }
        })
        .catch((err: unknown) => {
          void import("@/lib/sentry").then((m) => m.tryHandleChunkError(err)).catch(() => undefined);
          if (!cancelled) setFailedKey(loadKey);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [normalized, includeAdmin, loadKey]);

  const dict = useMemo(() => {
    const base = loadedStorefront[normalized] ?? azStorefront;
    const admin = loadedAdmin[normalized];
    if (!includeAdmin && !admin) return base;
    return admin ? { ...base, Admin: admin } : base;
  }, [normalized, includeAdmin, loadedStorefront[normalized], loadedAdmin[normalized]]);

  const dictLoaded = Boolean(loadedStorefront[normalized]) && (!includeAdmin || Boolean(loadedAdmin[normalized]));
  const ready = dictLoaded || failedKey === loadKey;
  const value = useMemo(() => ({ locale, t: makeT(dict), ready }), [locale, dict, ready]);

  return (
    <I18nContext.Provider value={value}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
