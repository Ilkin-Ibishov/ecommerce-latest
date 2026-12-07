import { ADMIN_UNAUTHORIZED_EVENT, ApiError, apiFetch, apiJson } from "@/lib/api-client";

/** Admin-session wrappers over `lib/api-client.ts` (the one API client). */
export { ADMIN_UNAUTHORIZED_EVENT };
export { ApiError as AdminApiError };

export function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  return apiFetch(input, { ...init, auth: "admin" });
}

export function adminJson<T = unknown>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  return apiJson<T>(input, { ...init, auth: "admin" });
}
