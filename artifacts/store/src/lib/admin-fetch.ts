import { ADMIN_UNAUTHORIZED_EVENT, ApiError, apiRequest, apiRequestJson } from "@/lib/api-client";

/** Admin-session wrappers over `lib/api-client.ts` (the one API client). */
import { ADMIN_DATA_CHANGED_EVENT } from "@/lib/admin-data-event";

export { ADMIN_UNAUTHORIZED_EVENT };
export { ApiError as AdminApiError };

function announceWrite(method: string | undefined): void {
  if (!method || /^(get|head)$/i.test(method) || typeof window === "undefined") return;
  window.dispatchEvent(new Event(ADMIN_DATA_CHANGED_EVENT));
}

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const res = await apiRequest(input, { ...init, auth: "admin" });
  if (res?.ok) announceWrite(init.method);
  return res;
}

export async function adminJson<T = unknown>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const data = await apiRequestJson<T>(input, { ...init, auth: "admin" });
  announceWrite(init?.method);
  return data;
}
