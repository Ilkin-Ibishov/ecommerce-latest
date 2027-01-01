import type { Request, Response } from "express";
import { z } from "zod";
import { config } from "../lib/config";

const rawEnvelopeSchema = z.instanceof(Buffer).refine((buf) => buf.length > 0);

const SENTRY_HOST_RE = /^o\d+\.ingest(\.[a-z]{2})?\.sentry\.io$/;
const PROJECT_ID_RE = /^\d+$/;

function parseAllowedSentryTarget(rawDsn: unknown): { host: string; projectId: string } | null {
  if (typeof rawDsn !== "string" || !rawDsn || !config.sentryDsn) return null;
  try {
    const dsnUrl = new URL(rawDsn);
    if (dsnUrl.protocol !== "https:") return null;
    if (!SENTRY_HOST_RE.test(dsnUrl.hostname)) return null;
    const projectId = dsnUrl.pathname.replace(/^\/+/, "");
    if (!PROJECT_ID_RE.test(projectId)) return null;
    const configuredHost = new URL(config.sentryDsn).hostname;
    if (dsnUrl.hostname !== configuredHost) return null;
    return { host: dsnUrl.hostname, projectId };
  } catch {
    return null;
  }
}

/**
 * Proxies browser Sentry envelopes to Sentry ingest so ad-blockers (ERR_BLOCKED_BY_CLIENT)
 * do not drop frontend errors and traces. Restricted to our Sentry org host to prevent SSRF.
 */
export async function sentryTunnelHandler(req: Request, res: Response): Promise<void> {
  const parsedBody = rawEnvelopeSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: "Empty envelope" });
    return;
  }
  const body = parsedBody.data;

  const newlineIdx = body.indexOf(0x0a);
  const headerRaw = (newlineIdx === -1 ? body : body.subarray(0, newlineIdx)).toString("utf8");
  let header: { dsn?: unknown };
  try {
    header = JSON.parse(headerRaw) as { dsn?: unknown };
  } catch {
    res.status(400).json({ error: "Invalid envelope header" });
    return;
  }

  const target = parseAllowedSentryTarget(header.dsn);
  if (!target) {
    res.status(403).json({ error: "Invalid or disallowed Sentry DSN" });
    return;
  }

  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  try {
    const upstream = await fetch(`https://${target.host}/api/${target.projectId}/envelope/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope" },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(5000),
    });
    await upstream.body?.cancel().catch(() => undefined);
    if (!res.writableEnded) {
      res.status(upstream.status).end();
    }
  } catch {
    if (!res.writableEnded) {
      res.status(502).json({ error: "Sentry upstream unreachable" });
    }
  }
}
