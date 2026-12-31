import type { GiftModule } from "@/lib/checkout-gift";
import { apiFetch } from "@/lib/api-client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { useLocation } from "wouter";
import { isRecord, readStored, removeStored, writeStored } from "@/lib/safe-storage";
import type { StorefrontThemeId } from "./storefront-theme";

// ─── Interfaces ──────────────────────────────────────────────────────────────

export interface ColorPalette {
  primary: string; // HSL: "220 70% 50%"
  secondary: string;
  accent: string;
  background: string;
  text: string;
  muted: string;
}

export interface FontConfig {
  heading: string; // Font family name
  body: string;
}

export interface ContactInfo {
  phone: string;
  email: string;
  address: string;
  social_links: {
    instagram?: string;
    facebook?: string;
    telegram?: string;
  };
}

export interface SiteSettings {
  id: string;
  store_name: Record<string, string>; // { az, ru, en }
  colors: ColorPalette;
  fonts: FontConfig;
  logo_url: string | null;
  favicon_url: string | null;
  contact: ContactInfo;
  working_hours: Record<string, string>;
  footer_text: Record<string, string>;
  delivery_fee_azn: number | null;
  free_delivery_threshold_azn: number | null;
  /** Shop window theme (docs/design-notes/storefront-themes.md); missing on old cached settings. */
  storefront_theme?: StorefrontThemeId;
  /** #287: the gift module switches (GET /site-settings); missing on old cached settings, so off. */
  gift?: GiftModule;
  updated_at: string;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

export const DEFAULT_SETTINGS: SiteSettings = {
  id: "00000000-0000-0000-0000-000000000001",
  store_name: { az: "", ru: "", en: "" },
  colors: {
    primary: "220 70% 50%",
    secondary: "220 20% 20%",
    accent: "45 93% 47%",
    background: "0 0% 100%",
    text: "220 20% 10%",
    muted: "220 10% 60%",
  },
  fonts: { heading: "Geologica", body: "Geologica" },
  logo_url: null,
  favicon_url: null,
  contact: { phone: "", email: "", address: "", social_links: {} },
  working_hours: { az: "", ru: "", en: "" },
  footer_text: { az: "", ru: "", en: "" },
  delivery_fee_azn: null,
  free_delivery_threshold_azn: null,
  storefront_theme: "d",
  updated_at: "",
};

// ─── Context ─────────────────────────────────────────────────────────────────

interface SettingsContextValue {
  settings: SiteSettings;
  getStoreName: (locale: string) => string;
  getWorkingHours: (locale: string) => string;
  getFooterText: (locale: string) => string;
  /** Fetch settings now, bypassing the local cache and its freshness rules. */
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

const STORAGE_KEY = "site_settings";
const CACHE_TIMESTAMP_KEY = "site_settings_cached_at";
const CACHE_BUILD_KEY = "site_settings_build";
/** Set per build by vite.config.ts; a cache written by another build is shown, but read again at once. */
export const SETTINGS_BUILD_ID = (import.meta.env.VITE_BUILD_ID as string | undefined) ?? "dev";
const FETCH_TIMEOUT_MS = 10_000;

/** Cache is considered stale after 5 minutes (300 seconds) */
export const STALE_THRESHOLD_MS = 5 * 60 * 1000;
/**
 * #913: a fresh cache is still checked against the server on a navigation once it is this old, so a change that
 * does not move site_settings.updated_at (the gift switches in store_settings) shows within a minute.
 */
export const RECHECK_THRESHOLD_MS = 60 * 1000;
/** Cache expires completely after 24 hours */
export const EXPIRY_THRESHOLD_MS = 24 * 60 * 60 * 1000;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** The fields read without a fallback of their own. */
const isCachedSettings = (v: unknown): v is SiteSettings =>
  isRecord(v) && typeof v.updated_at === "string" &&
  [v.store_name, v.colors, v.fonts, v.contact, v.working_hours, v.footer_text].every(isRecord);

/** The cached settings, or null. A cache that does not fit is removed with its timestamp, so it is read again now. */
export function readCachedSettings(): SiteSettings | null {
  try {
    if (localStorage.getItem(STORAGE_KEY) === null) return null;
    const cached = readStored(STORAGE_KEY, isCachedSettings);
    if (!cached) removeStored(CACHE_TIMESTAMP_KEY);
    return cached;
  } catch {
    return null;
  }
}

function writeCachedSettings(settings: SiteSettings): void {
  writeStored(STORAGE_KEY, settings);
  try {
    localStorage.setItem(CACHE_BUILD_KEY, SETTINGS_BUILD_ID);
    localStorage.setItem(CACHE_TIMESTAMP_KEY, Date.now().toString());
  } catch {
    // localStorage may be full or unavailable — silently ignore
  }
}

/** The server confirmed the cached settings: the next recheck waits RECHECK_THRESHOLD_MS again. */
function markCacheChecked(): void {
  try {
    localStorage.setItem(CACHE_TIMESTAMP_KEY, Date.now().toString());
  } catch {
    // localStorage may be unavailable — silently ignore
  }
}

/** Clears the settings cache timestamp so the next storefront navigation revalidates immediately. */
export function invalidateSettingsCache(): void {
  try {
    localStorage.removeItem(CACHE_TIMESTAMP_KEY);
  } catch {
    // localStorage may be unavailable — silently ignore
  }
}

/** Returns the time (in ms since epoch) when the cache was last written */
export function getCacheTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(CACHE_TIMESTAMP_KEY);
    if (!raw) return null;
    const ts = parseInt(raw, 10);
    return isNaN(ts) ? null : ts;
  } catch {
    return null;
  }
}

/** Returns the age of the cache in milliseconds, or null if no cache */
export function getCacheAgeMs(): number | null {
  const ts = getCacheTimestamp();
  if (ts === null) return null;
  return Date.now() - ts;
}

function isFromAnotherBuild(): boolean {
  try {
    return localStorage.getItem(CACHE_BUILD_KEY) !== SETTINGS_BUILD_ID;
  } catch {
    return true;
  }
}

/** Returns true if cached settings are older than the stale threshold (5 min) or written by another build */
export function isCacheStale(): boolean {
  if (isFromAnotherBuild()) return true;
  const age = getCacheAgeMs();
  if (age === null) return true; // No cache = treat as stale
  return age > STALE_THRESHOLD_MS;
}

/** Whether a navigation reads the settings again: the cache is stale, or a minute old (RECHECK_THRESHOLD_MS). */
export function shouldRecheckSettings(): boolean {
  if (isCacheStale()) return true;
  const age = getCacheAgeMs();
  return age === null || age > RECHECK_THRESHOLD_MS;
}

/** Returns true if cached settings are older than the expiry threshold (24h) */
export function isCacheExpired(): boolean {
  const age = getCacheAgeMs();
  if (age === null) return true; // No cache = treat as expired
  return age > EXPIRY_THRESHOLD_MS;
}

/**
 * Whether a fresh cache should still take the server's answer: its site_settings row is newer, or (#913) the gift
 * module differs. The gift switches live in store_settings and do not move site_settings.updated_at, so without the
 * second check a shop that turns the module on or off waited up to STALE_THRESHOLD_MS for its storefront to follow.
 */
export function serverSettingsAreNewer(current: SiteSettings, server: SiteSettings): boolean {
  if (!current.updated_at || (server.updated_at && server.updated_at > current.updated_at)) return true;
  return JSON.stringify(current.gift ?? null) !== JSON.stringify(server.gift ?? null);
}

// ─── Provider ────────────────────────────────────────────────────────────────

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [location] = useLocation();

  // Use useState initializer to read from localStorage in the same render frame
  const [settings, setSettings] = useState<SiteSettings>(() => {
    const cached = readCachedSettings();
    return cached ?? DEFAULT_SETTINGS;
  });

  // Track whether a fetch is currently in-flight to avoid duplicate requests
  const fetchInFlightRef = useRef(false);

  const revalidate = useCallback(() => {
    if (fetchInFlightRef.current) return;
    fetchInFlightRef.current = true;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    apiFetch("/site-settings", { signal: controller.signal, cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((serverSettings: SiteSettings) => {
        // Always update if cache is stale (> 5 min) — replace immediately
        const stale = isCacheStale();

        if (stale) {
          // Stale cache: replace with fetch result immediately
          setSettings(serverSettings);
          writeCachedSettings(serverSettings);
        } else {
          // Fresh cache: only update if server is newer (timestamp comparison)
          setSettings((current) => {
            if (serverSettingsAreNewer(current, serverSettings)) {
              writeCachedSettings(serverSettings);
              return serverSettings;
            }
            markCacheChecked();
            return current;
          });
        }
      })
      .catch(() => {
        // On fetch failure:
        // - If cache > 24 hours: fall back to hardcoded defaults
        // - Otherwise: continue using cached settings silently (retry on next navigation)
        if (isCacheExpired()) {
          setSettings(DEFAULT_SETTINGS);
        }
        // If not expired, do nothing — continue with current cached settings
      })
      .finally(() => {
        clearTimeout(timeoutId);
        fetchInFlightRef.current = false;
      });

    // Return cleanup function for abort
    return () => {
      clearTimeout(timeoutId);
      controller.abort();
      fetchInFlightRef.current = false;
    };
  }, []);

  // Trigger revalidation on mount and route navigation when the local cache is stale or a minute old (#913).
  useEffect(() => {
    if (!shouldRecheckSettings()) return;
    const cleanup = revalidate();
    return cleanup;
  }, [location, revalidate]);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await apiFetch("/site-settings", { cache: "no-store" });
      if (!res.ok) return;
      const serverSettings: SiteSettings = await res.json();
      setSettings(serverSettings);
      writeCachedSettings(serverSettings);
    } catch {
      // keep current settings; the next navigation revalidates
    }
  }, []);

  const getStoreName = useCallback(
    (locale: string): string => {
      const name = settings.store_name[locale]?.trim();
      if (name) return name;
      const azName = settings.store_name["az"]?.trim();
      if (azName) return azName;
      return "Store";
    },
    [settings.store_name],
  );

  const getWorkingHours = useCallback(
    (locale: string): string => {
      const value = settings.working_hours[locale]?.trim();
      if (value) return value;
      const azValue = settings.working_hours["az"]?.trim();
      if (azValue) return azValue;
      return "";
    },
    [settings.working_hours],
  );

  const getFooterText = useCallback(
    (locale: string): string => {
      const value = settings.footer_text[locale]?.trim();
      if (value) return value;
      const azValue = settings.footer_text["az"]?.trim();
      if (azValue) return azValue;
      return "";
    },
    [settings.footer_text],
  );

  return (
    <SettingsContext.Provider value={{ settings, getStoreName, getWorkingHours, getFooterText, refreshSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}

export function useOptionalSettings(): SiteSettings | null {
  return useContext(SettingsContext)?.settings ?? null;
}
