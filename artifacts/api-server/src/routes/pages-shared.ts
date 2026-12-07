import { Router, type IRouter } from "express";
import sanitizeHtml from "sanitize-html";

/**
 * sanitize-html configuration for sanitizing page content HTML.
 * Only allows safe elements and attributes as per Requirements 7.3.
 */
export const SANITIZE_CONFIG: sanitizeHtml.IOptions = {
  allowedTags: ["p", "h2", "h3", "h4", "strong", "em", "ul", "ol", "li", "a", "img", "br", "blockquote"],
  allowedAttributes: {
    a: ["href"],
    img: ["src", "alt"],
  },
  disallowedTagsMode: "discard",
};

export const router: IRouter = Router();

export const SUPPORTED_LOCALES = ["az", "ru", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Valid slug pattern: lowercase alphanumeric segments separated by hyphens */
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
