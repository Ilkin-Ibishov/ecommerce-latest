import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { readCachedSettings } from "@/lib/settings/context";
import { pickStoreName } from "@/lib/settings/use-store-name";
import { D_INK, D_SURFACE, isValidHsl, pickAccentText, pickOnColors } from "@/lib/settings/theme-engine";

type Brand = { name: Record<string, string> | string | null | undefined; logoUrl: string | null; primary: string | null };

function readBrand(source: unknown): Partial<Brand> {
  if (!source || typeof source !== "object") return {};
  const s = source as { store_name?: Brand["name"]; logo_url?: unknown; colors?: { primary?: unknown } };
  const primary = s.colors && typeof s.colors.primary === "string" ? s.colors.primary : null;
  return {
    ...(s.store_name ? { name: s.store_name } : {}),
    ...(typeof s.logo_url === "string" || s.logo_url === null ? { logoUrl: s.logo_url as string | null } : {}),
    ...(primary ? { primary } : {}),
  };
}

/**
 * The shop's name, logo and accent colour for the admin shell, from the public site settings
 * (cache first, then one request, like the old store-name hook it replaces). Only the accent
 * is applied to the page (--primary and its readable text colour): the admin keeps its own
 * neutrals and the Inter font, and nothing here needs a signed-in user, so staff get it too.
 */
export function useStoreBrand(locale: string): { storeName: string; logoUrl: string | null } {
  const [brand, setBrand] = useState<Brand>(() => ({ name: undefined, logoUrl: null, primary: null, ...readBrand(readCachedSettings()) }));

  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/site-settings", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => setBrand((current) => ({ ...current, ...readBrand(data) })))
      .catch(() => {
        // keep the cached or fallback brand
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!brand.primary || !isValidHsl(brand.primary)) return;
    const root = document.documentElement;
    root.style.setProperty("--primary", brand.primary);
    root.style.setProperty("--primary-foreground", pickOnColors(brand.primary).fg);
    root.style.setProperty("--primary-text", pickAccentText(brand.primary, D_SURFACE, D_INK));
  }, [brand.primary]);

  return { storeName: pickStoreName(brand.name, locale), logoUrl: brand.logoUrl };
}
