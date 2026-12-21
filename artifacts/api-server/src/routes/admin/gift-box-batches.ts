import { Router, type Request, type Response } from "express";
import { BreakGiftBoxesBody, ConfirmAssemblyBody, DamageAssemblyPartBody, PlanAssemblyBatchBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";

// S13 gift boxes (spec AC 3-9): batches and breaking. The database functions check roles again (ST139), lock the
// rows and do every stock movement; these routes only validate, call and audit.
const router = Router();

type Rpc = { data: unknown; error: unknown };

/** ST132 carries the most boxes possible and the short parts in DETAIL (JSON); the plan screen shows both. */
function shortParts(error: unknown): { max_boxes: number; short: unknown[] } | null {
  if (!isStErrorCode(error, "ST132")) return null;
  const details = (error as { details?: unknown }).details;
  try {
    const parsed = typeof details === "string" ? (JSON.parse(details) as { max_boxes?: unknown; short?: unknown }) : {};
    return { max_boxes: Number(parsed.max_boxes ?? 0), short: Array.isArray(parsed.short) ? parsed.short : [] };
  } catch {
    return { max_boxes: 0, short: [] };
  }
}

function answer(req: Request, res: Response, result: Rpc, action: string, entityId: string, details: Record<string, unknown>, status = 200): void {
  if (result.error) {
    if (isStErrorCode(result.error, "ST016")) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const short = shortParts(result.error);
    if (short) {
      res.status(409).json({ error: "parts_short", code: "ST132", ...short });
      return;
    }
    sendDbError(req, res, result.error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action, entityType: "assembly_batch", entityId, details });
  res.status(status).json(result.data ?? {});
}

router.post("/admin/gift-boxes/:id/batches", requireTeam, guard("POST /admin/gift-boxes/:id/batches"), async (req: Request, res: Response): Promise<void> => {
  const parsed = PlanAssemblyBatchBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const b = parsed.data;
  const result = await callAdminRpc(req.admin!, "plan_assembly_batch", {
    p_box_product_id: param(req, "id"), p_planned: b.planned, p_ready_by: b.ready_by ?? null,
    p_assignee_id: b.assignee_id ?? null, p_note: b.note ?? null, p_actor_id: req.user!.id,
  });
  const id = (result.data as { id?: string } | null)?.id ?? param(req, "id");
  answer(req, res, result, "plan_assembly_batch", id, b, 201);
});

router.post("/admin/assembly-batches/:id/confirm", requireTeam, guard("POST /admin/assembly-batches/:id/confirm"), async (req: Request, res: Response): Promise<void> => {
  const parsed = ConfirmAssemblyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const id = param(req, "id");
  const result = await callAdminRpc(req.admin!, "confirm_assembly", {
    p_batch_id: id, p_boxes: parsed.data.boxes, p_idempotency_key: parsed.data.idempotency_key, p_actor_id: req.user!.id,
  });
  // Cost needs money.view (rules §5, #538 §9.2): otherwise the confirm answer drops it.
  if (!result.error && !can(req, "money.view") && result.data && typeof result.data === "object") {
    const rest = { ...(result.data as Record<string, unknown>) };
    delete rest.unit_cost;
    result.data = rest;
  }
  answer(req, res, result, "confirm_assembly", id, parsed.data);
});

router.post("/admin/assembly-batches/:id/damage", requireTeam, guard("POST /admin/assembly-batches/:id/damage"), async (req: Request, res: Response): Promise<void> => {
  const parsed = DamageAssemblyPartBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const id = param(req, "id");
  const result = await callAdminRpc(req.admin!, "damage_assembly_part", {
    p_batch_id: id, p_variant_id: parsed.data.variant_id, p_quantity: parsed.data.quantity,
    p_note: parsed.data.note ?? null, p_actor_id: req.user!.id,
  });
  answer(req, res, result, "damage_assembly_part", id, parsed.data);
});

for (const [path, cancel] of [["close", false], ["cancel", true]] as const) {
  router.post(`/admin/assembly-batches/:id/${path}`, requireTeam, guard(`POST /admin/assembly-batches/:id/${path}`), async (req: Request, res: Response): Promise<void> => {
    const id = param(req, "id");
    const result = await callAdminRpc(req.admin!, "end_assembly_batch", { p_batch_id: id, p_cancel: cancel, p_actor_id: req.user!.id });
    answer(req, res, result, cancel ? "cancel_assembly_batch" : "close_assembly_batch", id, {});
  });
}

router.post("/admin/gift-boxes/:id/break", requireTeam, guard("POST /admin/gift-boxes/:id/break"), async (req: Request, res: Response): Promise<void> => {
  const parsed = BreakGiftBoxesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const id = param(req, "id");
  const result = await callAdminRpc(req.admin!, "break_gift_boxes", {
    p_box_product_id: id, p_boxes: parsed.data.boxes, p_note: parsed.data.note ?? null, p_actor_id: req.user!.id,
  });
  const breakId = (result.data as { id?: string } | null)?.id ?? id;
  answer(req, res, result, "break_gift_boxes", breakId, parsed.data);
});

export default router;
