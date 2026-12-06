/**
 * GET /api/platform/store-export/:id: per-store data export (spec §9, design note multi-tenancy-t4-t5 §4).
 * Super admin only. Streams JSON lines: `{"table":"x","rows":[...]}` per page, ordered by primary key so paging is stable.
 * Provider tokens (messaging_credentials) are never exported. Deleting a store's data is not built (see design note).
 */
import { Router, type IRouter } from "express";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { getAdminSupabase } from "../../lib/supabase";
import { EXPORT_TABLES } from "../../lib/platform/store-export-tables";

const router: IRouter = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000;

router.get("/platform/store-export/:id", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!UUID.test(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const db = getAdminSupabase() as any;
  const { data: store } = await db.from("stores").select("*").eq("id", id).maybeSingle();
  if (!store) { res.status(404).json({ error: "Store not found" }); return; }

  res.type("application/x-ndjson");
  res.write(JSON.stringify({ table: "stores", rows: [store] }) + "\n");
  try {
    const { data: domains } = await db.from("store_domains").select("*").eq("store_id", id);
    res.write(JSON.stringify({ table: "store_domains", rows: domains ?? [] }) + "\n");
    for (const [table, pk] of EXPORT_TABLES) {
      for (let from = 0; ; from += PAGE) {
        let q = db.from(table).select("*").eq("store_id", id);
        for (const c of pk) q = q.order(c, { ascending: true });
        const { data, error } = await q.range(from, from + PAGE - 1);
        if (error) throw new Error(`${table}: ${error.message}`);
        if (!data?.length) break;
        res.write(JSON.stringify({ table, rows: data }) + "\n");
        if (data.length < PAGE) break;
      }
    }
    res.end();
  } catch (err) {
    req.log?.error?.({ err }, "store export failed");
    res.write(JSON.stringify({ error: "export_incomplete" }) + "\n");
    res.end();
  }
});

export default router;
