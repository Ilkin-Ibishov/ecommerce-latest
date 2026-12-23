import { useLayoutEffect } from "react";
import { useSettings } from "@/lib/settings/context";
import { resolveStorefrontTheme, storefrontThemeClass, STOREFRONT_THEME_FONTS } from "@/lib/settings/storefront-theme";

const FONT_LINK_ID = "storefront-theme-font";

/**
 * Puts the store's shop window theme class on <body> beside `theme-d` (see DesignScope) while the shop window is
 * mounted, and loads the theme's own font. Mounted only in the storefront layout, so the shop admin keeps design D.
 */
export function StorefrontThemeScope() {
  const { settings } = useSettings();
  const theme = resolveStorefrontTheme(settings.storefront_theme);

  useLayoutEffect(() => {
    const cls = storefrontThemeClass(theme);
    if (cls) document.body.classList.add(cls);
    const href = STOREFRONT_THEME_FONTS[theme];
    if (href && !document.getElementById(FONT_LINK_ID)) {
      const link = document.createElement("link");
      link.id = FONT_LINK_ID;
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
    }
    return () => {
      if (cls) document.body.classList.remove(cls);
    };
  }, [theme]);

  return null;
}
