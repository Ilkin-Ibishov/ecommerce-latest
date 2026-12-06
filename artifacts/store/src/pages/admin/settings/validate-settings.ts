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
}

export function validateSettings(
  settings: SiteSettings,
  colorHexes?: Partial<Record<keyof ColorPalette, string>>,
  options?: ValidateSettingsOptions,
): ValidationErrors {
  const errors: ValidationErrors = {};

  // ─── Color palette validation (6-digit hex required for every key) ───────
  if (colorHexes) {
    for (const [key, hex] of Object.entries(colorHexes)) {
      if (typeof hex !== "string" || !HEX6_REGEX.test(hex)) {
        errors[`colors.${key}`] = "Enter a valid 6-digit hex color";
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
          : `Text and background contrast must be at least ${MIN_CONTRAST_SAVE}:1 (currently ${ratio.toFixed(2)}:1)`;
      }
    }
  }

  // ─── Store Name validation (max length) ─────────────────────────────────
  const storeName = settings.store_name ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = storeName[locale] ?? "";
    if (val.length > FIELD_LIMITS.storeNameMax) {
      errors[`store_name_${locale}`] = `Store name (${locale.toUpperCase()}) must be ${FIELD_LIMITS.storeNameMax} characters or less`;
    }
  }

  // ─── Contact validation ─────────────────────────────────────────────────
  const contact = settings.contact ?? { phone: "", email: "", address: "", social_links: {} };

  // Phone: digits, + and spaces (spaces stripped for validation)
  const normalizedPhone = (contact.phone ?? "").replace(/\s+/g, "");
  if (normalizedPhone && !PHONE_REGEX.test(normalizedPhone)) {
    errors.phone = "Phone must contain only digits and +";
  }
  if (normalizedPhone && normalizedPhone.length > FIELD_LIMITS.phoneMax) {
    errors.phone = `Phone must be ${FIELD_LIMITS.phoneMax} characters or less`;
  }

  // Email: standard format
  if (contact.email && !EMAIL_REGEX.test(contact.email)) {
    errors.email = "Please enter a valid email address";
  }
  if (contact.email && contact.email.length > FIELD_LIMITS.emailMax) {
    errors.email = `Email must be ${FIELD_LIMITS.emailMax} characters or less`;
  }

  // Address: max length
  if (contact.address && contact.address.length > FIELD_LIMITS.addressMax) {
    errors.address = `Address must be ${FIELD_LIMITS.addressMax} characters or less`;
  }

  // Social links: must start with https:// if not empty
  const socialLinks = contact.social_links ?? {};
  for (const platform of ["instagram", "facebook", "telegram"] as const) {
    const url = socialLinks[platform] ?? "";
    if (url && !url.startsWith("https://")) {
      errors[`social_${platform}`] = `${platform.charAt(0).toUpperCase() + platform.slice(1)} URL must start with https://`;
    }
    if (url.length > FIELD_LIMITS.socialLinkMax) {
      errors[`social_${platform}`] = `${platform.charAt(0).toUpperCase() + platform.slice(1)} URL must be ${FIELD_LIMITS.socialLinkMax} characters or less`;
    }
  }

  // ─── Working Hours validation (max length) ──────────────────────────────
  const workingHours = settings.working_hours ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = workingHours[locale] ?? "";
    if (val.length > FIELD_LIMITS.workingHoursMax) {
      errors[`working_hours_${locale}`] = `Working hours (${locale.toUpperCase()}) must be ${FIELD_LIMITS.workingHoursMax} characters or less`;
    }
  }

  // ─── Footer Text validation (max length) ────────────────────────────────
  const footerText = settings.footer_text ?? {};
  for (const locale of ["az", "ru", "en"] as const) {
    const val = footerText[locale] ?? "";
    if (val.length > FIELD_LIMITS.footerTextMax) {
      errors[`footer_text_${locale}`] = `Footer text (${locale.toUpperCase()}) must be ${FIELD_LIMITS.footerTextMax} characters or less`;
    }
  }

  // ─── Delivery settings validation ───────────────────────────────────────
  const fee = settings.delivery_fee_azn;
  if (fee !== null && fee !== undefined) {
    if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || !/^\d+(\.\d{1,2})?$/.test(String(fee))) {
      errors.delivery_fee_azn = "Delivery fee must be 0 or greater with at most 2 decimals";
    }
  }

  const threshold = settings.free_delivery_threshold_azn;
  if (threshold !== null && threshold !== undefined) {
    if (typeof threshold !== "number" || !Number.isFinite(threshold) || threshold <= 0 || !/^\d+(\.\d{1,2})?$/.test(String(threshold))) {
      errors.free_delivery_threshold_azn = "Free delivery threshold must be greater than 0 with at most 2 decimals";
    }
  }

  return errors;
}

/**
 * Maps a validation error key to the settings tab that renders that field.
 */
export function getTabForErrorField(field: string): SettingsTab {
  if (field === "colors" || field.startsWith("colors.")) return "branding";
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
