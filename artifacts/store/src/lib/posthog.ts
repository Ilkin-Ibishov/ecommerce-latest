import { getStoreId } from "@/lib/store-context";

export type PostHogSurface = "landing" | "storefront" | "admin" | "platform";

interface PostHogLike {
  init: (token: string, config?: Record<string, unknown>) => void;
  capture: (event: string, properties?: Record<string, unknown>) => void;
  identify: (distinctId: string, properties?: Record<string, unknown>) => void;
  reset: () => void;
  register: (properties: Record<string, unknown>) => void;
  unregister: (property: string) => void;
  getFeatureFlag: (flag: string) => boolean | string | undefined;
}

const DEFAULT_HOST = "https://eu.i.posthog.com";
const MAX_PENDING_EVENTS = 30;
const LOCALE_PREFIX_RE = /^\/(az|ru|en)(?:\/|$)/i;

let client: PostHogLike | null = null;
let initialized = false;
let currentStoreId: string | null = null;
let pendingIdentity: { userId: string; properties?: Record<string, unknown> } | null | undefined;
const pendingEvents: Array<{ event: string; properties?: Record<string, unknown> }> = [];

export function resolveSurface(pathname: string): PostHogSurface {
  if (pathname === "/platform" || pathname.startsWith("/platform/")) return "platform";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  if (pathname === "/landing" || pathname.startsWith("/landing/")) return "landing";
  return "storefront";
}

function resolveLocale(pathname: string): string | undefined {
  const match = LOCALE_PREFIX_RE.exec(pathname);
  return match ? match[1].toLowerCase() : undefined;
}

function activeStoreId(surface: PostHogSurface): string | undefined {
  if (surface === "landing" || surface === "platform") return undefined;
  return currentStoreId ?? getStoreId();
}

function buildContextProps(pathname?: string): Record<string, unknown> {
  const path = pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  const surface = resolveSurface(path);
  const storeId = activeStoreId(surface);
  const locale = resolveLocale(path);
  return {
    surface,
    ...(storeId ? { store_id: storeId } : {}),
    ...(locale ? { locale } : {}),
  };
}

function cleanCurrentUrl(pathname: string): string | undefined {
  if (typeof window === "undefined") return undefined;
  return `${window.location.origin}${pathname}`;
}

/**
 * Starts PostHog only when VITE_POSTHOG_KEY is set. Loaded via dynamic import so builds
 * without a key pay 0 KB and initial render is never blocked.
 */
export async function initPostHog(
  loader: () => Promise<{ default: PostHogLike }> = () =>
    import("posthog-js") as unknown as Promise<{ default: PostHogLike }>,
): Promise<void> {
  if (initialized) return;
  const key = (import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim();
  if (!key) return;
  initialized = true;

  try {
    const mod = await loader();
    const ph = mod.default;
    const host = (import.meta.env.VITE_POSTHOG_HOST as string | undefined)?.trim() || DEFAULT_HOST;
    const disableReplay = (import.meta.env.VITE_POSTHOG_REPLAY as string | undefined)?.trim() === "0";

    ph.init(key, {
      api_host: host,
      person_profiles: "identified_only",
      capture_pageview: false,
      capture_pageleave: true,
      disable_session_recording: disableReplay,
      session_recording: {
        maskAllInputs: false,
        maskInputOptions: { password: true },
        recordCrossOriginIframes: false,
      },
    });

    client = ph;
    ph.register(buildContextProps());

    if (pendingIdentity !== undefined) {
      if (pendingIdentity === null) {
        ph.reset();
      } else {
        ph.identify(pendingIdentity.userId, pendingIdentity.properties);
      }
      pendingIdentity = undefined;
    }

    while (pendingEvents.length > 0) {
      const next = pendingEvents.shift();
      if (next) ph.capture(next.event, next.properties);
    }
  } catch {
    initialized = false;
  }
}

export function syncPostHogStore(storeId: string | null | undefined): void {
  const normalized = typeof storeId === "string" && storeId.trim() ? storeId.trim().toLowerCase() : null;
  currentStoreId = normalized;
  if (!client) return;
  if (normalized) {
    client.register({ store_id: normalized });
  } else {
    client.unregister("store_id");
  }
}

export function captureEvent(event: string, properties?: Record<string, unknown>, pathname?: string): void {
  const payload = { ...buildContextProps(pathname), ...properties };
  if (client) {
    client.capture(event, payload);
    return;
  }
  if ((import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim() && pendingEvents.length < MAX_PENDING_EVENTS) {
    pendingEvents.push({ event, properties: payload });
  }
}

export function capturePageview(pathname: string): void {
  const ctx = buildContextProps(pathname);
  if (client) {
    client.register(ctx);
    if (!ctx.store_id) client.unregister("store_id");
  }
  const url = cleanCurrentUrl(pathname);
  captureEvent(
    "$pageview",
    {
      ...ctx,
      ...(url ? { $current_url: url } : {}),
    },
    pathname,
  );
}

/** Identifies a signed-in user by opaque UUID only (no phone, email, or name). */
export function identifyPostHogUser(userId: string | null, properties?: Record<string, unknown>): void {
  if (!userId) {
    resetPostHogUser();
    return;
  }
  const ctx = { ...buildContextProps(), ...properties };
  if (client) {
    client.identify(userId, ctx);
    return;
  }
  pendingIdentity = { userId, properties: ctx };
}

export function resetPostHogUser(): void {
  if (client) {
    client.reset();
    client.register(buildContextProps());
    return;
  }
  pendingIdentity = null;
}

export function getFeatureFlag(flag: string): boolean | string | undefined {
  return client ? client.getFeatureFlag(flag) : undefined;
}

/** Resets module state for unit tests. */
export function resetPostHogForTests(): void {
  client = null;
  initialized = false;
  currentStoreId = null;
  pendingIdentity = undefined;
  pendingEvents.length = 0;
}
