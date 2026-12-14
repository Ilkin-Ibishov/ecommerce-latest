import { Router, type IRouter } from "express";
import { ListDeliveryMethodsQueryParams } from "@workspace/api-zod";
import { storeDb } from "../lib/store-db";
import { platformStatus } from "../middlewares/platformStatus";
import { loadDeliveryMethods, reaches } from "../services/delivery-methods";

// S10 (design note s10-delivery §4): what checkout shows. The fixed list of cities, and the store's switched-on
// delivery methods (only those that reach a city, when one is given). has_methods false means the store has set up
// no method, and checkout keeps the store's old fee rule.
const router: IRouter = Router();

router.get("/delivery-cities", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const { data, error } = await storeDb(req).rpc("delivery_cities");
  if (error) throw error;
  res.set("Cache-Control", "public, max-age=3600");
  res.json((data ?? []).map((c) => ({ name: c.name, region: c.region })));
});

router.get("/delivery-methods", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const parsed = ListDeliveryMethodsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const all = await loadDeliveryMethods(storeDb(req));
  const city = parsed.data.city;
  const methods = all.filter((m) => m.is_active && (!city || reaches(m, city)));
  res.json({ has_methods: all.length > 0, methods });
});

export default router;
