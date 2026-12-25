import { Router, type Request, type Response } from "express";
import { AddCounterFavoriteBody, RemoveCounterFavoriteParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { extractDbErrorCode, sendDbError } from "../../lib/db-error";

// The till's favourites (#578, docs/rules/05-counter.md): one list per store, at most 5 products, in the order they
// were added. The database holds the limit (ST098). No stock and no variants here: a tap asks the lookup route,
// so it gets the same answer as a scan.
const router = Router();

/** Answers with the whole list: a change returns it too, so the page never works out the new list itself. */
async function sendList(req: Request, res: Response): Promise<void> {
  const { data, error } = await req.admin!
    .from("counter_favorites")
    .select("product_id, products ( sku, price, product_translations ( lang_code, title ), product_variants ( sku, price, is_default ) )")
    .order("created_at").order("product_id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const items = (data ?? []).map(({ product_id, products: p }) => {
    const translations = p?.product_translations ?? [];
    const variants = p?.product_variants ?? [];
    const sku = (variants.find((v) => v.is_default) ?? variants[0])?.sku ?? p?.sku;
    const prices = variants.length ? variants.map((v) => Number(v.price)) : [Number(p?.price ?? 0)];
    return {
      product_id,
      // As in the lookup, so the section and the cart show one name.
      title: translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? sku ?? "",
      price_min: Math.min(...prices),
      price_max: Math.max(...prices),
    };
  });
  res.json({ items });
}

router.get("/admin/counter/favorites", requireTeam, guard("GET /admin/counter/favorites"), async (req: Request, res: Response): Promise<void> => {
  await sendList(req, res);
});

router.post("/admin/counter/favorites", requireTeam, guard("POST /admin/counter/favorites"), async (req: Request, res: Response): Promise<void> => {
  const parsed = AddCounterFavoriteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const productId = parsed.data.product_id;
  const { error } = await req.admin!.from("counter_favorites").insert({ product_id: productId });
  const code = extractDbErrorCode(error);
  if (code === "23503") {
    res.status(404).json({ error: "not_found" });
    return;
  }
  // 23505: already in the list, so there is nothing to change.
  if (error && code !== "23505") {
    sendDbError(req, res, error);
    return;
  }
  if (!error) {
    writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "add_counter_favorite", entityType: "product", entityId: productId });
  }
  await sendList(req, res);
});

router.delete("/admin/counter/favorites/:productId", requireTeam, guard("DELETE /admin/counter/favorites/:productId"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RemoveCounterFavoriteParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { productId } = parsed.data;
  const { data, error } = await req.admin!.from("counter_favorites").delete().eq("product_id", productId).select("product_id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (data?.length) {
    writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "remove_counter_favorite", entityType: "product", entityId: productId });
  }
  await sendList(req, res);
});

export default router;
