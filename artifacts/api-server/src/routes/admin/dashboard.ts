import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { reportRequestError } from "../../lib/observability";
import { orderNumbersById } from "../../lib/order-number";
import type { DbHandle } from "../../lib/store-db";

const router: IRouter = Router();

/** Order statuses excluded from goods revenue, AOV, daily chart, and top-product totals (SHL-005). */
export const NON_REVENUE_ORDER_STATUSES = ["cancelled", "refused_at_delivery"] as const;

const summaryQuerySchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    compareFrom: z.string().min(1),
    compareTo: z.string().min(1),
    tz: z.string().min(1).default("Asia/Baku"),
    // "today": only what the Today screen shows, without the dashboard function.
    view: z.enum(["today"]).optional(),
  })
  .superRefine((val, ctx) => {
    const fromDate = new Date(val.from);
    const toDate = new Date(val.to);
    const compareFromDate = new Date(val.compareFrom);
    const compareToDate = new Date(val.compareTo);
    if ([fromDate, toDate, compareFromDate, compareToDate].some((d) => Number.isNaN(d.getTime()))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid ISO date parameter" });
      return;
    }
    if (fromDate > toDate || compareFromDate > compareToDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Start date must not be after end date" });
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone: val.tz });
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid timezone parameter" });
    }
  });

const periodStatsSchema = z.object({
  revenue: z.coerce.number(),
  order_count: z.coerce.number().int().nonnegative(),
  revenue_order_count: z.coerce.number().int().nonnegative(),
  pending_count: z.coerce.number().int().nonnegative(),
  cancelled_count: z.coerce.number().int().nonnegative(),
  new_customers: z.coerce.number().int().nonnegative(),
});

const dashboardRpcResultSchema = z.object({
  current: periodStatsSchema.extend({
    coupon_usages: z.coerce.number().int().nonnegative(),
  }),
  previous: periodStatsSchema,
  daily_revenue: z.array(
    z.object({
      date: z.string(),
      revenue: z.coerce.number(),
    }),
  ),
  status_breakdown: z.array(
    z.object({
      status: z.string(),
      count: z.coerce.number().int().nonnegative(),
    }),
  ),
  top_products: z.array(
    z.object({
      product_id: z.string(),
      title: z.string(),
      units: z.coerce.number().int().nonnegative(),
      revenue: z.coerce.number(),
      image: z.string().nullable(),
    }),
  ),
  revenue_by_category: z.array(
    z.object({
      category_id: z.string(),
      title: z.string(),
      revenue: z.coerce.number(),
    }),
  ),
  recent_orders: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      total_azn: z.coerce.number(),
      customer_name: z.string().nullable(),
      customer_phone: z.string().nullable(),
      created_at: z.string(),
      // #715: added by the route below, not by the database function.
      order_number: z.number().nullable().optional(),
    }),
  ),
  low_stock_products: z.array(
    z.object({
      id: z.string(),
      stock: z.coerce.number().int(),
      title: z.string(),
      image: z.string().nullable(),
    }),
  ),
});

export type DashboardRpcPayload = z.infer<typeof dashboardRpcResultSchema>;

interface DashboardRpcClient {
  rpc(
    fn: "get_dashboard_summary",
    args: {
      p_from: string;
      p_to: string;
      p_compare_from: string;
      p_compare_to: string;
      p_tz: string;
    },
  ): Promise<{ data: unknown; error: { message: string } | null }>;
}

/**
 * Derive KPI totals (AOV over non-cancelled/non-refused orders, cancellation rate over all orders)
 * from the SQL-aggregated dashboard summary payload.
 */
export function buildDashboardSummaryResponse(raw: DashboardRpcPayload) {
  const cur = raw.current;
  const prev = raw.previous;

  const aovCurrent = cur.revenue_order_count > 0 ? cur.revenue / cur.revenue_order_count : 0;
  const aovPrev = prev.revenue_order_count > 0 ? prev.revenue / prev.revenue_order_count : 0;
  const cancelRateCurrent = cur.order_count > 0 ? (cur.cancelled_count / cur.order_count) * 100 : 0;
  const cancelRatePrev = prev.order_count > 0 ? (prev.cancelled_count / prev.order_count) * 100 : 0;

  return {
    kpis: {
      revenueCurrent: cur.revenue,
      revenuePrev: prev.revenue,
      ordersCurrent: cur.order_count,
      ordersPrev: prev.order_count,
      revenueOrdersCurrent: cur.revenue_order_count,
      revenueOrdersPrev: prev.revenue_order_count,
      aovCurrent,
      aovPrev,
      pendingCurrent: cur.pending_count,
      pendingPrev: prev.pending_count,
      cancelledCurrent: cur.cancelled_count,
      cancelledPrev: prev.cancelled_count,
      customersCurrent: cur.new_customers,
      customersPrev: prev.new_customers,
      cancelRateCurrent,
      cancelRatePrev,
      couponUsageCurrent: cur.coupon_usages,
    },
    dailyRevenue: raw.daily_revenue,
    statusBreakdown: raw.status_breakdown,
    topProducts: raw.top_products,
    revenueByCategory: raw.revenue_by_category,
    recentOrders: raw.recent_orders,
    lowStockProducts: raw.low_stock_products,
  };
}

/** The Today screen: the newest orders and how many of the period's orders still wait. */
async function sendTodayView(req: Request, res: Response, from: string, to: string): Promise<void> {
  const db = req.admin as unknown as DbHandle;
  const [recent, pending] = await Promise.all([
    db.from("orders")
      .select("id, order_number, status, total_azn, customer_name, customer_phone, created_at")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(10),
    db.from("orders").select("id", { count: "exact", head: true })
      .eq("status", "pending").gte("created_at", from).lte("created_at", to),
  ]);
  const error = recent.error ?? pending.error;
  if (error) {
    req.log.error({ err: error }, "Failed to fetch dashboard summary");
    reportRequestError(req, error, "Failed to load dashboard summary");
    res.status(500).json({ error: "Failed to load dashboard summary" });
    return;
  }
  res.json({
    kpis: { pendingCurrent: pending.count ?? 0 },
    recentOrders: (recent.data ?? []).map((o) => ({ ...o, total_azn: Number(o.total_azn) })),
  });
}

// GET /admin/dashboard/summary — SQL-aggregated dashboard KPIs & charts (SHL-005, SHL-006)
router.get(
  "/admin/dashboard/summary",
  requireTeam,
  guard("GET /admin/dashboard/summary"),
  async (req: Request, res: Response): Promise<void> => {
    const queryParsed = summaryQuerySchema.safeParse(req.query);
    if (!queryParsed.success) {
      res.status(400).json({ error: queryParsed.error.issues[0]?.message ?? "Invalid date range" });
      return;
    }

    const { from, to, compareFrom, compareTo, tz, view } = queryParsed.data;
    if (view === "today") {
      await sendTodayView(req, res, from, to);
      return;
    }
    const rpcClient = req.admin as unknown as DashboardRpcClient;

    const { data, error } = await rpcClient.rpc("get_dashboard_summary", {
      p_from: from,
      p_to: to,
      p_compare_from: compareFrom,
      p_compare_to: compareTo,
      p_tz: tz,
    });

    if (error) {
      req.log.error({ err: error }, "Failed to fetch dashboard summary");
      reportRequestError(req, error, "Failed to load dashboard summary");
      res.status(500).json({ error: "Failed to load dashboard summary" });
      return;
    }

    const payloadParsed = dashboardRpcResultSchema.safeParse(data);
    if (!payloadParsed.success) {
      req.log.error({ issues: payloadParsed.error.issues }, "Failed to parse dashboard summary payload");
      reportRequestError(req, payloadParsed.error, "Invalid dashboard summary response");
      res.status(500).json({ error: "Invalid dashboard summary response" });
      return;
    }

    // get_dashboard_summary counts all public.users rows (including staff/couriers/owner).
    // Override with customer-only head counts when the Supabase client exposes .from().
    const parsedData = payloadParsed.data;
    if (typeof (req.admin as { from?: unknown })?.from === "function") {
      const db = req.admin as unknown as {
        from(table: string): {
          select(cols: string, opts: { count: "exact"; head: true }): {
            eq(col: string, val: string): {
              gte(col: string, val: string): {
                lte(col: string, val: string): Promise<{ count: number | null; error: unknown }>;
              };
            };
          };
        };
      };
      const [curCust, prevCust] = await Promise.all([
        db.from("users").select("id", { count: "exact", head: true }).eq("role", "customer").gte("created_at", from).lte("created_at", to),
        db.from("users").select("id", { count: "exact", head: true }).eq("role", "customer").gte("created_at", compareFrom).lte("created_at", compareTo),
      ]);
      if (!curCust.error && typeof curCust.count === "number") {
        parsedData.current.new_customers = curCust.count;
      }
      if (!prevCust.error && typeof prevCust.count === "number") {
        parsedData.previous.new_customers = prevCust.count;
      }
    }

    // #715: the recent orders show the store's running number; without it they fall back to the id's first characters.
    if (parsedData.recent_orders.length > 0 && typeof (req.admin as { from?: unknown })?.from === "function") {
      try {
        const numbers = await orderNumbersById(req.admin as unknown as DbHandle, parsedData.recent_orders.map((o) => o.id));
        parsedData.recent_orders = parsedData.recent_orders.map((o) => ({ ...o, order_number: numbers.get(o.id) ?? null }));
      } catch (err) {
        req.log.warn({ err }, "Failed to load order numbers for the dashboard");
      }
    }

    res.json(buildDashboardSummaryResponse(parsedData));
  },
);

export default router;
