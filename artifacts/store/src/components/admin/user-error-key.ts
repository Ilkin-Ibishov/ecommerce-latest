import type { MessageKey } from "@/lib/i18n/messages";

// The /admin/users and /admin/roles routes answer with an error code; the screen owns the words. An unknown code
// falls back to the generic message. Typed keys, so a missing dictionary entry fails typecheck.
const KEYS: Record<string, MessageKey> = {
  invalid_search: "Admin.Users.error.invalid_search",
  invalid_phone: "Admin.Users.error.invalid_phone",
  phone_reserved: "Admin.Users.error.phone_reserved",
  phone_ambiguous: "Admin.Users.error.phone_ambiguous",
  already_staff: "Admin.Users.error.already_staff",
  auth_create_failed: "Admin.Users.error.auth_create_failed",
  cannot_demote_self: "Admin.Users.error.cannot_demote_self",
  cannot_demote_admin: "Admin.Users.error.cannot_demote_admin",
  not_found: "Admin.Users.error.not_found",
  last_admin: "Admin.Users.error.last_admin",
  store_has_owner: "Admin.Users.error.store_has_owner",
  invite_rate_limited: "Admin.Users.error.invite_rate_limited",
  messaging_unavailable: "Admin.Users.error.messaging_unavailable",
  // #542 (rbac-v1.md §13.4): the team and role screens.
  plan_limit_reached: "Admin.Users.error.plan_limit_reached",
  missing_permission: "Admin.Users.error.missing_permission",
  owner_only: "Admin.Users.error.owner_only",
  forbidden: "Admin.Users.error.forbidden",
  feature_off: "Admin.Users.error.feature_off",
  role_limit_reached: "Admin.Users.error.role_limit_reached",
  role_name_taken: "Admin.Users.error.role_name_taken",
  role_is_default: "Admin.Users.error.role_is_default",
  role_in_use: "Admin.Users.error.role_in_use",
  target_not_staff: "Admin.Users.error.target_not_staff",
  courier_has_open_work: "Admin.Users.error.courier_has_open_work",
  till_open: "Admin.Users.error.till_open",
  unknown_permission: "Admin.Users.error.unknown_permission",
  invalid_permission_set: "Admin.Users.error.invalid_permission_set",
  invalid_role: "Admin.Users.error.invalid_role",
  invalid_source: "Admin.Users.error.invalid_source",
  invalid_input: "Admin.Users.error.invalid_input",
  cannot_change_own_role: "Admin.Users.error.cannot_change_own_role",
  target_stronger_than_actor: "Admin.Users.error.target_stronger_than_actor",
  cannot_assign_stronger_role: "Admin.Users.error.cannot_assign_stronger_role",
  target_manages_employees: "Admin.Users.error.target_manages_employees",
  network: "Admin.Users.error.network",
};

export function userErrorKey(code: unknown): MessageKey {
  return (typeof code === "string" && KEYS[code]) || "Admin.Common.error";
}
