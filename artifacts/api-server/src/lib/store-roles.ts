import type { Request, Response, NextFunction } from "express";
import { PERMISSIONS } from "@workspace/common";
import type { StoreDb } from "./store-db";
import { extractDbErrorCode, mapDbError, sendDbError } from "./db-error";
import { roleEditorEnabled } from "./rbac-flags";

/**
 * #542 (docs/design-notes/rbac-v1.md §13.2, §14.3): helpers for the store role routes in routes/admin/roles.ts.
 */

type DbFailure = { message: string; code?: string; details?: string | null };

export type RoleMember = { id: string; full_name: string | null };

export type StoreRoleView = {
  id: string;
  name: string;
  description: string | null;
  source_template_key: string | null;
  is_default: boolean;
  permissions: string[];
  member_count: number;
  members: RoleMember[];
};

const CATALOG_INDEX = new Map<string, number>(PERMISSIONS.map((key, i) => [key, i]));
const byCatalog = (a: string, b: string) => (CATALOG_INDEX.get(a) ?? 999) - (CATALOG_INDEX.get(b) ?? 999);

/** §14.3: with the flag off the role write endpoints answer 404 feature_off; permission checks stay on. */
export function requireRoleEditor(req: Request, res: Response, next: NextFunction): void {
  if (roleEditorEnabled(req.storeId)) {
    next();
    return;
  }
  res.status(404).json({ error: "feature_off" });
}

/**
 * The store's roles with their keys (catalog order) and members (by name), the default role first, then by name.
 * `onlyDefault`: the role picker when the editor is off (§14.3) offers the default role only.
 */
export async function loadStoreRoles(
  db: StoreDb,
  opts: { onlyDefault: boolean },
): Promise<{ roles: StoreRoleView[]; error: DbFailure | null }> {
  let query = db
    .from("store_roles")
    .select("id, name, description, source_template_key, is_default")
    .order("is_default", { ascending: false })
    .order("name", { ascending: true });
  if (opts.onlyDefault) query = query.eq("is_default", true);
  const { data: rows, error } = await query;
  if (error) return { roles: [], error };
  const ids = (rows ?? []).map((r) => r.id);
  if (ids.length === 0) return { roles: [], error: null };

  const [links, people] = await Promise.all([
    db.from("store_role_permissions").select("role_id, permission_key").in("role_id", ids),
    db.from("users").select("id, full_name, store_role_id").in("store_role_id", ids),
  ]);
  if (links.error) return { roles: [], error: links.error };
  if (people.error) return { roles: [], error: people.error };

  const keys = new Map<string, string[]>();
  for (const l of links.data ?? []) keys.set(l.role_id, [...(keys.get(l.role_id) ?? []), l.permission_key]);
  const members = new Map<string, RoleMember[]>();
  for (const u of people.data ?? []) {
    if (!u.store_role_id) continue;
    members.set(u.store_role_id, [...(members.get(u.store_role_id) ?? []), { id: u.id, full_name: u.full_name }]);
  }
  const byName = (a: RoleMember, b: RoleMember) => (a.full_name ?? "").localeCompare(b.full_name ?? "") || a.id.localeCompare(b.id);

  return {
    roles: (rows ?? []).map((r) => {
      const who = (members.get(r.id) ?? []).sort(byName);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        source_template_key: r.source_template_key,
        is_default: r.is_default,
        permissions: (keys.get(r.id) ?? []).sort(byCatalog),
        member_count: who.length,
        members: who,
      };
    }),
    error: null,
  };
}

/** The JSON array the database put in an error's DETAIL (RB013 missing keys, RB015 members), or null. */
function detailArray(err: unknown): unknown[] | null {
  const details = (err as DbFailure | null)?.details;
  if (typeof details !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(details);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function missingKeys(err: unknown): Array<{ key: string; requires: string }> {
  return (detailArray(err) ?? []).flatMap((m) => {
    const r = m as { key?: unknown; requires?: unknown };
    return typeof r?.key === "string" && typeof r.requires === "string" ? [{ key: r.key, requires: r.requires }] : [];
  });
}

async function roleMembers(err: unknown, db: StoreDb, roleId: string): Promise<RoleMember[]> {
  const fromDb = (detailArray(err) ?? []).flatMap((m) => {
    const r = m as { id?: unknown; full_name?: unknown };
    return typeof r?.id === "string" ? [{ id: r.id, full_name: typeof r.full_name === "string" ? r.full_name : null }] : [];
  });
  if (fromDb.length > 0) return fromDb;
  // The DETAIL did not come through: read the members (the role still has them, it was not deleted).
  const { data } = await db.from("users").select("id, full_name").eq("store_role_id", roleId).order("full_name");
  return (data ?? []).map((u) => ({ id: u.id, full_name: u.full_name }));
}

/**
 * sendDbError for the role writes, plus the body fields of §13.2: `missing` on 422 invalid_permission_set (RB013) and
 * `members` on 409 role_in_use (RB015, S15).
 */
export async function sendRoleDbError(
  req: Request,
  res: Response,
  err: unknown,
  ctx: { roleId?: string; logMessage: string },
): Promise<void> {
  const code = extractDbErrorCode(err);
  if (code === "RB013") {
    const mapped = mapDbError(err);
    res.status(mapped.status).json({ ...mapped.body, missing: missingKeys(err) });
    return;
  }
  if (code === "RB015" && ctx.roleId) {
    const mapped = mapDbError(err);
    res.status(mapped.status).json({ ...mapped.body, members: await roleMembers(err, req.admin!, ctx.roleId) });
    return;
  }
  sendDbError(req, res, err, { logMessage: ctx.logMessage });
}
