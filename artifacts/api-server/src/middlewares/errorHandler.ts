import type { Request, Response, NextFunction } from "express";
import { reportRequestError } from "../lib/observability";

interface HttpLikeError {
  message?: string;
  stack?: string;
  status?: unknown;
  statusCode?: unknown;
  type?: unknown;
  expose?: unknown;
}

const CLIENT_BODY_PARSER_TYPES = new Set([
  "request.aborted",
  "entity.parse.failed",
  "entity.too.large",
  "encoding.unsupported",
  "charset.unsupported",
  "parameters.too.many",
]);

function clientErrorResponse(err: HttpLikeError): { status: number; error: string; isAborted: boolean } | null {
  const rawStatus = typeof err.statusCode === "number" ? err.statusCode : typeof err.status === "number" ? err.status : null;
  const errType = typeof err.type === "string" ? err.type : null;

  if (errType === "request.aborted") {
    return { status: 400, error: "Request aborted", isAborted: true };
  }
  if (errType && CLIENT_BODY_PARSER_TYPES.has(errType)) {
    const status = rawStatus && rawStatus >= 400 && rawStatus < 500 ? rawStatus : 400;
    const error =
      errType === "entity.too.large"
        ? "Payload too large"
        : errType === "encoding.unsupported" || errType === "charset.unsupported"
          ? "Unsupported encoding"
          : "Invalid request body";
    return { status, error, isAborted: false };
  }
  if (rawStatus !== null && rawStatus >= 400 && rawStatus < 500 && err.expose === true) {
    return { status: rawStatus, error: "Bad request", isAborted: false };
  }
  return null;
}

/**
 * Central Express error handler (R4).
 *
 * The 4-arg signature is what makes Express treat this as error middleware.
 * Client/body-parser 4xx errors (including client-aborted tunnel/upload streams)
 * answer cleanly with 4xx and a warn log without polluting Sentry 500 issues.
 * Unexpected 5xx errors log message and stack via `req.log.error`, report to
 * Sentry with request/store/error context, and respond with a generic 500 body.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  const e = (err && typeof err === "object" ? err : {}) as HttpLikeError;
  const clientErr = clientErrorResponse(e);
  if (clientErr) {
    const warn = (req.log as { warn?: (obj: unknown, msg: string) => void } | undefined)?.warn ?? req.log?.error;
    warn?.call(
      req.log,
      { err: { message: e.message, type: e.type, status: clientErr.status } },
      clientErr.isAborted ? "Request aborted by client" : "Client request error",
    );
    if (!res.headersSent) {
      res.status(clientErr.status).json({ error: clientErr.error });
    }
    return;
  }

  req.log.error({ err: { message: e?.message, stack: e?.stack } }, "Unhandled error");
  reportRequestError(req, err);
  if (res.headersSent) {
    return; // delegate to the default Express handler if the response has started
  }
  res.status(500).json({ error: "Internal server error" }); // generic only — never leaks detail
}
