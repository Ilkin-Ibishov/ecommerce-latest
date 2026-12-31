import { UUID_RE as UUID } from "../lib/param";
/**
 * Store_Metrics_Endpoint — aggregate-only shaper.
 *
 * This is the store-side endpoint that the Control_Plane polls to obtain
 * aggregate numbers about this Store. It returns ONLY aggregate fields
 * (order_count, revenue_total, traffic_count, quota_usage, range) and
 * never raw records (no individual orders, customers, or products).
 *
 * Guarded by Per_Store_Credential verification using the pure
 * `verifyStoreCredential()` from `lib/store-hooks/credential.ts`.
 *
 * Feature: super-admin-platform
 * Requirements: 9.4, 9.5, 2.3
 */
import { storeCredentialFor } from "../lib/platform/store-credential";
import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { verifyStoreCredential } from "../lib/store-hooks/credential";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { createStoreDb } from "../lib/store-db";
import { rpcAllowedForStore } from "../lib/store-rpc";
import { sendInternalError } from "../lib/db-error";
import { reportRequestError } from "../lib/observability";

const router: IRouter = Router();


const storeMetricsOrdersSchema = z.object({
  order_count: z.coerce.number().int().nonnegative(),
  revenue_total: z.coerce.number(),
});

interface StoreMetricsRpcClient {
  rpc(
    fn: "get_store_metrics_orders",
    args: { p_from: string; p_to: string },
  ): Promise<{ data: unknown; error: { message: string } | null }>;
}

// ---------------------------------------------------------------------------
// GET /api/store-metrics
// ---------------------------------------------------------------------------

router.get(
  "/store-metrics",
  async (req: Request, res: Response): Promise<void> => {
    // --- Per_Store_Credential verification ---
    const headerStoreId = req.headers["x-store-id"] as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7)
        : undefined;

    // Shared model: the control plane names the store in X-Store-Id; the shared secret proves the caller.
    let expectedStoreId = "";
    if (headerStoreId && UUID.test(headerStoreId)) {
      const { data: known, error: knownErr } = await (getAdminSupabase(PLATFORM_SCOPE) as any)
        .from("stores")
        .select("id")
        .eq("id", headerStoreId)
        .maybeSingle();
      if (knownErr) {
        sendInternalError(req, res, { err: knownErr }, "store-metrics store lookup failed");
        return;
      }
      // An unknown store id never matches, so verifyStoreCredential answers 403.
      if (known) expectedStoreId = headerStoreId;
    }
    const expectedSecret = expectedStoreId ? storeCredentialFor(expectedStoreId) : "";

    const result = verifyStoreCredential({
      headerStoreId,
      bearerToken,
      expectedStoreId,
      expectedSecret,
    });

    if (!result.valid) {
      res.status(result.httpStatus).json({ error: result.error });
      return;
    }

    // --- Parse query params ---
    const from = req.query.from as string | undefined;
    const to = req.query.to as string | undefined;

    if (!from || !to) {
      res.status(400).json({ error: "from and to query parameters are required" });
      return;
    }

    // Validate ISO date format
    const fromDate = new Date(from);
    const toDate = new Date(to);

    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      res.status(400).json({ error: "from and to must be valid ISO dates" });
      return;
    }

    if (fromDate > toDate) {
      res.status(400).json({ error: "from must not be after to" });
      return;
    }

    // --- Compute aggregates from the Store's own DB via SQL RPC (SHL-005, SHL-006) ---
    // Aggregates order_count (all orders) and revenue_total (excluding cancelled and
    // refused_at_delivery) inside Postgres so PostgREST's 1000-row cap never truncates totals.
    const db = createStoreDb(getAdminSupabase(expectedStoreId), expectedStoreId);
    if (!rpcAllowedForStore("get_store_metrics_orders", expectedStoreId)) {
      res.status(501).json({ error: "Store metrics not available for this store yet" });
      return;
    }
    const rpcClient = db.raw as unknown as StoreMetricsRpcClient;

    const { data: orderMetricsRaw, error: orderMetricsError } = await rpcClient.rpc(
      "get_store_metrics_orders",
      { p_from: from, p_to: to },
    );

    if (orderMetricsError) {
      sendInternalError(req, res, { err: orderMetricsError }, "Failed to aggregate store order metrics");
      return;
    }

    const orderMetricsParsed = storeMetricsOrdersSchema.safeParse(orderMetricsRaw);
    if (!orderMetricsParsed.success) {
      req.log.error(
        { issues: orderMetricsParsed.error.issues },
        "Failed to parse store order metrics payload",
      );
      reportRequestError(req, orderMetricsParsed.error, "Failed to parse store order metrics payload");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const orderCount = orderMetricsParsed.data.order_count;
    const revenueTotal = orderMetricsParsed.data.revenue_total.toFixed(2);

    // traffic_count: null (optional, not implemented yet)
    const trafficCount: number | null = null;

    // quota_usage: { products: count of products, admin_users: count of users where role='admin' }
    const { count: productCount, error: productCountError } = await db
      .from("products")
      .select("*", { count: "exact", head: true });

    if (productCountError) {
      sendInternalError(req, res, { err: productCountError }, "Failed to count products");
      return;
    }

    const { count: adminUserCount, error: adminUserCountError } = await db
      .from("users")
      .select("*", { count: "exact", head: true })
      .eq("role", "admin");

    if (adminUserCountError) {
      sendInternalError(req, res, { err: adminUserCountError }, "Failed to count admin users");
      return;
    }

    // --- Return ONLY aggregate fields — no raw records ---
    res.json({
      order_count: orderCount ?? 0,
      revenue_total: revenueTotal,
      traffic_count: trafficCount,
      quota_usage: {
        products: productCount ?? 0,
        admin_users: adminUserCount ?? 0,
      },
      range: { from, to },
    });
  },
);

export default router;
