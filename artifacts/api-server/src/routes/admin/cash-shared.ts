import type { Request, Response } from "express";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, sendDbError } from "../../lib/db-error";
import type { Permission } from "@workspace/common";
import { can } from "../../middlewares/requireTeam";

// S7 cash box and courier hand-over routes (docs/archive/design-notes/s7-till-close.md §4). The database functions check
// the role and the rules (ST120–ST144); these helpers only call them, record the audit line and send the answer.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function idParam(req: Request, res: Response): string | null {
  const id = String(req.params.id);
  if (!UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return null;
  }
  return id;
}

export function limitOf(req: Request): number {
  const n = Number(req.query.limit);
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 50;
}

export interface CashAudit {
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
}

/**
 * Calls an S7 function with the session user, writes the audit line on success and sends the result.
 * `shape` trims the answer for the caller (a seller never gets a courier's debt, rules §6).
 */
export async function runCashRpc(
  req: Request, res: Response, fn: string, params: Record<string, unknown>, audit: CashAudit | null, status = 200,
  shape: (data: unknown) => unknown = (d) => d,
): Promise<void> {
  const { data, error } = await callAdminRpc(req.admin!, fn, { ...params, p_session_user: req.user!.id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (audit) {
    const rec = (data ?? {}) as { id?: unknown };
    const entityId = audit.entityId ?? (typeof rec.id === "string" ? rec.id : undefined);
    writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: audit.action, entityType: audit.entityType, entityId, details: audit.details ?? {} });
  }
  res.status(status).json(shape(data ?? {}));
}

/**
 * Rules §6: without money.view nobody sees a courier's debt, the store's running cash totals or the breakdown of a
 * period (#538 §4.3, §9.2). Returns a `shape` for runCashRpc that drops `keys` from the answer unless the caller holds
 * `permission` (the owner holds every key).
 */
export function hideWithout(req: Request, permission: Permission, keys: readonly string[]): (data: unknown) => unknown {
  const sees = can(req, permission);
  return (data) => {
    if (sees || data === null || typeof data !== "object" || Array.isArray(data)) return data;
    const hidden = new Set(keys);
    return Object.fromEntries(Object.entries(data as Record<string, unknown>).filter(([k]) => !hidden.has(k)));
  };
}
