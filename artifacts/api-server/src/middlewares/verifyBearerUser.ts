import type { Request, Response } from "express";
import { getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { isAuthServerError, reportRequestError } from "../lib/observability";

/**
 * Verifies the Bearer JWT (signature and expiry) and returns its user id. On transient Auth 5xx/network outages, logs and
 * reports to Sentry and sends 500 instead of masking as 401. Returns null when a response was sent.
 */
export async function verifyBearerUser(
  req: Request,
  res: Response,
  opts: { logContext: string; invalidTokenError?: string },
): Promise<{ id: string } | null> {
  const rawAuth = req.headers.authorization;
  const token =
    typeof rawAuth === "string" && rawAuth.startsWith("Bearer ")
      ? rawAuth.slice(7).trim()
      : "";
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }

  // getClaims checks the signature and expiry against the project's public keys (cached by auth-js), so no
  // Auth round trip per request; an HS256 token falls back to getUser inside auth-js. Owner's choice
  // (2026-12-30): a signed-out token stays valid until it expires (≤1 h). Store roles are still read per request.
  // An expired or malformed token makes getClaims throw a plain Error (not an AuthError): that is a 401.
  const result = await getSupabase().auth.getClaims(token).catch(() => null);
  if (!result) {
    res.status(401).json({ error: opts.invalidTokenError ?? "Invalid token" });
    return null;
  }
  const { data, error: authError } = result;
  if (authError && isAuthServerError(authError)) {
    const msg = `Auth service error while verifying ${opts.logContext} token`;
    (req.log ?? logger).error({ err: authError }, msg);
    reportRequestError(req, authError, msg);
    res.status(500).json({ error: "Internal server error" });
    return null;
  }
  const sub = data?.claims?.sub;
  if (authError || typeof sub !== "string" || !sub) {
    res.status(401).json({ error: opts.invalidTokenError ?? "Invalid token" });
    return null;
  }
  return { id: sub };
}
