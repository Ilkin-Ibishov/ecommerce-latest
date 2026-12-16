import * as Sentry from "@sentry/node";
import type { Request, Response, NextFunction } from "express";

export interface ErrorContext {
  requestId?: string;
  storeId?: string;
  userId?: string;
  route?: string;
}

/** Reports an error to Sentry with correlation tags. A no-op while Sentry is not initialised (no SENTRY_DSN). */
export function reportError(err: unknown, ctx: ErrorContext = {}): void {
  Sentry.withScope((scope) => {
    if (ctx.requestId) scope.setTag("request_id", ctx.requestId);
    if (ctx.storeId) scope.setTag("store_id", ctx.storeId);
    if (ctx.route) scope.setTag("route", ctx.route);
    if (ctx.userId) scope.setUser({ id: ctx.userId });
    Sentry.captureException(err);
  });
}

/** Reports an Express request error to Sentry with request_id, store_id, user_id and route tags. */
export function reportRequestError(req: Request, err: unknown, fallbackMessage = "Internal server error"): void {
  const normalized =
    err instanceof Error
      ? err
      : new Error(typeof (err as { message?: unknown })?.message === "string" ? (err as { message: string }).message : fallbackMessage);
  reportError(normalized, {
    requestId: String(req.id ?? ""),
    storeId: req.store?.id ?? req.storeId,
    userId: req.authUser?.id ?? req.user?.id,
    route: req.route?.path ? `${req.method} ${req.baseUrl}${req.route.path}` : undefined,
  });
}

/**
 * Names the request's Sentry trace after its Express route ("GET /api/orders/:id"). The API is bundled, so
 * Sentry cannot patch Express and would name every request just "GET". The span is read when the request
 * starts, because the "finish" callback runs outside the request's context. A no-op without SENTRY_DSN.
 */
export function nameRequestSpan(req: Request, res: Response, next: NextFunction): void {
  const span = Sentry.getActiveSpan();
  if (span) {
    res.on("finish", () => {
      const path = (req.route as { path?: unknown } | undefined)?.path;
      if (typeof path === "string") Sentry.updateSpanName(Sentry.getRootSpan(span), `${req.method} ${req.baseUrl}${path}`);
    });
  }
  next();
}
