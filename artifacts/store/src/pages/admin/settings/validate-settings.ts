import type { ColorPalette, SiteSettings } from "@/lib/settings/context";
import { hslContrastRatio, MIN_CONTRAST_SAVE } from "@workspace/color-contrast";

/**
 * Validation rules for the admin settings form.
 * Returns a Record<string, string> mapping field names to error messages.
 * An empty record means the form is valid.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+]*$/;
const HEX6_REGEX = /^[0-9a-fA-F]{6}$/;

export type SettingsTab = "branding" | "identity" | "typography" | "delivery";

export interface SettingsFieldLimits {
  storeNameMax: number;
  phoneMax: number;
  emailMax: number;
  addressMax: number;
  socialLinkMax: number;
  workingHoursMax: number;
  footerTextMax: number;
}

export const FIELD_LIMITS: SettingsFieldLimits = {
  storeNameMax: 100,
  phoneMax: 20,
  emailMax: 254,
  addressMax: 200,
  socialLinkMax: 255,
  workingHoursMax: 200,
  footerTextMax: 500,
};

export type ValidationErrors = Record<string, string>;

export interface ValidateSettingsOptions {
  formatLowContrast?: (ratio: number) => string;
  /** Translates a message key. Without it the error values are the keys themselves. */
  t?: (key: string) => string;
}

export function validateSettings(
  settings: SiteSettings,
  colorHexes?: Partial<Record<keyof ColorPalette, string>>,
  options?: ValidateSettingsOptions,
): ValidationErrors {
  const errors: ValidationErrors = {};
  // Messages are locale keys ("Admin.Settings.v_*"); {name} placeholders are filled from params.
  const msg = (key: string, params: Record<string, string | number> = {}): string =>
    Object.entries(params).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      options?.t ? options.t(key) : key,
    );

  // ─── Color palette validation (6-digit hex required for every key) ───────
  if (colorHexes) {
    for (const [key, hex] of Object.entries(colorHexes)) {
      if (typeof hex !== "string" || !HEX6_REGEX.test(hex)) {
        errors[`colors.${key}`] = msg("Admin.Settings.invalidHexColor");
      }
    }
  }

  // ─── Text vs background contrast (>= 4.5:1) ───────────────────────────────
  if (!errors["colors.text"] && !errors["colors.background"]) {
    const textHsl = settings.colors?.text;
    const bgHsl = settings.colors?.background;
    if (textHsl && bgHsl) {
      const ratio = hslContrastRatio(textHsl, bgHsl);
      if (ratio !== null && ratio < MIN_CONTRAST_SAVE) {
        errors["colors.text"] = options?.formatLowContrast
          ? options.formatLowContrast(ratio)
          : msg("Admin.Settings.lowTextContrast", { ratio: ratio.toFixed(2) });
      }
    }
  }

  // ─── Store Name validation (max length) ─────────────────────────────────
  const storeName = settings.store_name ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = storeName[locale] ?? "";
    if (val.length > FIELD_LIMITS.storeNameMax) {
      errors[`store_name_${locale}`] = msg("Admin.Settings.v_storeName", { lang: locale.toUpperCase(), max: FIELD_LIMITS.storeNameMax });
    }
  }

  // ─── Contact validation ─────────────────────────────────────────────────
  const contact = settings.contact ?? { phone: "", email: "", address: "", social_links: {} };

  // Phone: digits, + and spaces (spaces stripped for validation)
  const normalizedPhone = (contact.phone ?? "").replace(/\s+/g, "");
  if (normalizedPhone && !PHONE_REGEX.test(normalizedPhone)) {
    errors.phone = msg("Admin.Settings.v_phoneChars");
  }
  if (normalizedPhone && normalizedPhone.length > FIELD_LIMITS.phoneMax) {
    errors.phone = msg("Admin.Settings.v_phoneMax", { max: FIELD_LIMITS.phoneMax });
  }

  // Email: standard format
  if (contact.email && !EMAIL_REGEX.test(contact.email)) {
    errors.email = msg("Admin.Settings.v_emailInvalid");
  }
  if (contact.email && contact.email.length > FIELD_LIMITS.emailMax) {
    errors.email = msg("Admin.Settings.v_emailMax", { max: FIELD_LIMITS.emailMax });
  }

  // Address: max length
  if (contact.address && contact.address.length > FIELD_LIMITS.addressMax) {
    errors.address = msg("Admin.Settings.v_addressMax", { max: FIELD_LIMITS.addressMax });
  }

  // Social links: must start with https:// if not empty
  const socialLinks = contact.social_links ?? {};
  for (const platform of ["instagram", "facebook", "telegram"] as const) {
    const url = socialLinks[platform] ?? "";
    if (url && !url.startsWith("https://")) {
      errors[`social_${platform}`] = msg("Admin.Settings.v_socialHttps", { platform: platform.charAt(0).toUpperCase() + platform.slice(1) });
    }
    if (url.length > FIELD_LIMITS.socialLinkMax) {
      errors[`social_${platform}`] = msg("Admin.Settings.v_socialMax", { platform: platform.charAt(0).toUpperCase() + platform.slice(1), max: FIELD_LIMITS.socialLinkMax });
    }
  }

  // ─── Working Hours validation (max length) ──────────────────────────────
  const workingHours = settings.working_hours ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = workingHours[locale] ?? "";
    if (val.length > FIELD_LIMITS.workingHoursMax) {
      errors[`working_hours_${locale}`] = msg("Admin.Settings.v_hoursMax", { lang: locale.toUpperCase(), max: FIELD_LIMITS.workingHoursMax });
    }
  }

  // ─── Footer Text validation (max length) ────────────────────────────────
  const footerText = settings.footer_text ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = footerText[locale] ?? "";
    if (val.length > FIELD_LIMITS.footerTextMax) {
      errors[`footer_text_${locale}`] = msg("Admin.Settings.v_footerMax", { lang: locale.toUpperCase(), max: FIELD_LIMITS.footerTextMax });
    }
  }

  // ─── Delivery settings validation ───────────────────────────────────────
  const fee = settings.delivery_fee_azn;
  if (fee !== null && fee !== undefined) {
    if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || !/^\d+(\.\d{1,2})?$/.test(String(fee))) {
      errors.delivery_fee_azn = msg("Admin.Settings.v_feeInvalid");
    }
  }

  const threshold = settings.free_delivery_threshold_azn;
  if (threshold !== null && threshold !== undefined) {
    if (typeof threshold !== "number" || !Number.isFinite(threshold) || threshold <= 0 || !/^\d+(\.\d{1,2})?$/.test(String(threshold))) {
      errors.free_delivery_threshold_azn = msg("Admin.Settings.v_thresholdInvalid");
    }
  }

  return errors;
}

/**
 * Maps a validation error key to the settings tab that renders that field.
 */
export function getTabForErrorField(field: string): SettingsTab {
  if (field === "colors" || field.startsWith("colors.") || field === "storefront_theme") return "branding";
  if (field === "fonts" || field.startsWith("fonts.")) return "typography";
  if (field === "delivery_fee_azn" || field === "free_delivery_threshold_azn") return "delivery";
  return "identity";
}

/**
 * Returns the data-field attribute value for the first error field,
 * which can be used to scroll to the element.
 */
export function getFirstErrorField(errors: ValidationErrors): string | null {
  const keys = Object.keys(errors);
  return keys.length > 0 ? keys[0] : null;
}
