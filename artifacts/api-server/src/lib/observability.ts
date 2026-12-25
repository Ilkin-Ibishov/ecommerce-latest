import * as Sentry from "@sentry/node";
import type { Request, Response, NextFunction } from "express";
import { captureServerEvent } from "./posthog";

export interface ErrorContext {
  requestId?: string;
  storeId?: string;
  storeSlug?: string;
  userId?: string;
  userRole?: string;
  storeRoleId?: string; // #538 (rbac-v1.md §9.1): the seller's store role, next to user_role
  route?: string;
  statusCode?: number;
  mechanism?: string;
  errorDetails?: Record<string, unknown>;
}

const SAFE_DETAIL_KEYS = ["code", "status", "statusCode", "type", "details", "hint", "name"] as const;
const TEXT_DETAIL_KEYS = new Set<string>(["details", "hint"]);

/** Redacts emails, phone-like digit sequences, and sensitive query tokens before Sentry export. */
export function scrubPiiText(input: string): string {
  return input
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/(access_token|refresh_token|token|secret|password|api_key|apikey|key)=([^&\s]+)/gi, "$1=[REDACTED]")
    .replace(/\+?\d[\d\s\-()]{6,}\d/g, "[REDACTED_PHONE]");
}

/** True when a Supabase Auth error represents a transient 5xx / network failure rather than invalid credentials/JWT. */
export function isAuthServerError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { name?: unknown; status?: unknown };
  return (
    rec.name === "AuthRetryableFetchError" ||
    rec.status === undefined ||
    rec.status === 0 ||
    (typeof rec.status === "number" && rec.status >= 500)
  );
}

/** Extracts non-PII diagnostic metadata (PostgREST/Supabase/HTTP codes, scrubbed hints/causes) from an error value. */
export function extractErrorDetails(err: unknown): Record<string, unknown> | undefined {
  if (!err || typeof err !== "object") return undefined;
  const rec = err as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of SAFE_DETAIL_KEYS) {
    const val = rec[key];
    if (typeof val === "string" && val !== "") {
      out[key] = TEXT_DETAIL_KEYS.has(key) ? scrubPiiText(val) : val;
    } else if (typeof val === "number" || typeof val === "boolean") {
      out[key] = val;
    }
  }
  if (rec.cause && typeof rec.cause === "object") {
    const causeMsg = (rec.cause as { message?: unknown }).message;
    if (typeof causeMsg === "string" && causeMsg) out.cause = scrubPiiText(causeMsg);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function resolveRequestRoute(req: Request): string | undefined {
  const routePath = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath === "string") {
    return `${req.method} ${req.baseUrl ?? ""}${routePath}`;
  }
  const rawPath = `${req.baseUrl ?? ""}${req.path ?? ""}` || req.originalUrl?.split("?")[0];
  return rawPath ? `${req.method} ${rawPath}` : undefined;
}

/** Reports an error to Sentry with correlation tags and structured metadata. A no-op without SENTRY_DSN. */
export function reportError(err: unknown, ctx: ErrorContext = {}): void {
  Sentry.withScope((scope) => {
    if (ctx.requestId) scope.setTag("request_id", ctx.requestId);
    if (ctx.storeId) scope.setTag("store_id", ctx.storeId);
    if (ctx.storeSlug) scope.setTag("store_slug", ctx.storeSlug);
    if (ctx.route) scope.setTag("route", ctx.route);
    if (ctx.userRole) scope.setTag("user_role", ctx.userRole);
    if (ctx.storeRoleId) scope.setTag("store_role_id", ctx.storeRoleId);
    if (ctx.mechanism) scope.setTag("mechanism", ctx.mechanism);
    const code = ctx.errorDetails?.code;
    if (typeof code === "string" || typeof code === "number") scope.setTag("error_code", String(code));
    const status = ctx.statusCode ?? ctx.errorDetails?.status ?? ctx.errorDetails?.statusCode;
    if (typeof status === "number") scope.setTag("http.status_code", String(status));
    if (ctx.userId) scope.setUser({ id: ctx.userId });
    if (ctx.errorDetails) scope.setContext("error_details", ctx.errorDetails);
    Sentry.captureException(err);
  });
}

/** Reports an Express request error to Sentry with request_id, store_id, user_id, route, and error metadata. */
export function reportRequestError(req: Request, err: unknown, fallbackMessage = "Internal server error"): void {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown })?.message === "string"
        ? (err as { message: string }).message
        : fallbackMessage;
  const safeMessage = scrubPiiText(rawMessage);
  let normalized: Error;
  if (err instanceof Error) {
    if (safeMessage === err.message) {
      normalized = err;
    } else {
      normalized = new Error(safeMessage);
      normalized.name = err.name;
      normalized.stack = err.stack;
    }
  } else {
    normalized = new Error(safeMessage);
  }
  const errorDetails = extractErrorDetails(err);
  const requestId = req.id ? String(req.id) : undefined;
  const storeId = req.store?.id ?? req.storeId;
  const userId = req.authUser?.id ?? req.user?.id;
  const route = resolveRequestRoute(req);
  reportError(normalized, {
    requestId,
    storeId,
    storeSlug: req.store?.slug || undefined,
    userId,
    userRole: req.userRole,
    storeRoleId: req.storeRole?.id,
    route,
    errorDetails,
  });
  const code = errorDetails?.code;
  const status = errorDetails?.status ?? errorDetails?.statusCode;
  captureServerEvent({
    distinctId: userId ?? (storeId ? `store:${storeId}` : "server"),
    storeId,
    event: "server_error",
    properties: {
      ...(requestId ? { request_id: requestId } : {}),
      ...(route ? { route } : {}),
      ...(typeof code === "string" || typeof code === "number" ? { error_code: String(code) } : {}),
      ...(typeof status === "number" ? { status_code: status } : {}),
    },
  });
}

/** Flushes pending Sentry events/logs before shutdown or fatal exit. */
export function flushSentry(timeoutMs = 2000): Promise<boolean> {
  return Sentry.flush(timeoutMs);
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
