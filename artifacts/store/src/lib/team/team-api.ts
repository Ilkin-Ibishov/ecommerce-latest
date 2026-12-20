import type {
  AssignStoreRoleResult, RoleTemplate, StoreRole, StoreRoleCreated, StoreRoleSaveResult, TeamMemberRenamed,
  UserCreateResult, UserRoleChangeResult,
} from "@workspace/api-client-react";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

/**
 * #542 (docs/design-notes/rbac-v1.md §13.2, §13.3): the Team screens' calls. Shapes come from the API contract
 * (lib/api-spec/openapi.yaml) through the generated types. A refused call returns the body ({ error, missing,
 * members, … }) so the screen can name the members or the missing keys (S15, S45).
 */
export interface TeamRefusal {
  status: number;
  error: string;
  missing?: { key: string; requires: string }[];
  members?: { id: string; full_name: string | null }[];
  retry_after_s?: number;
}

export type TeamResult<T> = { ok: true; data: T } | { ok: false; refusal: TeamRefusal };

async function call<T>(path: string, method = "GET", body?: unknown): Promise<TeamResult<T>> {
  let res: Response;
  try {
    res = await adminFetch(apiUrl(path), {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, refusal: { status: 0, error: "network" } };
  }
  const data: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (res.ok) return { ok: true, data: data as T };
  const obj = (data && typeof data === "object" ? data : {}) as Partial<TeamRefusal>;
  return {
    ok: false,
    refusal: {
      status: res.status,
      error: typeof obj.error === "string" ? obj.error : "unknown",
      ...(Array.isArray(obj.missing) ? { missing: obj.missing } : {}),
      ...(Array.isArray(obj.members) ? { members: obj.members } : {}),
      ...(typeof obj.retry_after_s === "number" ? { retry_after_s: obj.retry_after_s } : {}),
    },
  };
}

const id = (value: string) => encodeURIComponent(value);

export const listStoreRoles = () => call<StoreRole[]>("/admin/roles");
export const listRoleTemplates = () => call<RoleTemplate[]>("/admin/role-templates");

export const createStoreRole = (body: { name: string; template_key?: string; source_role_id?: string }) =>
  call<StoreRoleCreated>("/admin/roles", "POST", body);
export const saveStoreRole = (roleId: string, body: { name: string; description?: string | null; permissions: string[] }) =>
  call<StoreRoleSaveResult>(`/admin/roles/${id(roleId)}`, "PUT", body);
export const deleteStoreRole = (roleId: string) => call<void>(`/admin/roles/${id(roleId)}`, "DELETE");

export const assignStoreRole = (userId: string, storeRoleId: string) =>
  call<AssignStoreRoleResult>(`/admin/users/${id(userId)}/store-role`, "PUT", { store_role_id: storeRoleId });
export const changeMemberRole = (userId: string, body: { role: "customer" | "staff" | "courier"; store_role_id?: string }) =>
  call<UserRoleChangeResult>(`/admin/users/${id(userId)}/role`, "PATCH", body);
export const renameMember = (userId: string, fullName: string) =>
  call<TeamMemberRenamed>(`/admin/users/${id(userId)}`, "PATCH", { full_name: fullName });
export const resendInvite = (userId: string) => call<{ invite_status: string }>(`/admin/users/${id(userId)}/resend-invite`, "POST");
export const addMember = (body: { phone: string; full_name: string | null; role: "staff" | "courier"; store_role_id?: string }) =>
  call<UserCreateResult>("/admin/users", "POST", body);
