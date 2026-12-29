import { ADMIN_UNAUTHORIZED_EVENT, ApiError, apiRequest, apiRequestJson } from "@/lib/api-client";

/** Admin-session wrappers over `lib/api-client.ts` (the one API client). */
import { ADMIN_DATA_CHANGED_EVENT } from "@/lib/admin-data-event";

export { ADMIN_UNAUTHORIZED_EVENT };
export { ApiError as AdminApiError };

/** POSTs that only read (a barcode scan, a preview): not writes, so cached admin reads stay. */
const READ_ONLY_POSTS = [
  "/admin/counter/lookup",
  "/admin/returns/preview",
  "/admin/location-link",
  "/admin/barcodes/labels",
];

function announceWrite(input: RequestInfo | URL, method: string | undefined): void {
  if (!method || /^(get|head)$/i.test(method) || typeof window === "undefined") return;
  const path = (typeof input === "string" ? input : "url" in input ? input.url : input.href).split("?")[0];
  if (/^post$/i.test(method) && READ_ONLY_POSTS.some((p) => path.endsWith(p))) return;
  window.dispatchEvent(new Event(ADMIN_DATA_CHANGED_EVENT));
}

// A failed write is announced too: the server may have saved before the answer was lost, or refused because the
// screen is out of date.
export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  try {
    return await apiRequest(input, { ...init, auth: "admin" });
  } finally {
    announceWrite(input, init.method);
  }
}

export async function adminJson<T = unknown>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  try {
    return await apiRequestJson<T>(input, { ...init, auth: "admin" });
  } finally {
    announceWrite(input, init?.method);
  }
}
