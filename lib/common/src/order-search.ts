import { parseOrderNumberSearch } from "./order-label";
import { escapeIlike, quotePostgrestValue, uuidPrefixOrClause } from "./postgrest";

/** A full uuid, any case. The API's lib/param.ts re-exports it (#909 review). */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_HEX_RE = /^#?([0-9a-f]{8})$/i;

/**
 * The PostgREST `.or(...)` filter for an order search, used by the admin orders list and its CSV export (#909):
 * customer name or phone (ILIKE, input escaped and quoted), the running number ("1001" or "#1001", #715), a full id,
 * or the old 8-character short code as an id range.
 */
export function buildOrderSearchOrFilter(rawSearch: string): string {
  const trimmed = rawSearch.trim();
  const term = quotePostgrestValue(`%${escapeIlike(trimmed)}%`);
  const clauses = [`customer_name.ilike.${term}`, `customer_phone.ilike.${term}`];
  const bare = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  const number = parseOrderNumberSearch(trimmed);
  if (number !== null) clauses.push(`order_number.eq.${number}`);
  if (UUID_RE.test(bare)) {
    clauses.push(`id.eq.${bare.toLowerCase()}`);
  } else {
    const m = SHORT_HEX_RE.exec(trimmed);
    if (m) clauses.push(uuidPrefixOrClause("id", m[1]));
  }
  return clauses.join(",");
}
