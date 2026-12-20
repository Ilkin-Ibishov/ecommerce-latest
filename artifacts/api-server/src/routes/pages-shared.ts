import { Router, type IRouter } from "express";
import sanitizeHtml from "sanitize-html";
import { CMS_ALLOWED_ATTRIBUTES, CMS_ALLOWED_SCHEMES, CMS_ALLOWED_TAGS } from "@workspace/common";

/**
 * sanitize-html configuration for sanitizing page content HTML (Requirements 7.3). The allowed list lives in
 * @workspace/common, which the storefront's DOMPurify pass uses too (TR-1 FR-1.4).
 */
export const SANITIZE_CONFIG: sanitizeHtml.IOptions = {
  allowedTags: [...CMS_ALLOWED_TAGS],
  allowedAttributes: {
    a: [...CMS_ALLOWED_ATTRIBUTES.a],
    img: [...CMS_ALLOWED_ATTRIBUTES.img],
  },
  allowedSchemes: [...CMS_ALLOWED_SCHEMES],
  disallowedTagsMode: "discard",
};

export const router: IRouter = Router();

export const SUPPORTED_LOCALES = ["az", "ru", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Valid slug pattern: lowercase alphanumeric segments separated by hyphens */
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
