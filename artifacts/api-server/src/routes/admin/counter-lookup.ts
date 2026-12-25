import { Router, type Request, type Response } from "express";
import { CounterLookupByBodyBody, CounterLookupQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

// Counter screen reads: one box for scanner, typed barcode and typed name (M3 spec §7) and a tap on a favourite (#578).
// No cost fields. The old till bundles' list (GET /admin/counter/bundles) is gone with them (#341).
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

export default router;
