/**
 * Before/after values for the "Kim nə etdi" log (#651). An audit entry keeps only what changed, as
 * `changes: { field: [old, new] }`, so the owner reads "Qiymət: 45 → 39" instead of a whole form.
 */
export type AuditChanges = Record<string, [unknown, unknown]>;

/** Stable JSON for comparing nested values (object key order does not count as a change). */
function stable(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    // A numeric column comes back from PostgREST as a string ("45.00"); compare it as a number.
    if (typeof value === "string" && value.trim() !== "" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      return JSON.stringify(Number(value));
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`).join(",")}}`;
}

/** True when the two values are the same for the log (numbers and numeric strings compare by value). */
export function sameAuditValue(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

/**
 * The fields of `after` whose value differs from `before`, as `{ field: [old, new] }`. Only keys present in `after`
 * are compared (a partial update leaves the other fields alone); pass `keys` to limit the comparison further.
 * An unchanged field is left out, so an empty object means nothing changed.
 */
export function auditDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
  keys?: readonly string[],
): AuditChanges {
  const out: AuditChanges = {};
  for (const key of keys ?? Object.keys(after)) {
    if (!(key in after)) continue;
    const oldValue = before?.[key] ?? null;
    const newValue = after[key] ?? null;
    if (!sameAuditValue(oldValue, newValue)) out[key] = [oldValue, newValue];
  }
  return out;
}
