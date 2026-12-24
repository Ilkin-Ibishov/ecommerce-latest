/**
 * Shop window themes (docs/design-notes/storefront-themes.md). A theme changes the look of the shop window only:
 * its tokens live in index.css under `body.theme-<id>`, on top of design D. The shop admin and the platform pages
 * always stay design D. The ids match the `site_settings.storefront_theme` check and the OpenAPI enum.
 */
export const STOREFRONT_THEMES = ["d", "bayram"] as const;

export type StorefrontThemeId = (typeof STOREFRONT_THEMES)[number];

export const DEFAULT_STOREFRONT_THEME: StorefrontThemeId = "d";

/** An unknown or missing id falls back to the default, so a shop window never shows a broken look. */
export function resolveStorefrontTheme(value: unknown): StorefrontThemeId {
  return (STOREFRONT_THEMES as readonly unknown[]).includes(value) ? (value as StorefrontThemeId) : DEFAULT_STOREFRONT_THEME;
}

/** The body class a theme adds beside `theme-d`; the default theme adds none. */
export function storefrontThemeClass(theme: StorefrontThemeId): string | null {
  return theme === DEFAULT_STOREFRONT_THEME ? null : `theme-${theme}`;
}

/** Extra fonts a theme needs, loaded only while that theme is on (CSP allows fonts.googleapis.com). */
export const STOREFRONT_THEME_FONTS: Partial<Record<StorefrontThemeId, string>> = {
  bayram: "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&display=swap",
};
