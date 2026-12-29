import { getStoreId } from "@/lib/store-context";
import { apiUrl } from "@/lib/api";
import { captureEvent, getPostHogSentryContext } from "@/lib/posthog";

type SentryModule = typeof import("@sentry/react");

let sentry: SentryModule | null = null;
const pendingErrors: unknown[] = [];
let pendingUserId: string | null | undefined;
let chunkReloadTriggeredInThisPage = false;
const handledReactErrors = new WeakSet<object>();
const MAX_PENDING_ERRORS = 20;
const CHUNK_RELOAD_KEY_PREFIX = "satio:chunk-reload:";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function scrubClientText(input: string): string {
  return input
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/(access_token|refresh_token|token|secret|password|api_key|apikey|key)=([^&\s]+)/gi, "$1=[REDACTED]")
    .replace(/\+?\d[\d\s\-()]{6,}\d/g, "[REDACTED_PHONE]");
}

/** Marks a React render error as already handled/suppressed so React 19 `onCaughtError` does not double-report it. */
export function markReactErrorHandled(error: unknown): void {
  if (error && typeof error === "object") {
    handledReactErrors.add(error);
  }
}

export function isReactErrorHandled(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && handledReactErrors.has(error));
}

/** Resets per-page chunk reload flag (intended for unit tests). */
export function resetChunkReloadStateForTests(): void {
  chunkReloadTriggeredInThisPage = false;
}

/** True for dynamic import / preload failures caused by a stale deployment chunk. */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const lower = msg.toLowerCase();
  return (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("importing a module script failed") ||
    lower.includes("error loading dynamically imported module") ||
    lower.includes("loading chunk")
  );
}

/**
 * Reloads once per pathname (with a short cooldown) to recover from a stale chunk after deploy.
 * Returns true if a reload was triggered, false if skipped to avoid a reload loop.
 */
export function tryChunkReloadOnce(): boolean {
  if (typeof window === "undefined") return false;
  if (chunkReloadTriggeredInThisPage) return true;
  try {
    const key = `${CHUNK_RELOAD_KEY_PREFIX}${window.location.pathname}`;
    const lastRaw = window.sessionStorage.getItem(key);
    const now = Date.now();
    if (lastRaw && now - Number(lastRaw) < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    // The guard is written before the flag, so a storage that refuses the write starts no reload and leaves the
    // page as it was: the error screen with its Reload button, not a spinner that never ends.
    window.sessionStorage.setItem(key, String(now));
    chunkReloadTriggeredInThisPage = true;
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/** Attempts one safe reload for stale-deploy chunk errors and marks the error handled. */
export function tryHandleChunkError(error: unknown): boolean {
  if (!isChunkLoadError(error) || !tryChunkReloadOnce()) return false;
  markReactErrorHandled(error);
  return true;
}

/**
 * Listener for Vite's `vite:preloadError` (a chunk of an older build is gone after a deploy). Starts one guarded
 * reload. The event is not prevented (#554): a prevented preload error makes Vite resolve the import to
 * `undefined`, which crashed every caller that reads the module (React.lazy, the dictionary loaders). The import
 * rejects instead; `lazyPage` waits for the reload, and while it is under way Sentry drops chunk errors
 * (`isNoiseDuringChunkReload`). When the guard refuses, the error is reported once.
 */
export function handleVitePreloadError(event: Event): void {
  const payload = (event as Event & { payload?: unknown }).payload ?? new Error("Vite preload error");
  if (tryChunkReloadOnce()) {
    markReactErrorHandled(payload);
  } else {
    reportReactError(payload);
  }
}

/** True for a Sentry event about a stale chunk while this page is already reloading to the new build (#554). */
export function isNoiseDuringChunkReload(event: { exception?: { values?: Array<{ value?: string }> } }): boolean {
  if (!chunkReloadTriggeredInThisPage) return false;
  return Boolean(event.exception?.values?.some((ex) => isChunkLoadError(ex.value ?? "")));
}

/** Handler for React 19 `createRoot` and ErrorBoundary error options. Queues errors until Sentry loads. */
export function reportReactError(error: unknown): void {
  markReactErrorHandled(error);
  if (sentry) {
    sentry.captureException(error);
    return;
  }
  if (pendingErrors.length < MAX_PENDING_ERRORS) {
    pendingErrors.push(error);
  }
}

/** Attaches only an opaque user UUID (no phone/email/name) for accurate Users Impacted counts. */
export function setSentryUser(userId: string | null): void {
  pendingUserId = userId;
  sentry?.setUser(userId ? { id: userId } : null);
}

/** Records a non-PII diagnostic breadcrumb (e.g. backend X-Request-Id on 5xx responses). */
export function addSentryBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, unknown>,
  level: "info" | "warning" | "error" = "info",
): void {
  sentry?.addBreadcrumb({ category, message, data, level });
}

function isValidSentryDsn(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname) && url.pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * Starts Sentry only when VITE_SENTRY_DSN is set. The SDK is loaded with a dynamic import, so builds
 * without a DSN pay nothing and the first paint is never blocked. No cookies, IPs or form data are sent;
 * every event is tagged with the store id and route, and only an opaque user id may be attached.
 */
export async function initSentry(): Promise<void> {
  const rawDsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
  if (!isValidSentryDsn(rawDsn)) return;
  const dsn = rawDsn;
  const Sentry = await import("@sentry/react");
  const rawApi = import.meta.env.VITE_API_URL as string | undefined;
  let apiOrigin: string | null = null;
  if (rawApi) {
    try { apiOrigin = new URL(rawApi).origin; } catch { apiOrigin = null; }
  }
  Sentry.init({
    dsn,
    tunnel: apiUrl("/sentry-tunnel"),
    // Cross-origin tunnel needs no cookies, and disabling keepalive avoids Chromium net::ERR_ABORTED
    // when multi-byte envelopes or concurrent PostHog requests exceed the 64 KiB keepalive budget (#760).
    transportOptions: {
      fetchOptions: {
        credentials: "omit",
        keepalive: false,
      },
    },
    environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ?? import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? "0.05"),
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: Number(import.meta.env.VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE ?? "1"),
    tracePropagationTargets: ["localhost", /^\//, ...(apiOrigin ? [apiOrigin] : [])],
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true, maskAllInputs: true }),
    ],
    beforeSend(event) {
      if (isNoiseDuringChunkReload(event)) return null;
      const route = typeof window !== "undefined" ? window.location.pathname : undefined;
      const ph = getPostHogSentryContext();
      event.tags = {
        ...event.tags,
        store_id: getStoreId(),
        ...(route ? { route } : {}),
        ...(ph.distinctId ? { posthog_distinct_id: ph.distinctId } : {}),
        ...(ph.replayUrl && ph.replayUrl.length <= 200 ? { posthog_replay_url: ph.replayUrl } : {}),
      };
      if (ph.distinctId || ph.replayUrl) {
        event.contexts = {
          ...event.contexts,
          posthog: { ...(ph.distinctId ? { distinct_id: ph.distinctId } : {}), ...(ph.replayUrl ? { replay_url: ph.replayUrl } : {}) },
        };
      }
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        delete event.request.query_string;
        if (typeof event.request.url === "string") event.request.url = event.request.url.split("?")[0];
      }
      if (typeof event.message === "string") event.message = scrubClientText(event.message);
      if (Array.isArray(event.exception?.values)) {
        for (const ex of event.exception.values) {
          if (typeof ex.value === "string") ex.value = scrubClientText(ex.value);
        }
      }
      event.user = event.user?.id ? { id: event.user.id } : undefined;
      const errorName = event.exception?.values?.[0]?.type;
      captureEvent("client_error", {
        ...(event.event_id ? { sentry_event_id: event.event_id } : {}),
        ...(errorName ? { error_name: errorName } : {}),
        ...(route ? { route } : {}),
      });
      return event;
    },
  });
  sentry = Sentry;
  if (pendingUserId !== undefined) {
    Sentry.setUser(pendingUserId ? { id: pendingUserId } : null);
  }
  while (pendingErrors.length > 0) {
    const err = pendingErrors.shift();
    if (err !== undefined) Sentry.captureException(err);
  }
}
