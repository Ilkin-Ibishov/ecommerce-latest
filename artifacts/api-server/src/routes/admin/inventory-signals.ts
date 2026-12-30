import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { storeDb } from "../../lib/store-db";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { logger } from "../../lib/logger";
import { sendDbError } from "../../lib/db-error";
import { fetchAllPaged } from "../../lib/pagination";
import { reportRequestError } from "../../lib/observability";
import {
  getSignalSettings, getSignalsClient, loadSignalsSummary, lowStockRowSchema,
} from "../../lib/inventory/signals-summary";

export { parseSignalSettings, type SignalSettings } from "../../lib/inventory/signals-summary";

const router = Router();

const deadStockRowSchema = z.object({
  variant_id: z.string().uuid(),
  product_id: z.string().uuid(),
  product_title: z.string().nullable(),
  variant_sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit_of_measure: z.string().nullable(),
  on_hand: z.coerce.number(),
  days_since_last_sale: z.number().int().nullable(),
  days_since_first_receipt: z.number().int().nullable(),
  unit_cost: z.coerce.number().optional().nullable(),
  capital_tied_up: z.coerce.number().optional().nullable(),
});
type DeadStockRow = z.infer<typeof deadStockRowSchema>;

const reorderSuggestionRowSchema = z.object({
  variant_id: z.string().uuid(),
  product_id: z.string().uuid(),
  product_title: z.string().nullable(),
  variant_sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit_of_measure: z.string().nullable(),
  supplier_id: z.string().uuid().nullable(),
  supplier_name: z.string().nullable(),
  supplier_contact: z.string().nullable(),
  on_hand: z.coerce.number(),
  reserved_quantity: z.coerce.number(),
  available_quantity: z.coerce.number(),
  units_sold_window: z.coerce.number(),
  sales_count: z.number().int(),
  velocity: z.coerce.number(),
  days_of_cover: z.coerce.number().nullable(),
  suggested_qty: z.coerce.number().nullable(),
  has_enough_data: z.boolean(),
});

const availabilityRowSchema = z.object({
  product_id: z.string().uuid(),
  price: z.coerce.number().optional(),
  on_hand: z.coerce.number(),
  reserved_quantity: z.coerce.number(),
  available_quantity: z.coerce.number().nullable(),
  deficit_quantity: z.coerce.number(),
});
type AvailabilityRow = z.infer<typeof availabilityRowSchema>;

function parseFailed(req: Request, res: Response, error: z.ZodError, label: string): void {
  (req.log || logger).error({ issues: error.issues }, `Failed to parse ${label}`);
  reportRequestError(req, error, `Failed to parse ${label}`);
  res.status(500).json({ error: "Failed to parse inventory signals data" });
}

function parseSignals<T>(req: Request, res: Response, schema: z.ZodType<T>, data: unknown, label: string): T | null {
  const parsed = schema.safeParse(data ?? []);
  if (!parsed.success) {
    parseFailed(req, res, parsed.error, label);
    return null;
  }
  return parsed.data;
}

function parseQueryPositiveInt(param: unknown): number | null {
  if (typeof param !== "string") return null;
  const num = Number(param);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

// Comma-separated variant uuids, at most 100.
const variantIdsQuerySchema = z
  .string()
  .transform((s) => s.split(","))
  .pipe(z.array(z.string().uuid()).min(1).max(100));

// GET /admin/inventory/signals/summary — Dashboard counts and the low-stock list they are counted from
router.get("/admin/inventory/signals/summary", requireTeam, guard("GET /admin/inventory/signals/summary"), async (req: Request, res: Response): Promise<void> => {
  // #538 §9.2: the reorder count needs stock.adjust
  const result = await loadSignalsSummary(req, can(req, "stock.adjust"));
  if (result.parseError) {
    parseFailed(req, res, result.parseError, "low stock signals");
    return;
  }
  if (result.error) {
    sendDbError(req, res, result.error);
    return;
  }
  res.json(result.data);
});

// GET /admin/inventory/signals/low-stock — Low & out of stock list
router.get("/admin/inventory/signals/low-stock", requireTeam, guard("GET /admin/inventory/signals/low-stock"), async (req: Request, res: Response): Promise<void> => {
  const admin = storeDb(req);
  const search = typeof req.query.search === "string" ? req.query.search : null;
  const status = typeof req.query.status === "string" && ["out", "low"].includes(req.query.status) ? req.query.status : null;

  const { data, error } = await getSignalsClient(admin).rpc("get_low_stock_signals", { p_search: search, p_status: status });
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const rows = parseSignals(req, res, z.array(lowStockRowSchema), data, "low stock signals");
  if (!rows) return;

  res.json({ variants: rows, count: rows.length });
});

// GET /admin/inventory/signals/dead-stock — Dead stock list (cost stripped without money.view)
router.get("/admin/inventory/signals/dead-stock", requireTeam, guard("GET /admin/inventory/signals/dead-stock"), async (req: Request, res: Response): Promise<void> => {
  const admin = storeDb(req);
  const settings = await getSignalSettings(req);
  const days = parseQueryPositiveInt(req.query.days) ?? settings.deadStockDays;
  const seesCost = can(req, "money.view"); // #538 §9.2: capital tied up is cost

  let variantIds: string[] | null = null;
  if (req.query.variant_ids !== undefined) {
    const parsedIds = variantIdsQuerySchema.safeParse(req.query.variant_ids);
    if (!parsedIds.success) {
      res.status(400).json({ error: "invalid_variant_ids" });
      return;
    }
    variantIds = parsedIds.data;
  }

  const query = getSignalsClient(admin).rpc("get_dead_stock_signals", { p_days: days });
  const { data, error } = await (variantIds ? query.in("variant_id", variantIds) : query);
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const rawRows = parseSignals(req, res, z.array(deadStockRowSchema), data, "dead stock signals");
  if (!rawRows) return;

  if (seesCost) {
    const totalCapital = rawRows.reduce((sum, r) => sum + Number(r.capital_tied_up || 0), 0);
    res.json({
      days,
      variants: rawRows,
      count: rawRows.length,
      total_dead_capital: Math.round(totalCapital * 100) / 100,
    });
    return;
  }

  // Staff role: strictly strip unit_cost and capital_tied_up (M2a RLS boundary)
  const staffRows = rawRows.map(({ unit_cost, capital_tied_up, ...rest }) => rest);
  res.json({ days, variants: staffRows, count: staffRows.length });
});

// GET /admin/inventory/signals/reorder — Reorder suggestions (owner-only)
router.get("/admin/inventory/signals/reorder", requireTeam, guard("GET /admin/inventory/signals/reorder"), async (req: Request, res: Response): Promise<void> => {
  const admin = storeDb(req);
  const settings = await getSignalSettings(req);
  const windowDays = parseQueryPositiveInt(req.query.windowDays) ?? settings.reorderWindowDays;
  const targetDays = parseQueryPositiveInt(req.query.targetDays) ?? settings.reorderTargetDays;
  const minSales = parseQueryPositiveInt(req.query.minSales) ?? settings.reorderMinSales;

  const { data, error } = await getSignalsClient(admin).rpc("get_reorder_suggestions", {
    p_window_days: windowDays,
    p_target_days: targetDays,
    p_min_sales: minSales,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const suggestions = parseSignals(req, res, z.array(reorderSuggestionRowSchema), data, "reorder suggestions");
  if (!suggestions) return;

  res.json({ suggestions, count: suggestions.length });
});

// GET /admin/inventory/availability — Aggregate variant availability for inventory overview
router.get("/admin/inventory/availability", requireTeam, guard("GET /admin/inventory/availability"), async (req: Request, res: Response): Promise<void> => {
  const admin = storeDb(req);
  const { data, error } = await fetchAllPaged<Record<string, unknown>>(async (from, to) =>
    await admin
      .from("product_variant_availability")
      .select("product_id, price, on_hand, reserved_quantity, available_quantity, deficit_quantity")
      .order("product_id", { ascending: true })
      .order("variant_id", { ascending: true })
      .range(from, to),
  );

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const rows = parseSignals(req, res, z.array(availabilityRowSchema), data, "variant availability");
  if (!rows) return;

  res.json({ rows });
});

export default router;
