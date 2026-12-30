import { Router, type Request, type Response } from "express";
import { CounterLookupByBodyBody, CounterLookupQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

// Counter screen reads: one box for scanner, typed barcode and typed name (M3 spec §7), a tap on a favourite (#578)
// and the left menu's lists (TILL-1). No cost fields. The old till bundles' list (GET /admin/counter/bundles) is gone with them (#341).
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

// The left menu and its lists (TILL-1, docs/design-notes/till1-left-menu.md): the store's main categories with
// something to sell and every sellable product, in one answer (counter_catalog, supabase/tests/counter_catalog.test.sql).
// The page filters it in memory; a pick still goes through the lookup above, so it gets the same answer as a scan.
router.get("/admin/counter/catalog", requireTeam, guard("GET /admin/counter/catalog"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.rpc("counter_catalog");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data);
});

export default router;
