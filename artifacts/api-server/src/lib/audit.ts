import type { Request } from "express";
import type { DbHandle } from "./store-db";
import type { Database, Json } from "@workspace/supabase-types";
import { reportRequestError } from "./observability";
import { callAdminRpc } from "./db-error";

/**
 * Input payload for a single audit-log entry.
 *
 * Design §9 (R10). This is the single API that replaces the three inline
 * audit-write styles currently scattered across the route files.
 */
export interface AuditInput {
  /** Service-role Supabase client used to perform the insert. */
  admin: DbHandle;
  /** The originating request — used only to log write failures via `req.log`. */
  req: Request;
  /** Acting user's id; null for an action by Satio support, who is not a member of the store (#653). */
  actorId: string | null;
  /** Action verb, e.g. "create_product", "update_order_status". */
  action: string;
  /** Logical entity type, e.g. "product", "order", "user". */
  entityType: string;
  /** Affected entity id, or null for bulk/global actions. */
  entityId?: string | null;
  /** Arbitrary change details persisted as JSONB. */
  details?: Record<string, unknown> | null;
}

/** Wait before the one retry of a failed audit insert. */
const AUDIT_RETRY_MS = 250;

/**
 * Fire-and-forget audit-log writer (R10.1, R10.3).
 *
 * Inserts a row into the `audit_log` table and returns immediately — the
 * insert is NOT awaited in the caller's critical path, so a slow or failing
 * audit write can never block or fail the originating request. A failure is
 * retried once, then logged via `req.log.error` and reported to Sentry (#656).
 *
 * Column mapping (AuditInput -> audit_log columns), matching the current
 * inline writes which insert `{ actor_id, action, entity, entity_id, changes }`:
 *   - actorId    -> actor_id
 *   - action     -> action
 *   - entityType -> entity
 *   - entityId   -> entity_id   (defaults to null)
 *   - details    -> changes     (JSONB; defaults to {})
 *
 * The recorded entry is content-equivalent to today's inline writes (R10.2).
 */
export function writeAudit(input: AuditInput): void {
  // Business-step log line (who did what to which entity). Ids only, no details payload (may hold PII).
  input.req.log?.info?.(
    {
      event: "audit",
      action: input.action,
      entity: input.entityType,
      entity_id: input.entityId ?? null,
      actor_id: input.actorId,
      store_id: input.req.store?.id ?? input.req.storeId,
    },
    input.action,
  );
  // Not awaited: control returns to the caller at once. A failed insert is tried once more, then reported to
  // Sentry (#656), so a missing line is never only a server log line. Ids only in the report, no details (PII).
  const insert = () =>
    Promise.resolve(
      input.admin.from("audit_log").insert({
        actor_id: input.actorId,
        action: input.action,
        entity: input.entityType,
        entity_id: input.entityId ?? null,
        // `Record<string, unknown>` is content-equivalent to the JSONB column; cast to the generated column type.
        changes: (input.details ?? {}) as NonNullable<Json>,
      }),
    ).then(({ error }) => (error ? Promise.reject(error) : undefined));

  insert()
    .catch(() => new Promise((r) => setTimeout(r, AUDIT_RETRY_MS)).then(insert))
    .catch((err: unknown) => {
      input.req.log.error({ err, action: input.action, entity: input.entityType, entity_id: input.entityId ?? null }, "audit write failed");
      reportRequestError(input.req, err, `audit write failed: ${input.action}`);
    });
}


/** The audit line of an action that runs inside run_audited (#656 part 2). */
export interface AuditedAction {
  action: string;
  entityType: string;
  /** Defaults to the `id` the database function returns. */
  entityId?: string | null;
  details?: Record<string, unknown> | null;
}

/**
 * Calls an allow-listed money or stock function and writes its audit line in the same transaction (#656 part 2,
 * docs/archive/design-notes/audit-log-reliability.md option B): no action without its line, no line without its action.
 * Returns what the function returned, or its error unchanged.
 */
export async function runAuditedRpc(
  req: Request, fn: string, params: Record<string, unknown>, audit: AuditedAction,
): Promise<{ data: unknown; error: unknown }> {
  req.log?.info?.(
    { event: "audit", action: audit.action, entity: audit.entityType, entity_id: audit.entityId ?? null, actor_id: req.user?.id ?? null,
      store_id: req.store?.id ?? req.storeId },
    audit.action,
  );
  return callAdminRpc(req.admin!, "run_audited", {
    p_fn: fn,
    p_params: params,
    p_audit: {
      actor_id: req.user?.id ?? null,
      action: audit.action,
      entity: audit.entityType,
      entity_id: audit.entityId ?? null,
      details: audit.details ?? {},
    },
  });
}
