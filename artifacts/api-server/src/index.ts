import "./instrument";
import app from "./app";
import { logger } from "./lib/logger";
import { getAdminSupabase } from "./lib/supabase";
import { PLATFORM_SCOPE } from "./lib/service-scope";
import { assertSessionSecret } from "./lib/session-secret";
import { config } from "./lib/config";
import { checkProductionConfig } from "./lib/production-config";
import { flushSentry, reportError } from "./lib/observability";
import { flushPostHog } from "./lib/posthog";

// SEC-006: eager service-role probe. getAdminSupabase(PLATFORM_SCOPE) throws when
// SUPABASE_SERVICE_ROLE_KEY is unset, so the process aborts BEFORE listen()
// rather than booting with a degraded anon "admin" client subject to RLS.
try {
  getAdminSupabase(PLATFORM_SCOPE);
} catch (err) {
  logger.error(
    { err },
    "SUPABASE_SERVICE_ROLE_KEY is required; aborting startup before listen()",
  );
  throw err;
}

// SEC-010: eager session secret probe. assertSessionSecret() throws when
// SESSION_SECRET is unset or shorter than 32 characters, so the process refuses
// to start rather than booting with a missing or weak session secret.
try {
  assertSessionSecret();
} catch (err) {
  logger.error(
    { err },
    "SESSION_SECRET is required and must be at least 32 characters; aborting startup before listen()",
  );
  throw err;
}

// S16: a real deployment refuses to start with a dangerous or missing setting (rate limit
// switched off, no Supabase URL or anon key) and logs each recommended setting that is missing.
{
  const report = checkProductionConfig(config.rawEnv);
  for (const warning of report.warnings) logger.warn({ setting: warning }, "Production setting missing");
  if (report.errors.length > 0) {
    logger.error({ errors: report.errors }, "Production settings are unsafe; aborting startup before listen()");
    throw new Error(`Unsafe production settings: ${report.errors.join("; ")}`);
  }
}

const rawPort = config.port;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
  reportError(reason instanceof Error ? reason : new Error("Unhandled promise rejection"), {
    mechanism: "unhandledRejection",
  });
});

process.on("uncaughtException", async (err) => {
  logger.fatal({ err }, "Uncaught exception");
  reportError(err, { mechanism: "uncaughtException" });
  await Promise.allSettled([flushSentry(2000), flushPostHog(2000)]);
  process.exit(1);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    logger.info({ signal }, "Shutting down server");
    server.close(() => {
      void Promise.allSettled([flushSentry(2000), flushPostHog(2000)]).finally(() => process.exit(0));
    });
    server.closeIdleConnections();
    setTimeout(() => {
      void Promise.allSettled([flushSentry(1000), flushPostHog(1000)]).finally(() => process.exit(0));
    }, 5000).unref();
  });
}
