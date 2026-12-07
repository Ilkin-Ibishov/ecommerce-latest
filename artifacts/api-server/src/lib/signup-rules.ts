/** Pure rules for platform sign-up. Reserved slugs mirror artifacts/store/landing/platform-config.json. */
export const RESERVED_SLUGS: readonly string[] = [
  "www", "app", "api", "admin", "platform", "mail", "status", "landing", "az", "ru", "en",
  "shop", "store", "support", "help", "blog", "static", "cdn", "dev", "test", "staging",
];

/**
 * Version of the platform Terms and Privacy Policy shown at sign-up, stored with the owner's consent.
 * Bump it when artifacts/store/src/lib/landing/legal-copy.ts changes in substance. "-draft" until a lawyer approves.
 */
export const TERMS_VERSION = "2026-12-draft-1";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export function normalizeSlug(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

/** Returns an error code, or null when the slug is acceptable. */
export function slugProblem(slug: string): "invalid" | "reserved" | null {
  if (!SLUG.test(slug) || slug.includes("--")) return "invalid";
  if (RESERVED_SLUGS.includes(slug)) return "reserved";
  return null;
}

export function cleanOwnerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= 80 ? name : null;
}
