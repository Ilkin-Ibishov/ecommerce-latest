import { getAdminSupabase } from "./supabase";

/**
 * #542 (docs/design-notes/rbac-v1.md §4, §5.1, §13.2): reads of the global role catalog. `permissions`,
 * `role_templates` and `role_template_permissions` have no store_id (every store reads the same catalog keys and 7
 * templates, D1), so the store-scoped handle refuses them; they are read-only for every role and hold no store data.
 */

type DbFailure = { message: string; code?: string };

export type CatalogEntry = {
  key: string;
  module: string;
  kind: string;
  requires: string | null;
  sort_order: number;
  label_key: string;
};

export type TemplateEntry = { key: string; label_key: string; description_key: string | null; permissions: string[] };

/** The catalog keys in catalog order (GET /admin/permissions). */
export async function readPermissionCatalog(storeId: string): Promise<{ data: CatalogEntry[]; error: DbFailure | null }> {
  const { data, error } = await getAdminSupabase(storeId)
    .from("permissions")
    .select("key, module, kind, requires, sort_order, label_key")
    .order("sort_order", { ascending: true });
  return { data: data ?? [], error };
}

/** The templates in their order, each with its keys in catalog order (GET /admin/role-templates). */
export async function readRoleTemplates(storeId: string): Promise<{ data: TemplateEntry[]; error: DbFailure | null }> {
  const client = getAdminSupabase(storeId);
  const [templates, links, catalog] = await Promise.all([
    client.from("role_templates").select("key, label_key, description_key, sort_order").order("sort_order", { ascending: true }),
    client.from("role_template_permissions").select("template_key, permission_key"),
    client.from("permissions").select("key, sort_order"),
  ]);
  const error = templates.error ?? links.error ?? catalog.error;
  if (error) return { data: [], error };
  const order = new Map((catalog.data ?? []).map((p) => [p.key, p.sort_order]));
  const byTemplate = new Map<string, string[]>();
  for (const l of links.data ?? []) {
    const keys = byTemplate.get(l.template_key) ?? [];
    keys.push(l.permission_key);
    byTemplate.set(l.template_key, keys);
  }
  return {
    data: (templates.data ?? []).map((t) => ({
      key: t.key,
      label_key: t.label_key,
      description_key: t.description_key,
      permissions: (byTemplate.get(t.key) ?? []).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    })),
    error: null,
  };
}

