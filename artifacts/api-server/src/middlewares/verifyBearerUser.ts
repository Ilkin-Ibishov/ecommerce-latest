import type { Request, Response } from "express";
import type { User } from "@supabase/supabase-js";
import { getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { isAuthServerError, reportRequestError } from "../lib/observability";
import { authCacheTtlMs, createTtlCache, tokenKey } from "../lib/auth-cache";

export const userCache = createTtlCache<User>();

/**
 * Verifies the Bearer JWT via Supabase Auth. On transient Auth 5xx/network outages, logs and
 * reports to Sentry and sends 500 instead of masking as 401. Returns null when a response was sent.
 */
export async function verifyBearerUser(
  req: Request,
  res: Response,
  opts: { logContext: string; invalidTokenError?: string },
): Promise<User | null> {
  const rawAuth = req.headers.authorization;
  const token =
    typeof rawAuth === "string" && rawAuth.startsWith("Bearer ")
      ? rawAuth.slice(7).trim()
      : "";
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }

  const ttl = authCacheTtlMs(req.method);
  const key = ttl ? tokenKey(token) : "";
  const cached = ttl ? userCache.get(key) : undefined;
  if (cached) return cached;

  const {
    data: { user },
    error: authError,
  } = await getSupabase(token).auth.getUser();
  if (authError && isAuthServerError(authError)) {
    const msg = `Auth service error while verifying ${opts.logContext} token`;
    (req.log ?? logger).error({ err: authError }, msg);
    reportRequestError(req, authError, msg);
    res.status(500).json({ error: "Internal server error" });
    return null;
  }
  if (authError || !user) {
    res.status(401).json({ error: opts.invalidTokenError ?? "Invalid token" });
    return null;
  }
  if (ttl) userCache.set(key, user, ttl);
  return user;
}
