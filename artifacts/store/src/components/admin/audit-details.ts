/**
 * Reads an audit line's `changes` JSON for the "Kim nə etdi" page (#651, #652).
 *
 * New lines carry `label` (the target's name when the line was written), `changes: { field: [old, new] }`, names of
 * people (`courier_name` next to `courier_id`) and other context keys. Older lines and the database functions use
 * pairs instead (`old_status` + `status`, `old_fee` + `new_fee`, `old_role_name` + `new_role_name`); those are read
 * as the same old → new rows, so every line shows the same way.
 */
export interface AuditChangeRow {
  key: string;
  /** Present for an old → new row. */
  before?: unknown;
  after?: unknown;
  /** Present for a plain context value. */
  value?: unknown;
  isChange: boolean;
}

export interface AuditDetails {
  label: string | null;
  rows: AuditChangeRow[];
}

const DELETE_ACTION = /^(delete_|bulk_delete_)/;

/** True when the line records that its target was removed, so the page must not link to it. */
export function isAuditDeleteAction(action: string): boolean {
  return DELETE_ACTION.test(action);
}

/** "#2C83C2CB" for an order line that was written before names were saved. */
export function fallbackAuditLabel(entity: string | null, entityId: string | null): string | null {
  if ((entity === "order" || entity === "orders") && entityId) return `#${entityId.slice(0, 8).toUpperCase()}`;
  return null;
}

function isIdKey(key: string): boolean {
  return key === "id" || key === "ids" || key.endsWith("_id") || key.endsWith("_ids");
}

function isPair(v: unknown): v is [unknown, unknown] {
  return Array.isArray(v) && v.length === 2;
}

export function readAuditDetails(raw: unknown): AuditDetails {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { label: null, rows: [] };
  const src = raw as Record<string, unknown>;
  const label = typeof src.label === "string" && src.label ? src.label : null;
  const rows: AuditChangeRow[] = [];
  const used = new Set<string>(["label", "label_backfilled", "changes"]);

  if (src.changes && typeof src.changes === "object" && !Array.isArray(src.changes)) {
    for (const [key, v] of Object.entries(src.changes as Record<string, unknown>)) {
      if (isPair(v)) rows.push({ key, before: v[0], after: v[1], isChange: true });
      else rows.push({ key, value: v, isChange: false });
    }
  }

  // Legacy pairs: old + new (one value), old_x + x, or old_x + new_x.
  if ("old" in src && "new" in src) {
    rows.push({ key: "value", before: src.old, after: src.new, isChange: true });
    used.add("old");
    used.add("new");
  }
  for (const key of Object.keys(src)) {
    if (!key.startsWith("old_")) continue;
    const base = key.slice(4);
    const newKey = `new_${base}` in src ? `new_${base}` : base in src ? base : null;
    if (!newKey) continue;
    rows.push({ key: base, before: src[key], after: src[newKey], isChange: true });
    used.add(key);
    used.add(newKey);
  }

  // A person's name stands in for their id: courier_name replaces courier_id.
  for (const key of Object.keys(src)) {
    if (key.endsWith("_name") && typeof src[key] === "string") {
      const idKey = key === "from_name" || key === "to_name" ? key.slice(0, -5) : `${key.slice(0, -5)}_id`;
      if (idKey in src) used.add(idKey);
    }
  }
  // A pair shown by its names (role_name: Satıcı → Kassir) hides the id pair beside it (role_id).
  const namedPairs = new Set(rows.filter((r) => r.isChange && r.key.endsWith("_name")).map((r) => `${r.key.slice(0, -5)}_id`));
  const visible = rows.filter((r) => !(r.isChange && namedPairs.has(r.key)));

  for (const [key, value] of Object.entries(src)) {
    if (used.has(key)) continue;
    visible.push({ key, value, isChange: false });
  }
  // A bare id (source_id, receipt_id, ids) means nothing to an owner; the line's own link already names the target.
  // A pair whose two sides are the same (Satıcı → Satıcı) says nothing changed, so it is left out.
  const same = (r: AuditChangeRow) => r.isChange && JSON.stringify(r.before) === JSON.stringify(r.after);
  return { label, rows: visible.filter((r) => !isIdKey(r.key) && !same(r)) };
}
