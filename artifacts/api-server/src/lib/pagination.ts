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
    // #909: a repeated parameter (`?limit=10&limit=20`) arrives as an array; refuse it rather than use the default.
    if (Array.isArray(v)) return { ok: false, error: "Invalid pagination parameters" };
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

/** PostgREST answers PGRST103 (HTTP 416) when `count: "exact"` meets an offset past the last row. */
export function isRangePastEnd(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "PGRST103";
}

/**
 * One counted page of a list (`select(…, { count: "exact" })`). An offset past the last row answers an empty page
 * with the real total instead of an error (#909), so a stale `?page=` after the list shrank lands the admin list on
 * its last page (useAdminList moves there by the total) rather than "Could not load". `page` runs the query for a
 * row range; it is called a second time, for one row, only to read the total. Build it on ONE fully filtered query
 * (`(from, to) => filtered.range(from, to)`): postgrest-js `.range()` overwrites offset and limit and every await
 * sends a new request, so the second call keeps every filter (store, caller, status, search) and counts only what the
 * caller may see. The total can be off by a row that changed between the two reads; it is only shown.
 */
export async function countedRange<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>,
  offset: number,
  limit: number,
): Promise<{ data: T[]; count: number; error: unknown }> {
  const first = await page(offset, offset + limit - 1);
  if (!isRangePastEnd(first.error)) return { data: first.data ?? [], count: first.count ?? 0, error: first.error };
  const total = await page(0, 0);
  return { data: [], count: total.count ?? 0, error: total.error };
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

/** ILIKE escaping and PostgREST quoting live in @workspace/common; re-exported so route imports stay put. */
export { escapeIlike, quotePostgrestValue } from "@workspace/common";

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
