import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const TEST_PHONE = "+994501234003";

describe("Orders Integration Tests", () => {
  let session: AuthSession;
  let testProductId: string;
  let testProductPrice = 0;
  let createdOrderId: string;
  let setupFailed = false;

  const admin = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } } }
  );

  beforeAll(async () => {
    try {
      // Authenticate a test user
      session = await loginTestUser(BASE_URL, TEST_PHONE);

      // Use test-product-1: on the test project it is the only seeded product with a
      // variant (test-product-2/3 have none, and stock lives on variants). Picking
      // "any test-product-%" with no ORDER BY returned whichever row Postgres saw first,
      // which changed as the seed re-upserts them and broke this setup on 2026-11-18.
      // Previous CI runs may have depleted stock, so it is topped up below.
      const { data: product } = await admin
        .from("products")
        .select("id, stock, price, product_variants(price, is_default)")
        .eq("slug", "test-product-1")
        .single();

      if (!product) {
        throw new Error(
          "test-product-1 not found in the database. Seed products before running orders tests."
        );
      }

      // Ensure stock is sufficient for order test via increment_stock RPC.
      await (admin as any).rpc("increment_stock", {
        p_product_id: product.id,
        p_qty: 50,
      });

      // Verify stock persisted on the variant
      const { data: variant } = await admin
        .from("product_variants")
        .select("on_hand")
        .eq("product_id", product.id)
        .eq("is_default", true)
        .maybeSingle();

      const availableStock = variant ? Number(variant.on_hand) : 50;
      if (availableStock < 1) {
        throw new Error(
          `Stock update failed. Expected stock >= 1, got ${availableStock} for product ${product.id}`
        );
      }

      // Verify the decrement RPC is available (it must be deployed to the Supabase instance)
      const { error: rpcErr } = await (admin as any).rpc("decrement_stock_safe", {
        p_product_id: product.id,
        p_qty: 1,
      });
      if (rpcErr) {
        if (rpcErr.code === "PGRST202") {
          console.warn(
            `[orders.test] SKIPPING: decrement_stock_safe function not found in Supabase. ` +
            `Apply the migrations in supabase/migrations to deploy it.`
          );
          throw new Error("RPC not deployed");
        }
        console.error(`[orders.test] RPC decrement_stock_safe failed:`, rpcErr);
        throw new Error("RPC test failed");
      }
      // RPC worked — restore the decremented stock
      await (admin as any).rpc("increment_stock", { p_product_id: product.id, p_qty: 1 });

      testProductId = product.id;
      const variants = ((product as any).product_variants ?? []) as any[];
      const defaultVariant = variants.find((v: any) => v.is_default) ?? variants[0];
      testProductPrice = defaultVariant ? Number(defaultVariant.price) : Number(product.price);
      console.log(`[orders.test] Using product ${product.id} (verified stock: ${availableStock})`);
    } catch (err) {
      // Only the documented "infrastructure is not deployed" case may skip. Any other error is a
      // real failure: swallowing it into a silent skip is what hid the undeclared `verify` for
      // weeks, with all five tests reporting as skipped in every CI run.
      if (err instanceof Error && err.message === "RPC not deployed") {
        console.warn(`[orders.test] Skipping: decrement_stock_safe is not deployed`);
        setupFailed = true;
        return;
      }
      console.error(`[orders.test] Setup failed:`, err);
      throw err;
    }
  });

  afterAll(async () => {
    // Restore stock that was decremented during the order test via increment_stock RPC
    if (testProductId && createdOrderId) {
      await (admin as any).rpc("increment_stock", {
        p_product_id: testProductId,
        p_qty: 20,
      });
    }
    if (session?.userId) {
      await cleanupTestUser(session.userId);
    }
  });

  it("should create an order with an authenticated user", async ({ skip }) => {
    if (setupFailed) skip();
    const res = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({
        items: [{ product_id: testProductId, quantity: 1 }],
        customer_name: "Test User",
        customer_phone: TEST_PHONE,
        delivery_address: "123 Test Street, Baku",
        displayed_total: testProductPrice,
      }),
    });

    if (res.status !== 201) {
      const errBody = await res.text();
      console.error(`[orders.test] POST /api/orders returned ${res.status}: ${errBody}`);
      console.error(`[orders.test] testProductId=${testProductId}`);
    }

    expect(res.status).toBe(201);

    const body = (await res.json()) as { success: boolean; orderId: string };
    expect(body.success).toBe(true);
    expect(body.orderId).toBeDefined();
    expect(typeof body.orderId).toBe("string");
    expect(body.orderId.length).toBeGreaterThan(0);

    createdOrderId = body.orderId;
  });

  it("should retrieve the user's order list", async ({ skip }) => {
    if (setupFailed) skip();
    const res = await fetch(`${BASE_URL}/api/profile/orders`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
      },
    });

    expect(res.status).toBe(200);

    const orders = (await res.json()) as Array<{
      id: string;
      status: string;
      user_id: string;
      order_items: unknown[];
    }>;

    expect(Array.isArray(orders)).toBe(true);
    expect(orders.length).toBeGreaterThanOrEqual(1);

    // Verify the created order is in the list
    const found = orders.find((o) => o.id === createdOrderId);
    expect(found).toBeDefined();
  });

  it("should include order ID and status in the response", async ({ skip }) => {
    if (setupFailed) skip();
    const res = await fetch(`${BASE_URL}/api/profile/orders`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
      },
    });

    expect(res.status).toBe(200);

    const orders = (await res.json()) as Array<{
      id: string;
      status: string;
    }>;

    const order = orders.find((o) => o.id === createdOrderId);
    expect(order).toBeDefined();
    expect(order!.id).toBe(createdOrderId);
    expect(order!.status).toBeDefined();
    expect(typeof order!.status).toBe("string");
    expect(order!.status).toBe("pending");
  });

  it("should return 401 for unauthenticated POST /api/orders", async ({ skip }) => {
    if (setupFailed) skip();
    const res = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ product_id: testProductId, quantity: 1 }],
        customer_name: "Test User",
        customer_phone: TEST_PHONE,
        delivery_address: "123 Test Street, Baku",
        displayed_total: testProductPrice,
      }),
    });

    expect(res.status).toBe(401);
  });

  it("should return 401 for unauthenticated GET /api/profile/orders", async ({ skip }) => {
    if (setupFailed) skip();
    const res = await fetch(`${BASE_URL}/api/profile/orders`);

    expect(res.status).toBe(401);
  });
});
