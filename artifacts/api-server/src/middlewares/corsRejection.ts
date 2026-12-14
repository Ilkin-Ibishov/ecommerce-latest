import type { Request, Response, NextFunction } from "express";

/** Raised by the CORS origin check when an origin is not on the allow list. */
export class CorsOriginError extends Error {
  constructor() {
    super("Not allowed by CORS");
    this.name = "CorsOriginError";
  }
}

/**
 * Answers a refused origin with 403 instead of letting it reach the central
 * error handler, which would log it as a crash and answer 500.
 * Registered right after the cors middleware; every other error passes on.
 */
export function corsRejection(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (!(err instanceof CorsOriginError)) {
    next(err);
    return;
  }
  req.log?.warn({ origin: req.headers.origin }, "origin refused by CORS");
  res.status(403).json({ error: "Origin not allowed" });
}
