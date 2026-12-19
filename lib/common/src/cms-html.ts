/**
 * The one list of HTML that info pages (CMS) may contain (TR-1 FR-1.4). The API cleans page content with it on
 * save (sanitize-html) and the storefront cleans it again before showing it (DOMPurify), so both keep the same
 * tags, attributes and link schemes.
 */
export const CMS_ALLOWED_TAGS = [
  "p", "h2", "h3", "h4", "strong", "em", "ul", "ol", "li", "a", "img", "br", "blockquote",
] as const;

export const CMS_ALLOWED_ATTRIBUTES = {
  a: ["href"],
  img: ["src", "alt"],
} as const;

/** Link and image schemes allowed in href/src. Relative links are allowed as well. sanitize-html's defaults. */
export const CMS_ALLOWED_SCHEMES = ["http", "https", "ftp", "mailto", "tel"] as const;
