import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { readCachedSettings } from "./context";

type NameMap = Record<string, string> | string | null | undefined;

/** Picks the display name for a locale, then the Azerbaijani name, then the fallback. */
export function pickStoreName(storeName: NameMap, locale: string, fallback = "Store"): string {
  if (typeof storeName === "string") return storeName.trim() || fallback;
  const value = storeName?.[locale]?.trim() || storeName?.az?.trim();
  return value || fallback;
}

/**
 * Store name for screens rendered outside SettingsProvider (the admin shell).
 * Reads the settings cache first, then the API, so the name follows the host's store
 * and needs no build-time VITE_STORE_NAME.
 */
export function useStoreName(locale: string): string {
  const [name, setName] = useState<NameMap>(() => readCachedSettings()?.store_name);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/site-settings", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((s) => {
        if (s?.store_name) setName(s.store_name);
      })
      .catch(() => {
        // keep the cached or fallback name
      });
    return () => controller.abort();
  }, []);

  return pickStoreName(name, locale);
}
