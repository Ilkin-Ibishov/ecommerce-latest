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
