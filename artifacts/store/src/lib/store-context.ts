import { DEFAULT_STORE_ID } from "@workspace/common";

/**
 * Which store this browser session belongs to. The id is sent as `x-store-id` on every Supabase
 * request so row-level security can filter anonymous reads (design note multi-tenancy-t2 §1).
 * Signed-in users are scoped by their own `users.store_id`; the header cannot widen that.
 *
 * Platform and local hosts keep the single-store behaviour: they use VITE_STORE_ID, or the first
 * store when it is unset. Store subdomains set the id from `/public/store-by-host`.
 */
export { DEFAULT_STORE_ID };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let currentStoreId: string =
  (import.meta.env?.VITE_STORE_ID as string | undefined)?.trim() || DEFAULT_STORE_ID;

export function getStoreId(): string {
  return currentStoreId;
}

/** Ignores anything that is not a UUID, so a bad API answer cannot produce a malformed header. */
export function setStoreId(id: unknown): void {
  if (typeof id === "string" && UUID.test(id)) currentStoreId = id.toLowerCase();
}

let canonicalOrigin: string | null = null;

/** The store's main address for canonical links, when the host told us one; null means this page's own origin. */
export function getCanonicalOrigin(): string | null {
  return canonicalOrigin;
}

/** Accepts only a plain https origin, so a bad API answer cannot point canonical links elsewhere. */
export function setCanonicalOrigin(origin: unknown): void {
  if (typeof origin === "string" && /^https:\/\/[a-z0-9.-]+$/i.test(origin)) canonicalOrigin = origin.toLowerCase();
}

/** `fetch` that adds the store header. Passed to the Supabase client. */
export const storeFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set("x-store-id", currentStoreId);
  return fetch(input, { ...init, headers });
};
