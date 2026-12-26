import { accessFromSession, legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

export type AccessLoad =
  | { kind: "ok"; access: AdminAccess }
  /** 403: signed in but no longer on this store's team (e.g. now a courier or a customer). */
  | { kind: "not_team" }
  | { kind: "error" };

export type MeFetchResult = AccessLoad | { kind: "not_found" };

/**
 * Fetches GET /admin/me without requiring users.role up front, so auth verification can run
 * /admin/me and selectUserRole in parallel.
 */
export async function fetchAdminMe(): Promise<MeFetchResult> {
  let res: Response;
  try {
    res = await adminFetch(apiUrl("/admin/me"));
  } catch {
    return { kind: "error" };
  }
  if (res.status === 404) return { kind: "not_found" };
  if (res.status === 403) return { kind: "not_team" };
  if (!res.ok) return { kind: "error" };
  const access = accessFromSession(await res.json().catch(() => null));
  return access ? { kind: "ok", access } : { kind: "error" };
}

/**
 * #541 (rbac-v1.md §9.5, §13.1): the team member's access from GET /admin/me. An API that does not have the route
 * yet answers 404: the access is then derived from users.role, which keeps today's panel (legacy).
 */
export async function loadAdminAccess(role: "admin" | "staff"): Promise<AccessLoad> {
  const res = await fetchAdminMe();
  return res.kind === "not_found" ? { kind: "ok", access: legacyAccess(role) } : res;
}
