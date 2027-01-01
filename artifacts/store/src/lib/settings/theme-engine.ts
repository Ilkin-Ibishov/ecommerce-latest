/**
 * ThemeEngine — Pure module (no React) that applies color palette and font
 * selections as CSS custom properties on :root at runtime.
 *
 * Requirements: 3.1, 3.3, 3.6
 */

import type { ColorPalette, FontConfig } from "./context";
import {
  DEFAULT_TEXT_COLOR,
  hslContrastRatio,
  MIN_CONTRAST_RENDER,
  parseHsl,
} from "@workspace/color-contrast";

// ─── HSL Validation ──────────────────────────────────────────────────────────

/**
 * Parses an HSL string in the format "H S% L%" and validates ranges.
 * Returns true if the HSL value is valid:
 *   - Hue: 0–360
 *   - Saturation: 0–100 (%)
 *   - Lightness: 0–100 (%)
 */
export function isValidHsl(value: string): boolean {
  return parseHsl(value) !== null;
}

// ─── CSS Custom Property Mapping ─────────────────────────────────────────────

/**
 * Maps ColorPalette keys to CSS custom property names.
 * Note: the settings key "text" maps to CSS var "--foreground".
 */
const COLOR_TO_CSS_VAR: Record<keyof ColorPalette, string> = {
  primary: "--primary",
  secondary: "--secondary",
  accent: "--accent",
  background: "--background",
  text: "--foreground",
  muted: "--muted",
};

// ─── Apply Theme Colors ──────────────────────────────────────────────────────

/**
 * Validates and applies color palette values as CSS custom properties on :root.
 * If validation fails for a specific color, that CSS property retains its
 * previous value (is not updated).
 */
export function applyColors(colors: ColorPalette): void {
  const root = document.documentElement;
  const hasValidBackground = isValidHsl(colors.background);

  for (const [key, cssVar] of Object.entries(COLOR_TO_CSS_VAR)) {
    const hslValue = colors[key as keyof ColorPalette];
    if (!isValidHsl(hslValue)) {
      // If invalid, retain previous value — do nothing
      continue;
    }
    if (key === "text" && hasValidBackground) {
      const ratio = hslContrastRatio(hslValue, colors.background);
      if (ratio !== null && ratio < MIN_CONTRAST_RENDER) {
        root.style.setProperty(cssVar, DEFAULT_TEXT_COLOR);
        continue;
      }
    }
    root.style.setProperty(cssVar, hslValue);
  }
}

// ─── Text-safe accent ───────────────────────────────────────────────────────

/** Minimum contrast for body-size text (WCAG AA). */
export const MIN_CONTRAST_TEXT = 4.5;

/** Design D surface and ink tokens (white surface, ink #111318). */
export const D_SURFACE = "0 0% 100%";
export const D_INK = "223 17% 8%";

/**
 * Picks the colour to use when the accent has to be text: the accent itself if it is
 * readable on the background, otherwise the ink. The accent fills; it must never be the
 * only thing carrying a price or a link.
 */
export function pickAccentText(primary: string, background: string, ink: string): string {
  if (!isValidHsl(primary) || !isValidHsl(background)) return ink;
  const ratio = hslContrastRatio(primary, background);
  return ratio !== null && ratio >= MIN_CONTRAST_TEXT ? primary : ink;
}

export function applyAccentText(colors: ColorPalette): void {
  const isD = typeof document !== "undefined" && document.body?.classList.contains("theme-d");
  const bg = isD ? D_SURFACE : colors.background;
  const ink = isD ? D_INK : (isValidHsl(colors.text) ? colors.text : DEFAULT_TEXT_COLOR);
  document.documentElement.style.setProperty(
    "--primary-text",
    pickAccentText(colors.primary, bg, ink),
  );
}

// ─── Derived "on-surface" tokens ─────────────────────────────────────────────

const LIGHT_ON = { fg: "0 0% 100%", muted: "215 20% 75%", border: "217 20% 30%", chip: "217 20% 24%" };
const DARK_ON = { fg: DEFAULT_TEXT_COLOR, muted: "215 16% 38%", border: "214 32% 82%", chip: "214 32% 90%" };

/** Picks light or dark content for a surface: white when it passes AA (4.5:1), else whichever contrasts more. */
export function pickOnColors(surface: string): typeof LIGHT_ON {
  const light = hslContrastRatio(LIGHT_ON.fg, surface) ?? 0;
  const dark = hslContrastRatio(DARK_ON.fg, surface) ?? 0;
  if (light >= MIN_CONTRAST_TEXT) return LIGHT_ON;
  return dark >= light ? DARK_ON : LIGHT_ON;
}

/**
 * Derives readable foreground tokens for the store's secondary and primary
 * surfaces, so any palette a seller picks stays legible (header, footer, buttons).
 */
export function applyOnSurfaceColors(colors: ColorPalette): void {
  const root = document.documentElement;
  if (isValidHsl(colors.secondary)) {
    const on = pickOnColors(colors.secondary);
    root.style.setProperty("--secondary-foreground", on.fg);
    root.style.setProperty("--on-secondary-muted", on.muted);
    root.style.setProperty("--on-secondary-border", on.border);
    root.style.setProperty("--on-secondary-chip", on.chip);
  }
  if (isValidHsl(colors.primary)) {
    root.style.setProperty("--primary-foreground", pickOnColors(colors.primary).fg);
  }
}

// ─── Apply Theme Fonts ───────────────────────────────────────────────────────

const LEGACY_DEFAULT_FONT = "Inter";
const DESIGN_D_FONT = "Geologica";

function resolveFontFamily(font: unknown, isDesignD: boolean): string {
  if (typeof font !== "string") return "";
  const trimmed = font.trim();
  if (!trimmed) return "";
  if (isDesignD && trimmed === LEGACY_DEFAULT_FONT) return DESIGN_D_FONT;
  return trimmed;
}

/**
 * Applies font family selections as CSS custom properties on :root.
 * Sets --app-font-sans (body font) and --app-font-serif (heading font).
 * On Design D surfaces (`body.theme-d`), legacy "Inter" defaults resolve to "Geologica" (§9).
 */
export function applyFonts(fonts: FontConfig): void {
  const root = document.documentElement;
  const isD = typeof document !== "undefined" && Boolean(document.body?.classList.contains("theme-d"));

  const body = resolveFontFamily(fonts.body, isD);
  if (body) {
    root.style.setProperty("--app-font-sans", `"${body}", sans-serif`);
  }

  const heading = resolveFontFamily(fonts.heading, isD);
  if (heading) {
    root.style.setProperty("--app-font-serif", `"${heading}", serif`);
  }
}

// ─── Main Entry Point ────────────────────────────────────────────────────────

/**
 * Applies the full theme (colors + fonts) without triggering a full page reload.
 * Validates HSL ranges before applying — invalid colors are skipped.
 * Designed to complete within 100ms of receiving data.
 *
 * @param colors - The color palette from site settings
 * @param fonts - The font configuration from site settings
 */
export function applyTheme(colors: ColorPalette, fonts: FontConfig): void {
  applyColors(colors);
  applyOnSurfaceColors(colors);
  applyAccentText(colors);
  applyFonts(fonts);
}
