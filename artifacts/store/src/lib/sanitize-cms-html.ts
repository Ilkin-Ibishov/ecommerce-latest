import DOMPurify from "dompurify";
import { CMS_ALLOWED_ATTRIBUTES, CMS_ALLOWED_SCHEMES, CMS_ALLOWED_TAGS } from "@workspace/common";

// TR-1 FR-1.3: the API cleans page HTML on save, and the storefront cleans it again before showing it, so a row
// that reached the database another way still cannot run script in a customer's browser. Same allowed list as
// the API (@workspace/common, FR-1.4): tags, attributes per tag, and link schemes.
const ALLOWED_TAGS = [...CMS_ALLOWED_TAGS];
const ATTRS_BY_TAG: Record<string, readonly string[]> = CMS_ALLOWED_ATTRIBUTES;
const ALLOWED_ATTR = [...new Set(Object.values(ATTRS_BY_TAG).flat())];
const SCHEMES: readonly string[] = CMS_ALLOWED_SCHEMES;

/** True for a relative link or one whose scheme is listed, as sanitize-html decides it. */
export function isAllowedCmsUrl(value: string): boolean {
  const compact = value.replace(/[\u0000-\u0020]+/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1];
  return scheme === undefined || SCHEMES.includes(scheme.toLowerCase());
}

// Own instance, so the hook below does not change DOMPurify for anything else on the page.
const purify = typeof window === "undefined" ? null : DOMPurify(window);
purify?.addHook("uponSanitizeAttribute", (node, data) => {
  const allowed = ATTRS_BY_TAG[node.nodeName.toLowerCase()] ?? [];
  if (!allowed.includes(data.attrName)) {
    data.keepAttr = false;
  } else if ((data.attrName === "href" || data.attrName === "src") && !isAllowedCmsUrl(data.attrValue)) {
    // Also stops data: on img, which DOMPurify would otherwise allow.
    data.keepAttr = false;
  }
});

export function sanitizeCmsHtml(html: string): string {
  // Without a DOM (no browser), show nothing rather than unchecked HTML.
  if (!purify?.isSupported) return "";
  return purify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}
