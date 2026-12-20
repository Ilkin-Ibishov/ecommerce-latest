import { config } from "./config";

/**
 * #538 (docs/design-notes/rbac-v1.md §14.3, S39): the role editor flag. RBAC_ROLE_EDITOR is `off` (the default, also
 * when unset or empty), `all`, or a comma-separated list of store ids. It turns on only the role editor (create, edit
 * and delete store roles); permission checks are always on. Not kept in store_settings, which the owner can write.
 */
export function roleEditorEnabled(storeId: string | undefined, raw: string = config.rbacRoleEditor): boolean {
  const value = raw.trim();
  if (value === "" || value.toLowerCase() === "off") return false;
  if (value.toLowerCase() === "all") return true;
  if (!storeId) return false;
  const wanted = storeId.toLowerCase();
  return value.split(",").some((id) => id.trim().toLowerCase() === wanted);
}
