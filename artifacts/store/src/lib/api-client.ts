import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { getStoreId } from "@/lib/store-context";
import { addSentryBreadcrumb } from "@/lib/sentry";
import { captureEvent } from "@/lib/posthog";
import { RATE_LIMIT_RETRY_MAX_MS, rateLimitText, retryAfterMs, sleep } from "@/lib/rate-limit";

/**
 * The one HTTP client for the API server. Every request gets the `x-store-id` header; `auth` picks
 * how the bearer token is attached:
 *  - "none":  public endpoint, no token.
 *  - "user":  the signed-in shopper's token (as the old `userFetch`: a missing token sends `Bearer undefined`).
 *  - "admin": the staff session token, never `Bearer undefined`; a 401 signs the session out.
 * `apiFetch`/`apiJson` take an API path ("/orders") and add the API base. `apiRequest`/`apiRequestJson`
 * take a URL that is already complete (the wrappers `adminFetch` and `userFetch` use these).
 */
export type ApiAuth = "none" | "user" | "admin";
export type ApiInit = RequestInit & { auth?: ApiAuth };

/** Window event dispatched when an admin API call receives HTTP 401 Unauthorized. */
export const ADMIN_UNAUTHORIZED_EVENT = "admin-session-unauthorized";

/** Structured HTTP error thrown by {@link apiJson} on non-2xx responses. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly body?: unknown;

  constructor(message: string, status: number, opts?: { code?: string; requestId?: string; body?: unknown }) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = opts?.code;
    this.requestId = opts?.requestId;
    this.body = opts?.body;
  }
}

let signOutInFlight = false;

function handleUnauthorizedSession(): void {
  if (signOutInFlight) return;
  signOutInFlight = true;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
  }
  createClient()
    .auth.signOut()
    .catch(() => {
      // Best-effort local cleanup; UI still resets via event above.
    })
    .finally(() => {
      signOutInFlight = false;
    });
}

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
}

export async function apiRequest(input: RequestInfo | URL, init: ApiInit = {}): Promise<Response> {
  const { auth = "none", ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set("x-store-id", getStoreId());

  if (auth !== "none") {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (session?.access_token) {
      headers.set("Authorization", `Bearer ${session.access_token}`);
    } else if (auth === "admin") {
      headers.delete("Authorization");
    } else {
      headers.set("Authorization", `Bearer ${session?.access_token}`);
    }
  }
  if (auth === "admin" && !(rest.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res = await fetch(input, { ...rest, headers });
  // #702: a read that hit the rate limit waits Retry-After (when short) and tries once more.
  const method = (rest.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (res.status === 429) {
    addSentryBreadcrumb("http.api", "API 429", { url: urlOf(input).split("?")[0], status: 429 }, "warning");
    // No Retry-After (a business 429 such as too_many_pending_orders) means no retry.
    const wait = retryAfterMs(res, Number.POSITIVE_INFINITY);
    const signal = rest.signal ?? (input instanceof Request ? input.signal : undefined);
    if ((method === "GET" || method === "HEAD") && wait <= RATE_LIMIT_RETRY_MAX_MS && !signal?.aborted) {
      if (await sleep(wait, signal)) {
        res = await fetch(input, { ...rest, headers });
      }
    }
  }
  if (res.status >= 500) {
    const requestId = res.headers?.get?.("x-request-id") ?? undefined;
    const cleanUrl = urlOf(input).split("?")[0];
    let route = cleanUrl;
    try {
      route = new URL(cleanUrl, "http://local").pathname;
    } catch {
      route = cleanUrl;
    }
    addSentryBreadcrumb("http.api", `API ${res.status}`, {
      url: cleanUrl,
      status: res.status,
      ...(requestId ? { request_id: requestId } : {}),
    }, "error");
    captureEvent("api_5xx", {
      status: res.status,
      route,
      ...(requestId ? { request_id: requestId } : {}),
    });
  }
  if (res.status === 401 && auth === "admin") handleUnauthorizedSession();
  return res;
}

/** `apiRequest` for an API path such as "/orders". */
export function apiFetch(path: string, init: ApiInit = {}): Promise<Response> {
  return apiRequest(apiUrl(path), init);
}

/** `apiFetch` that parses the JSON body; throws {@link ApiError} for non-2xx or an unreadable body. */
export function apiJson<T = unknown>(path: string, init?: ApiInit): Promise<T> {
  return apiRequestJson<T>(apiUrl(path), init);
}

/** Like {@link apiJson} for a complete URL. */
export async function apiRequestJson<T = unknown>(input: RequestInfo | URL, init?: ApiInit): Promise<T> {
  const res = await apiRequest(input, init);
  if (res.status === 204) return undefined as T;

  const rawText = await res.text();
  let data: unknown = undefined;
  let parsedOk = true;
  if (rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText);
    } catch {
      parsedOk = false;
    }
  }

  if (!res.ok) {
    const obj = parsedOk && typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
    const message =
      (res.status === 429 && obj?.code === "rate_limited" && rateLimitText()) ||
      (typeof obj?.error === "string" && obj.error) ||
      (typeof obj?.message === "string" && obj.message) ||
      `Request failed (${res.status})`;
    const code = typeof obj?.code === "string" ? obj.code : undefined;
    const requestId = res.headers?.get?.("x-request-id") ?? undefined;
    throw new ApiError(message, res.status, { code, requestId, body: data });
  }
  if (!parsedOk) throw new ApiError(`Invalid server response (${res.status})`, res.status);
  return data as T;
}
