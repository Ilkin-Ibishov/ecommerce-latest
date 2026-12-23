import type { DbHandle } from "./store-db";

/**
 * #652: the readable name of a row (product title, supplier name, receipt number…) in the request's store, read by a
 * delete route before it deletes so the log line keeps it. For any other write the database adds the name itself
 * (trigger audit_log_fill_labels). Never fails the request: a failed read gives null and the line has no name.
 */
export async function auditLabel(admin: DbHandle, entityType: string, entityId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.rpc("audit_entity_label", { p_entity: entityType, p_id: entityId });
    if (error || typeof data !== "string" || data === "") return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Reads the "before" state for a log line (#651). The log must never fail the owner's action, so a failed read gives
 * null and the line is written without old values.
 */
export async function auditRead<T>(read: () => PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
  try {
    const { data, error } = await read();
    return error ? null : (data ?? null);
  } catch {
    return null;
  }
}
