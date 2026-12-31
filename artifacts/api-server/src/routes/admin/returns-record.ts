import { createHash } from "node:crypto";
import type { Request, Response, Router } from "express";
import type { Json } from "@workspace/supabase-types";
import {
  CreateCustomerReturnBody,
  GetCustomerReturnSourceQueryParams,
  PreviewCustomerReturnBody,
} from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { readIdempotencyKey } from "../../lib/idempotency";
import { withOrderNumber } from "../../lib/return-view";

// S11 returns, recording one: look up the sale or order, preview the refund, record the return. The owner's posts
// at once, a seller's waits for the owner (rules §5, design note s11-returns §4).
const isQepik = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

type ReturnBody = ReturnType<typeof CreateCustomerReturnBody.parse>;

// The body the database checks, with only the fields that belong to its source.
function toPayload(body: ReturnBody): { [key: string]: Json | undefined } {
  const note = body.note?.trim() || undefined;
  if (body.source === "counter_sale") {
    return {
      source: body.source,
      sale_id: body.sale_id,
      lines: body.lines.map((l) => ({ line_no: l.line_no, quantity: l.quantity, reason: l.reason })),
      ...(note ? { note } : {}),
    };
  }
  return {
    source: body.source,
    order_id: body.order_id,
    ...(body.method ? { method: body.method } : {}),
    ...(body.transfer_amount !== undefined ? { transfer_amount: body.transfer_amount } : {}),
    lines: body.lines.map((l) => ({ order_item_id: l.order_item_id, quantity: l.quantity, reason: l.reason })),
    ...(note ? { note } : {}),
  };
}

function validBody(body: ReturnBody): boolean {
  if (body.transfer_amount !== undefined && !isQepik(body.transfer_amount)) return false;
  if (body.source === "counter_sale") {
    return !!body.sale_id && body.lines.length > 0 && body.lines.every((l) => Number.isInteger(l.line_no));
  }
  return !!body.order_id && body.lines.every((l) => !!l.order_item_id && Number.isInteger(l.quantity));
}

/** Registers the routes that find a return's source, preview it and record it. */
export function registerReturnRecordRoutes(router: Router): void {
  router.get("/admin/returns/source", requireTeam, guard("GET /admin/returns/source"), async (req: Request, res: Response): Promise<void> => {
    const parsed = GetCustomerReturnSourceQueryParams.safeParse(req.query);
    const q = parsed.success ? parsed.data : undefined;
    if (!q || (q.sale_number === undefined) === (q.order_id === undefined)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    const { data, error } = await req.admin!.rpc("customer_return_source", {
      p_source: q.sale_number !== undefined ? "counter_sale" : "order",
      p_sale_number: q.sale_number ?? undefined,
      p_order_id: q.order_id ?? undefined,
    });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to load a return source" });
      return;
    }
    res.json(await withOrderNumber(req, data as Record<string, unknown> | null));
  });

  router.post("/admin/returns/preview", requireTeam, guard("POST /admin/returns/preview"), async (req: Request, res: Response): Promise<void> => {
    const parsed = PreviewCustomerReturnBody.safeParse(req.body);
    if (!parsed.success || !validBody(parsed.data)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    const { data, error } = await req.admin!.rpc("preview_customer_return", {
      p_payload: toPayload(parsed.data),
      p_actor: req.user!.id,
    });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to preview a return" });
      return;
    }
    res.json(data);
  });

  router.post("/admin/returns", requireTeam, guard("POST /admin/returns"), async (req: Request, res: Response): Promise<void> => {
    const idem = readIdempotencyKey(req);
    if (!idem.ok) {
      res.status(idem.status).json(idem.body);
      return;
    }
    if (!idem.key) {
      res.status(400).json({ error: "idempotency_key_required" });
      return;
    }
    const parsed = CreateCustomerReturnBody.safeParse(req.body);
    if (!parsed.success || !validBody(parsed.data)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    const payload = toPayload(parsed.data);
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const db = req.admin!;
    const { data, error } = await db.rpc("create_customer_return", {
      p_payload: payload,
      p_request_key: `${req.user!.id}:${idem.key}`,
      p_payload_hash: hash,
      p_actor: req.user!.id,
    });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to record a return" });
      return;
    }
    const ret = (data ?? {}) as Record<string, unknown>;
    if (ret.replayed !== true) {
      writeAudit({
        admin: db,
        req,
        actorId: req.user!.id,
        action: "create_customer_return",
        entityType: "customer_return",
        entityId: String(ret.id),
        details: { source: parsed.data.source, status: ret.status, refund_total: ret.refund_total },
      });
    }
    res.status(201).json(ret);
  });
}
