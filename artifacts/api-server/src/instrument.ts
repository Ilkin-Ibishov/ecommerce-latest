import * as Sentry from "@sentry/node";
import { config } from "./lib/config";

/**
 * Sentry bootstrap. Imported first in `index.ts`. Without SENTRY_DSN nothing is initialised and every
 * capture call below is a no-op, so local dev, CI and tests need no Sentry account.
 * PII rule: no cookies, headers, bodies, phone numbers or IPs ever leave the process.
 * Logs: pino lines at info and above go to Sentry Logs after pino's own redaction and serializers
 * (`lib/logger.ts`, `app.ts`), so they carry the same fields as the Railway log. Errors are captured by
 * `errorHandler` only, so pino error lines are not sent a second time as events.
 */
export const sentryEnabled = Boolean(config.sentryDsn);

if (sentryEnabled) {
  Sentry.init({
    dsn: config.sentryDsn,
    environment: config.sentryEnvironment,
    release: config.sentryRelease,
    tracesSampleRate: config.sentryTracesSampleRate,
    integrations: [
      Sentry.pinoIntegration({ log: { levels: ["info", "warn", "error", "fatal"] }, error: { levels: [] } }),
    ],
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        delete event.request.query_string;
      }
      if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
      return event;
    },
  });
}
