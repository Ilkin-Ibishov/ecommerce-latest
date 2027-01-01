import { hslContrastRatio, MIN_CONTRAST_SAVE, parseHsl } from "@workspace/color-contrast";

/** Valid keys for the colors JSONB field */
const COLOR_KEYS = ["primary", "secondary", "accent", "background", "text", "muted"] as const;

/** Valid keys for the fonts JSONB field */
const FONT_KEYS = ["heading", "body"] as const;

/**
 * Validate an HSL color string in format "H S% L%"
 * H must be 0-360, S must be 0-100, L must be 0-100
 */
export function isValidHsl(value: unknown): boolean {
  return parseHsl(value) !== null;
}

/**
 * Validate the colors JSONB object.
 * Must contain exactly the keys: primary, secondary, accent, background, text, muted.
 * Each value must be a valid HSL string, and text/background must meet WCAG AA contrast.
 */
export function validateColors(colors: unknown): Record<string, string> | null {
  if (typeof colors !== "object" || colors === null || Array.isArray(colors)) {
    return { colors: "Must be an object with keys: primary, secondary, accent, background, text, muted" };
  }

  const obj = colors as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const requiredKeys = new Set<string>(COLOR_KEYS);
  const providedKeys = new Set(Object.keys(obj));

  for (const key of requiredKeys) {
    if (!providedKeys.has(key)) errors[`colors.${key}`] = "Missing required color key";
  }
  for (const key of providedKeys) {
    if (!requiredKeys.has(key)) errors[`colors.${key}`] = "Unrecognized color key";
  }
  if (Object.keys(errors).length > 0) return errors;

  for (const key of COLOR_KEYS) {
    if (!isValidHsl(obj[key])) {
      errors[`colors.${key}`] = `Invalid HSL format. Expected "H S% L%" (e.g., "220 70% 50%")`;
    }
  }
  if (Object.keys(errors).length > 0) return errors;

  // Require >= 4.5:1 WCAG AA contrast between text and background
  const contrast = hslContrastRatio(obj.text, obj.background);
  if (contrast === null || contrast < MIN_CONTRAST_SAVE) {
    errors["colors.text"] = `Text and background contrast must be at least ${MIN_CONTRAST_SAVE}:1 (currently ${contrast !== null ? contrast.toFixed(2) : "0.00"}:1)`;
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Validate the fonts JSONB object.
 * Must contain exactly the keys: heading, body.
 * Each value must be a non-empty string of at most 100 characters.
 */
export function validateFonts(fonts: unknown): Record<string, string> | null {
  if (typeof fonts !== "object" || fonts === null || Array.isArray(fonts)) {
    return { fonts: "Must be an object with keys: heading, body" };
  }

  const obj = fonts as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const requiredKeys = new Set<string>(FONT_KEYS);
  const providedKeys = new Set(Object.keys(obj));

  for (const key of requiredKeys) {
    if (!providedKeys.has(key)) errors[`fonts.${key}`] = "Missing required font key";
  }
  for (const key of providedKeys) {
    if (!requiredKeys.has(key)) errors[`fonts.${key}`] = "Unrecognized font key";
  }
  if (Object.keys(errors).length > 0) return errors;

  for (const key of FONT_KEYS) {
    const val = obj[key];
    if (typeof val !== "string" || val.length === 0) {
      errors[`fonts.${key}`] = "Must be a non-empty string";
    } else if (val.length > 100) {
      errors[`fonts.${key}`] = "Must be at most 100 characters";
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/** Default settings returned when no row exists in site_settings */
export const DEFAULT_SITE_SETTINGS = {
  id: "00000000-0000-0000-0000-000000000001",
  store_name: { az: "", ru: "", en: "" },
  colors: {
    primary: "",
    secondary: "",
    accent: "",
    background: "",
    text: "",
    muted: "",
  },
  fonts: { heading: "", body: "" },
  logo_url: null,
  favicon_url: null,
  contact: { phone: "", email: "", address: "", social_links: {} },
  working_hours: { az: "", ru: "", en: "" },
  footer_text: { az: "", ru: "", en: "" },
  allow_negative_stock: false,
  delivery_fee_azn: null,
  free_delivery_threshold_azn: null,
  storefront_theme: "d",
  created_at: null,
  updated_at: null,
};
