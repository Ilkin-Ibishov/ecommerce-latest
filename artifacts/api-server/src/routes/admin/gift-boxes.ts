import { Router, type Request, type Response } from "express";
import { CreateGiftBoxBody, UpdateGiftBoxBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery } from "../../lib/pagination";
import { param } from "../../lib/param";
import { readGiftBox } from "../../services/gift-box-read";
import { sendBarcodeConflictIfDuplicate } from "./products-shared";

// S13 gift boxes (spec AC 1, 2, 14). The owner creates and edits boxes; sellers read them (no cost) and confirm
// batches (gift-box-batches.ts). save_gift_box checks the parts list as a whole (ST130) and the lock (ST131).
const router = Router();

type Translations = { lang_code: string; title: string }[] | null;

router.get("/admin/gift-boxes", requireTeam, guard("GET /admin/gift-boxes"), async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const db = req.admin!;
  let ids: string[] | null = null;
  if (q) {
    const { data: hits, error } = await db.from("product_translations").select("product_id").ilike("title", `%${escapeIlike(q)}%`).limit(200);
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    ids = [...new Set((hits ?? []).map((h) => h.product_id))];
  }
  let query = db.from("products")
    .select("id, created_at, product_translations ( lang_code, title ), product_variants ( id, sku, price, on_hand )", { count: "exact" })
    .eq("kind", "bundle");
  if (ids) query = query.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id").range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const rows = data ?? [];
  const variantIds = rows.flatMap((p) => p.product_variants.map((v) => v.id));
  const productIds = rows.map((p) => p.id);
  const owner = can(req, "money.view"); // #538 §9.2: cost needs money.view
  const [costs, batches] = await Promise.all([
    owner && variantIds.length
      ? db.from("variant_costs").select("variant_id, avg_cost").in("variant_id", variantIds)
      : Promise.resolve({ data: [] as { variant_id: string; avg_cost: number | null }[], error: null }),
    productIds.length
      ? db.from("assembly_batches").select("box_product_id").in("box_product_id", productIds).eq("status", "open")
      : Promise.resolve({ data: [] as { box_product_id: string }[], error: null }),
  ]);
  if (costs.error || batches.error) {
    sendDbError(req, res, costs.error ?? batches.error);
    return;
  }
  const cost = new Map((costs.data ?? []).map((c) => [c.variant_id, c.avg_cost === null ? null : Number(c.avg_cost)]));
  const open = new Map<string, number>();
  for (const b of batches.data ?? []) open.set(b.box_product_id, (open.get(b.box_product_id) ?? 0) + 1);
  const items = rows.map((p) => {
    const v = p.product_variants[0];
    const t = p.product_translations as Translations;
    return {
      id: p.id,
      name: t?.find((x) => x.lang_code === "az")?.title ?? t?.[0]?.title ?? v?.sku ?? "",
      variant_id: v?.id ?? null, sku: v?.sku ?? null, price: Number(v?.price ?? 0), on_hand: Number(v?.on_hand ?? 0),
      open_batches: open.get(p.id) ?? 0,
      ...(owner ? { avg_cost: v ? (cost.get(v.id) ?? null) : null } : {}),
    };
  });
  res.json({ items, total: count ?? 0 });
});

router.post("/admin/gift-boxes", requireTeam, guard("POST /admin/gift-boxes"), enforceQuota("products"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateGiftBoxBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { data: id, error } = await callAdminRpc(req.admin!, "save_gift_box", {
    p_product_id: null, p_actor_id: req.user!.id, p_payload: parsed.data,
  });
  if (error || typeof id !== "string") {
    if (error && sendBarcodeConflictIfDuplicate(res, error)) return;
    sendDbError(req, res, error ?? new Error("save_gift_box returned no id"));
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "create_gift_box", entityType: "product", entityId: id, details: parsed.data });
  res.status(201).json({ id });
});

router.get("/admin/gift-boxes/:id", requireTeam, guard("GET /admin/gift-boxes/:id"), async (req: Request, res: Response): Promise<void> => {
  try {
    const box = await readGiftBox(req.admin!, param(req, "id"), can(req, "money.view"));
    if (!box) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(box);
  } catch (err) {
    sendDbError(req, res, err);
  }
});

router.put("/admin/gift-boxes/:id", requireTeam, guard("PUT /admin/gift-boxes/:id"), async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateGiftBoxBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const id = param(req, "id");
  const { error } = await callAdminRpc(req.admin!, "save_gift_box", { p_product_id: id, p_actor_id: req.user!.id, p_payload: parsed.data });
  if (error) {
    if (isStErrorCode(error, "ST016")) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (sendBarcodeConflictIfDuplicate(res, error)) return;
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "update_gift_box", entityType: "product", entityId: id, details: parsed.data });
  res.json({ id });
});

export default router;
