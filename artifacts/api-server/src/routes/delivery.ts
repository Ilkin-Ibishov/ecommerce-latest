import { Router, type IRouter } from "express";
import { ListDeliveryDaysParams, ListDeliveryMethodsQueryParams } from "@workspace/api-zod";
import { storeDb } from "../lib/store-db";
import { platformStatus } from "../middlewares/platformStatus";
import { loadDeliveryDays, loadDeliveryMethods, loadDeliveryWindows, reaches } from "../services/delivery-methods";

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
  const db = storeDb(req);
  const all = await loadDeliveryMethods(db);
  const city = parsed.data.city;
  const methods = all.filter((m) => m.is_active && (!city || reaches(m, city)));
  const windows = methods.length > 0 ? await loadDeliveryWindows(db) : new Map();
  res.json({
    has_methods: all.length > 0,
    methods: methods.map((m) => ({ ...m, ...(windows.get(m.id) ?? { promised_from: null, promised_to: null }) })),
  });
});

// #508: the days (and hours) a customer can choose for one method. The database decides them in Asia/Baku, so the
// browser's clock and time zone change nothing.
router.get("/delivery-methods/:id/days", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const parsed = ListDeliveryDaysParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  res.json({ days: await loadDeliveryDays(storeDb(req), parsed.data.id) });
});

export default router;
