import DOMPurify from "dompurify";
import { CMS_ALLOWED_ATTRIBUTES, CMS_ALLOWED_SCHEMES, CMS_ALLOWED_TAGS } from "@workspace/common";

// TR-1 FR-1.3: the API cleans page HTML on save, and the storefront cleans it again before showing it, so a row
// that reached the database another way still cannot run script in a customer's browser. Same allowed list as
// the API (@workspace/common).
const ALLOWED_TAGS = [...CMS_ALLOWED_TAGS];
const ALLOWED_ATTR = [...new Set(Object.values(CMS_ALLOWED_ATTRIBUTES).flat())];
// DOMPurify's own URI pattern with the scheme list swapped for ours: a listed scheme, or a relative link.
const ALLOWED_URI_REGEXP = new RegExp(`^(?:(?:${CMS_ALLOWED_SCHEMES.join("|")}):|[^a-z]|[a-z+.\\-]+(?:[^a-z+.\\-:]|$))`, "i");

export function sanitizeCmsHtml(html: string): string {
  // Without a DOM (no browser), show nothing rather than unchecked HTML.
  if (!DOMPurify.isSupported) return "";
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}
