import { reportReactError } from "@/lib/sentry";

/**
 * Errors of reads made straight from the browser with the Supabase client. PostgREST's own text (for example
 * "Cannot coerce the result to a single JSON object") names the backend and the query, so it goes to Sentry and
 * never onto the screen (tenant isolation test 2026-12-19, D1).
 */

/** True when `.single()` found no row. Under RLS another store's row looks the same, so both read as "not found". */
export function isNoRowError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: unknown }).code === "PGRST116");
}

/** Reports a failed read and returns the text the page may show: always `fallback`, never the database's message. */
export function readErrorText(err: unknown, fallback: string): string {
  reportReactError(err instanceof Error ? err : new Error(describe(err)));
  return fallback;
}

function describe(err: unknown): string {
  if (err && typeof err === "object") {
    const { code, message } = err as { code?: unknown; message?: unknown };
    return `Supabase read failed${typeof code === "string" ? ` (${code})` : ""}: ${typeof message === "string" ? message : "unknown"}`;
  }
  return `Supabase read failed: ${String(err)}`;
}
