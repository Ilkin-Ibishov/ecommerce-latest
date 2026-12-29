import "./instrument";
import app from "./app";
import { logger } from "./lib/logger";
import { config } from "./lib/config";
import { assertStartupConfig } from "./lib/startup-checks";
import { flushSentry, reportError } from "./lib/observability";
import { flushPostHog } from "./lib/posthog";

// SEC-006 / SEC-010 / S16: refuse to start before listen() with a missing or unsafe setting.
assertStartupConfig();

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
