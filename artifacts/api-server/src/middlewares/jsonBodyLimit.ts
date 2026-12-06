import express, { type RequestHandler } from "express";

export const PAGE_TRANSLATION_PUT_RE = /^\/api\/admin\/pages\/[^/]+\/translations\/[^/]+\/?$/;

const pageTranslationJsonLimit = express.json({ limit: "600kb" });
const defaultJsonLimit = express.json({ limit: "100kb" });

/** Route-aware JSON parser keeping the 100 KB limit globally while allowing up to 500 KB HTML translations on page saves. */
export const jsonBodyLimit: RequestHandler = (req, res, next) => {
  if (req.method === "PUT" && PAGE_TRANSLATION_PUT_RE.test(req.path)) {
    pageTranslationJsonLimit(req, res, next);
    return;
  }
  defaultJsonLimit(req, res, next);
};
