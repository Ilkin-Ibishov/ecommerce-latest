import type { Request, Response } from "express";
import type { User } from "@supabase/supabase-js";
import { getSupabase } from "../lib/supabase";
import { logger } from "../lib/logger";
import { isAuthServerError, reportRequestError } from "../lib/observability";
import { isUuid } from "../lib/param";

interface VerifyOptions {
  logContext: string;
  invalidTokenError?: string;
}

function bearerToken(req: Pick<Request, "headers">): string {
  const rawAuth = req.headers.authorization;
  return typeof rawAuth === "string" && rawAuth.startsWith("Bearer ") ? rawAuth.slice(7).trim() : "";
}

/**
 * The `sub` claim of a JWT, read WITHOUT checking its signature. It is only a hint to start a read early
 * (verifyBearerUserAnd); it never grants access. Null for anything that is not a JWT with a uuid subject.
 */
export function unverifiedSubject(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const sub = (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown }).sub;
    return typeof sub === "string" && isUuid(sub) ? sub.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Verifies the Bearer JWT via Supabase Auth. On transient Auth 5xx/network outages, logs and
 * reports to Sentry and sends 500 instead of masking as 401. Returns null when a response was sent.
 */
export async function verifyBearerUser(req: Request, res: Response, opts: VerifyOptions): Promise<User | null> {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }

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
  return user;
}

/**
 * verifyBearerUser plus the session middleware's own read for that user (role, team access), without waiting for one
 * before starting the other: the read starts with the token's unverified subject while Supabase Auth checks the token,
 * which saves one Supabase round trip on every signed-in request. The early result is used only when Auth confirms the
 * same user id; otherwise it is dropped and the read runs again for the verified id, so nothing is trusted before Auth
 * has answered. The read must have no side effects. Returns null when a response was sent.
 */
export async function verifyBearerUserAnd<T>(
  req: Request,
  res: Response,
  opts: VerifyOptions,
  read: (userId: string) => PromiseLike<T>,
): Promise<{ user: User; loaded: T } | null> {
  const hint = unverifiedSubject(bearerToken(req));
  const early = hint ? Promise.resolve().then(() => read(hint)) : null;
  // A rejected early read must not surface as an unhandled rejection when verification fails first.
  early?.catch(() => undefined);
  const user = await verifyBearerUser(req, res, opts);
  if (!user) return null;
  const loaded = early && hint === user.id.toLowerCase() ? await early : await read(user.id);
  return { user, loaded };
}
