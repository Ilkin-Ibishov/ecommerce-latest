import { getStoreId } from "@/lib/store-context";
import { apiUrl } from "@/lib/api";

type SentryModule = typeof import("@sentry/react");

let sentry: SentryModule | null = null;

/** Handler for React 19 `createRoot` error options. A no-op until Sentry has loaded (or when it is off). */
export function reportReactError(error: unknown): void {
  sentry?.captureException(error);
}

/**
 * Starts Sentry only when VITE_SENTRY_DSN is set. The SDK is loaded with a dynamic import, so builds
 * without a DSN pay nothing and the first paint is never blocked. No cookies, IPs or form data are sent;
 * every event is tagged with the store id and no user phone/name is ever attached.
 * Release: VITE_SENTRY_RELEASE, which vite.config.ts fills from Vercel's commit sha when it is not set.
 */
export async function initSentry(): Promise<void> {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;
  const Sentry = await import("@sentry/react");
  const apiOrigin = (() => {
    const raw = import.meta.env.VITE_API_URL as string | undefined;
    if (!raw) return null;
    try {
      return new URL(raw).origin;
    } catch {
      return null;
    }
  })();
  Sentry.init({
    dsn,
    tunnel: apiUrl("/sentry-tunnel"),
    environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ?? import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? "0.05"),
    tracePropagationTargets: ["localhost", /^\//, ...(apiOrigin ? [apiOrigin] : [])],
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] }),
    ],
    beforeSend(event) {
      event.tags = { ...event.tags, store_id: getStoreId() };
      delete event.request?.cookies;
      delete event.user;
      return event;
    },
  });
  sentry = Sentry;
}
