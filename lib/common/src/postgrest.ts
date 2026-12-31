/**
 * Escape SQL LIKE/ILIKE wildcards (`\`, `%`, `_`) so user search input
 * matches literally instead of acting as a wildcard.
 */
export function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Quote a value for PostgREST `.or(...)` filter strings so commas,
 * parentheses, quotes, and dots in user input cannot break filter syntax.
 */
export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Postgres has no LIKE for uuid, so an id that starts with 8 hex digits (an order's short code) is an inclusive range.
 * `hex` must already match /^[0-9a-f]{8}$/i; the bounds are lower-case.
 */
export function uuidPrefixRange(hex: string): { from: string; to: string } {
  const h = hex.toLowerCase();
  return { from: `${h}-0000-0000-0000-000000000000`, to: `${h}-ffff-ffff-ffff-ffffffffffff` };
}

/** The same range as a PostgREST `.or(...)` clause on `column`. */
export function uuidPrefixOrClause(column: string, hex: string): string {
  const { from, to } = uuidPrefixRange(hex);
  return `and(${column}.gte.${from},${column}.lte.${to})`;
}
