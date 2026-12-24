/** Shop window themes (docs/design-notes/storefront-themes.md): ids, fallback and the body class. */
import { describe, it, expect } from "vitest";
import { STOREFRONT_THEMES, resolveStorefrontTheme, storefrontThemeClass, STOREFRONT_THEME_FONTS } from "./storefront-theme";

describe("storefront themes", () => {
  it("knows the default and the bayram theme", () => {
    expect(STOREFRONT_THEMES).toEqual(["d", "bayram"]);
  });

  it("falls back to the default for a missing or unknown id", () => {
    expect(resolveStorefrontTheme(undefined)).toBe("d");
    expect(resolveStorefrontTheme(null)).toBe("d");
    expect(resolveStorefrontTheme("neon")).toBe("d");
    expect(resolveStorefrontTheme(1)).toBe("d");
    expect(resolveStorefrontTheme("bayram")).toBe("bayram");
  });

  it("adds a body class only for a theme other than the default", () => {
    expect(storefrontThemeClass("d")).toBeNull();
    expect(storefrontThemeClass("bayram")).toBe("theme-bayram");
  });

  it("loads extra fonts only from Google Fonts, which the CSP allows", () => {
    for (const href of Object.values(STOREFRONT_THEME_FONTS)) {
      expect(href.startsWith("https://fonts.googleapis.com/")).toBe(true);
    }
    expect(STOREFRONT_THEME_FONTS.d).toBeUndefined();
  });
});
