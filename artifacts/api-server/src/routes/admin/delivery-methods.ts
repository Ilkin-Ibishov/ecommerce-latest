import { Router, type Request, type Response } from "express";
import { CreateDeliveryMethodBody, UpdateDeliveryMethodBody } from "@workspace/api-zod";
import type { Json } from "@workspace/supabase-types";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { loadDeliveryMethod, loadDeliveryMethods } from "../../services/delivery-methods";

// S10 (rules §4, design note s10-delivery §4): the store's delivery methods. Sellers read them (a phone order needs
// one); only the owner adds, changes, deletes or adds the ready-made set. save_delivery_method checks the whole
// method (name, price, days, cities) in the database; orders keep their own copy, so a change never alters them.
const router = Router();

router.get("/admin/delivery-methods", requireTeam, guard("GET /admin/delivery-methods"), async (req: Request, res: Response): Promise<void> => {
  res.json(await loadDeliveryMethods(req.admin!));
});

async function save(req: Request, res: Response, id: string | null): Promise<void> {
  const parsed = (id ? UpdateDeliveryMethodBody : CreateDeliveryMethodBody).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_delivery_method" });
    return;
  }
  const db = req.admin!;
  const { data, error } = await db.rpc("save_delivery_method", {
    p_data: parsed.data as unknown as Json,
    ...(id ? { p_id: id } : {}),
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to save delivery method" });
    return;
  }
  const savedId = String(data);
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: id ? "update_delivery_method" : "create_delivery_method",
    entityType: "delivery_method",
    entityId: savedId,
    details: { name: parsed.data.name, price: parsed.data.price },
  });
  res.status(id ? 200 : 201).json(await loadDeliveryMethod(db, savedId));
}

router.post("/admin/delivery-methods", requireTeam, guard("POST /admin/delivery-methods"), (req, res) => save(req, res, null));

router.post("/admin/delivery-methods/preset", requireTeam, guard("POST /admin/delivery-methods/preset"), async (req: Request, res: Response): Promise<void> => {
  const db = req.admin!;
  const { error } = await db.rpc("add_delivery_preset");
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to add the ready-made delivery methods" });
    return;
  }
  writeAudit({ admin: db, req, actorId: req.user!.id, action: "add_delivery_preset", entityType: "delivery_method", entityId: null, details: {} });
  res.status(201).json(await loadDeliveryMethods(db));
});

router.patch("/admin/delivery-methods/:id", requireTeam, guard("PATCH /admin/delivery-methods/:id"), (req, res) => save(req, res, param(req, "id")));

router.delete("/admin/delivery-methods/:id", requireTeam, guard("DELETE /admin/delivery-methods/:id"), async (req: Request, res: Response): Promise<void> => {
  const db = req.admin!;
  const id = param(req, "id");
  const { data, error } = await db.from("delivery_methods").delete().eq("id", id).select("id, name");
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to delete delivery method" });
    return;
  }
  if (!data || data.length === 0) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  writeAudit({ admin: db, req, actorId: req.user!.id, action: "delete_delivery_method", entityType: "delivery_method", entityId: id, details: { label: data[0]!.name } });
  res.status(204).end();
});

export default router;
