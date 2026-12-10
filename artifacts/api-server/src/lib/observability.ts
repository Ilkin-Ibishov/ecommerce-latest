import * as Sentry from "@sentry/node";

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
