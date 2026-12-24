import type { CounterLookupItem, CounterLookupRequest, CounterLookupResult } from "@workspace/api-client-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

export type LookupAnswer = { matched_by: string; items: CounterLookupItem[] };

/**
 * The one product search of the admin (rules §5): an exact barcode, else a part of a SKU or a name (`matched_by` says
 * which), or every variant of one product. Throws when the request failed, which is not "nothing found".
 * The text travels in the body: the browser asks the API's permission (CORS) once per address, so with the text in the
 * address it would ask again before every search.
 */
export async function lookupProducts(query: CounterLookupRequest): Promise<LookupAnswer> {
  const res = await adminJson<CounterLookupResult>(apiUrl("/admin/counter/lookup"), { method: "POST", body: JSON.stringify(query) });
  return { matched_by: res?.matched_by ?? "search", items: res?.items ?? [] };
}
