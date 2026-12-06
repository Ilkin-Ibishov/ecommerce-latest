import { createClient } from "@/lib/supabase/client";

/** Window event dispatched when an admin API call receives HTTP 401 Unauthorized. */
export const ADMIN_UNAUTHORIZED_EVENT = "admin-session-unauthorized";

/**
 * Structured HTTP error thrown by {@link adminJson} on non-2xx responses.
 */
export class AdminApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly body?: unknown;

  constructor(message: string, status: number, opts?: { code?: string; body?: unknown }) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = opts?.code;
    this.body = opts?.body;
  }
}

let signOutInFlight = false;

function handleUnauthorizedSession(): void {
  if (!signOutInFlight) {
    signOutInFlight = true;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
    }
    const supabase = createClient();
    supabase.auth
      .signOut()
      .catch(() => {
        // Best-effort local cleanup; UI still resets via event above.
      })
      .finally(() => {
        signOutInFlight = false;
      });
  }
}

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers = new Headers(init.headers);
  if (session?.access_token) {
    headers.set("Authorization", `Bearer ${session.access_token}`);
  } else {
    headers.delete("Authorization");
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(input, {
    ...init,
    headers,
  });

  if (res.status === 401) {
    handleUnauthorizedSession();
  }

  return res;
}

export async function adminJson<T = unknown>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const res = await adminFetch(input, init);

  if (res.status === 204) {
    const empty: unknown = undefined;
    return empty as T;
  }

  const rawText = await res.text();
  let data: unknown = undefined;
  let parsedOk = false;

  if (rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText);
      parsedOk = true;
    } catch {
      parsedOk = false;
    }
  } else {
    parsedOk = true;
  }

  if (!res.ok) {
    const obj = parsedOk && typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : null;
    const apiMessage =
      (typeof obj?.error === "string" && obj.error) ||
      (typeof obj?.message === "string" && obj.message) ||
      `Request failed (${res.status})`;
    const apiCode = typeof obj?.code === "string" ? obj.code : undefined;
    throw new AdminApiError(apiMessage, res.status, { code: apiCode, body: data });
  }

  if (!parsedOk) {
    throw new AdminApiError(`Invalid server response (${res.status})`, res.status);
  }

  return data as T;
}
