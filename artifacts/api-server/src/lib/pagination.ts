import { z } from "zod";

/**
 * Shared pagination query schema for admin list endpoints (API-001).
 * Clamps `limit` to 1..200 (default 50) and `offset` >= 0 (default 0).
 */
export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export function parsePaginationQuery(query: Record<string, unknown>):
  | { ok: true; data: PaginationQuery }
  | { ok: false; error: string } {
  const raw: Record<string, unknown> = {};
  for (const key of ["limit", "offset", "q"] as const) {
    const v = query[key];
    if (typeof v === "string" && v.trim() !== "") {
      raw[key] = v.trim();
    } else if (typeof v === "number") {
      raw[key] = v;
    }
  }
  const parsed = PaginationQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid pagination parameters" };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Parse an optional positive integer query parameter (e.g. `days`, `hours`),
 * returning `defaultValue` when omitted/empty or an error message when invalid.
 */
export function parsePositiveIntParam(
  raw: unknown,
  defaultValue: number,
  name: string,
  opts?: { max?: number },
): { ok: true; value: number } | { ok: false; error: string } {
  if (raw === undefined || raw === "") {
    return { ok: true, value: defaultValue };
  }
  if (Array.isArray(raw) || typeof raw !== "string" || !/^[1-9]\d*$/.test(raw.trim())) {
    return { ok: false, error: `${name} must be a positive integer` };
  }
  const value = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { ok: false, error: `${name} must be a positive integer` };
  }
  if (opts?.max !== undefined && value > opts.max) {
    return { ok: false, error: `${name} must be <= ${opts.max}` };
  }
  return { ok: true, value };
}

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
 * Page through a Supabase query in chunks (default 1000, matching PostgREST
 * `max_rows`) until a short page is returned, avoiding silent truncation.
 */
export async function fetchAllPaged<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
): Promise<{ data: T[]; error: unknown }> {
  const all: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) return { data: [], error };
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return { data: all, error: null };
}
