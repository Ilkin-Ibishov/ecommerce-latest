import { Router, type Request, type Response } from "express";
import { CounterLookupByBodyBody, CounterLookupQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

// Counter screen reads: one box for scanner, typed barcode and typed name (M3 spec §7), a tap on a favourite (#578),
// and the active bundles the screen needs to price a cart. No cost fields.
const router = Router();

/**
 * One database call answers the whole search: exact barcode, else SKU or title, or every variant of one product
 * (counter_lookup, supabase/tests/counter_lookup.test.sql). Four calls one after another made the cashier wait.
 */
async function sendLookup(req: Request, res: Response, query: { q?: string; product_id?: string } | undefined): Promise<void> {
  // Exactly one of the two.
  if (!query || (query.q === undefined) === (query.product_id === undefined)) {
    res.status(400).json({ error: "q or product_id is required" });
    return;
  }
  const { data, error } = await req.admin!.rpc("counter_lookup", { p_query: query.q?.trim(), p_product_id: query.product_id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data);
}

router.get("/admin/counter/lookup", requireTeam, guard("GET /admin/counter/lookup"), async (req: Request, res: Response): Promise<void> => {
  await sendLookup(req, res, CounterLookupQueryParams.safeParse(req.query).data);
});

// The same search with the text in the body. The admin and the API are two origins, and a browser asks permission (CORS)
// once per address: with the text out of the address it asks once, not before every search.
router.post("/admin/counter/lookup", requireTeam, guard("POST /admin/counter/lookup"), async (req: Request, res: Response): Promise<void> => {
  await sendLookup(req, res, CounterLookupByBodyBody.safeParse(req.body).data);
});

router.get("/admin/counter/bundles", requireTeam, guard("GET /admin/counter/bundles"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!
    .from("bundles")
    .select("id, name, bundle_price, bundle_lines ( variant_id, quantity, product_variants ( sku, price, on_hand, track_stock, products ( product_translations ( lang_code, title ) ) ) )")
    .eq("is_active", true).order("name");
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const allVariantIds = (data ?? []).flatMap((b: any) => (b.bundle_lines ?? []).map((l: any) => l.variant_id));
  const { data: availRows } = allVariantIds.length > 0
    ? await req.admin!.from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", allVariantIds)
    : { data: [] };
  const availMap = new Map<string, number | null>(
    (availRows ?? []).map((a: any) => [a.variant_id, a.available_quantity === null ? null : Number(a.available_quantity)])
  );

  res.json((data ?? []).map((b: any) => {
    let minTracked: number | null = null;
    const lines = (b.bundle_lines ?? []).map((l: any) => {
      const pv = l.product_variants;
      const t = pv?.products?.product_translations ?? [];
      const trackStock = pv?.track_stock !== false;
      const compAvail = availMap.has(l.variant_id) ? availMap.get(l.variant_id)! : (trackStock ? Number(pv?.on_hand ?? 0) : null);
      if (trackStock && compAvail !== null) {
        const canMake = Math.floor(compAvail / (l.quantity || 1));
        minTracked = minTracked === null ? canMake : Math.min(minTracked, canMake);
      }
      return {
        variant_id: l.variant_id,
        quantity: l.quantity,
        title: t.find((x: any) => x.lang_code === "az")?.title ?? t[0]?.title ?? pv?.sku ?? "",
        price: Number(pv?.price ?? 0),
        on_hand: Number(pv?.on_hand ?? 0),
        track_stock: trackStock,
        available: compAvail,
      };
    });

    return {
      id: b.id,
      name: b.name,
      bundle_price: b.bundle_price === null ? null : Number(b.bundle_price),
      available: minTracked,
      lines,
    };
  }));
});

export default router;
