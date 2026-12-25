import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { createTestStore, loginStoreAdmin, type TestStore } from "./helpers/test-store.js";
import { readJson } from "./helpers/http.js";

/**
 * Goods Receipts Post Route Integration Test (M2a F1 Fix Verification).
 *
 * Spec: docs/archive/tasks/warehouse-m2a-receiving-cost.md (§12)
 * Finding: F1 — Express route POST /admin/receipts/:id/post calling post_goods_receipt
 *          via getAdminSupabase() (service role) must succeed without 42501 Forbidden.
 *
 * Runs in CI `integration-e2e` via vitest --project api-integration.
 * Requires live Supabase credentials and a running API server on port 5000.
 *
 * The file works in a store of its own (#317): on the first store it answered 409 now and then beside the other
 * stock files, which post receipts, counts and sales there at the same moment.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

describe("Goods Receipts Post Route & Service-Role RPC (api-integration)", () => {
  let store: TestStore;
  let adminSession: AuthSession | null = null;
  let testVariantId: string;
  let testProductId: string;
  let testSupplierId: string;
  let testReceiptId: string;

  beforeAll(async () => {
    store = await createTestStore("receipt-post");
    const db = store.db;

    // 1. Provision an admin session for testing the Express route
    adminSession = await loginStoreAdmin(ORIGIN, store);

    // 2. Create prerequisite supplier, product, variant
    const { data: supplier, error: supErr } = await db
      .from("suppliers")
      .insert({ name: `Test Supplier ${Date.now()}` })
      .select("id")
      .single();
    if (supErr || !supplier) throw new Error(`Failed to create test supplier: ${supErr?.message}`);
    testSupplierId = supplier.id;

    const { data: product, error: prodErr } = await db
      .from("products")
      .insert({ slug: `receipt-int-${Date.now()}`, price: 25.0, stock: 0 })
      .select("id")
      .single();
    if (prodErr || !product) throw new Error(`Failed to create test product: ${prodErr?.message}`);
    testProductId = product.id;

    const { data: variant, error: varErr } = await db
      .from("product_variants")
      .insert({ product_id: testProductId, sku: `RCPT-INT-${Date.now()}`, price: 25.0, on_hand: 0 })
      .select("id")
      .single();
    if (varErr || !variant) throw new Error(`Failed to create test variant: ${varErr?.message}`);
    testVariantId = variant.id;

    // 3. Create draft receipt and line with cost
    const { data: receipt, error: rcptErr } = await db
      .from("goods_receipts")
      .insert({
        receipt_number: `GR-INT-${Date.now()}`,
        supplier_id: testSupplierId,
        status: "draft",
        created_by: adminSession.userId,
      })
      .select("id")
      .single();
    if (rcptErr || !receipt) throw new Error(`Failed to create test receipt: ${rcptErr?.message}`);
    testReceiptId = receipt.id;

    const { data: line, error: lineErr } = await db
      .from("goods_receipt_lines")
      .insert({
        receipt_id: testReceiptId,
        variant_id: testVariantId,
        quantity: 10,
        sort_order: 0,
      })
      .select("id")
      .single();
    if (lineErr || !line) throw new Error(`Failed to create test line: ${lineErr?.message}`);

    const { error: costErr } = await db
      .from("goods_receipt_line_costs")
      .insert({ line_id: line.id, unit_cost: 15.5 });
    if (costErr) throw new Error(`Failed to create test line cost: ${costErr.message}`);
  });

  afterAll(async () => {
    if (!store) return;
    const db = store.db;
    // Deletion order matters: goods_receipt_line_costs and stock_movement_costs
    // are children of goods_receipt_lines / stock_movements respectively, with
    // no ON DELETE CASCADE (the ledger tables are deliberately append-only/
    // restrict-by-default). The posted movement can never be deleted
    // (trg_stock_movements_immutable), so its rows stay behind in the test store.
    if (testReceiptId) {
      const { data: lines } = await db.from("goods_receipt_lines").select("id").eq("receipt_id", testReceiptId);
      const lineIds = (lines ?? []).map((l) => l.id);
      if (lineIds.length > 0) {
        await db.from("goods_receipt_line_costs").delete().in("line_id", lineIds);
      }
      await db.from("goods_receipt_lines").delete().eq("receipt_id", testReceiptId);
      await db.from("goods_receipts").delete().eq("id", testReceiptId);
    }
    if (testVariantId) {
      const { data: movements } = await db.from("stock_movements").select("id").eq("variant_id", testVariantId);
      const movementIds = (movements ?? []).map((m) => m.id);
      if (movementIds.length > 0) {
        await db.from("stock_movement_costs").delete().in("movement_id", movementIds);
      }
      await db.from("stock_movements").delete().eq("variant_id", testVariantId);
      await db.from("variant_costs").delete().eq("variant_id", testVariantId);
      await db.from("product_variants").delete().eq("id", testVariantId);
    }
    if (testProductId) {
      await db.from("products").delete().eq("id", testProductId);
    }
    if (testSupplierId) {
      await db.from("suppliers").delete().eq("id", testSupplierId);
    }
    if (adminSession) {
      await cleanupTestUser(adminSession.userId);
    }
    await store.remove();
  });

  it("posts receipt through Express route and asserts ledger movements exist without 42501", async () => {
    const postRes = await fetch(`${ORIGIN}/api/admin/receipts/${testReceiptId}/post`, {
      method: "POST",
      headers: {
        ...store.headers,
        Authorization: `Bearer ${adminSession!.accessToken}`,
        "Content-Type": "application/json",
      },
    });

    expect(postRes.status).toBe(200);
    const postJson = await readJson(postRes);
    expect(postJson).toEqual({ success: true });

    // Assert receipt is posted
    const { data: updatedRcpt } = await store.db
      .from("goods_receipts")
      .select("status, transaction_id, posted_by")
      .eq("id", testReceiptId)
      .single();
    expect(updatedRcpt?.status).toBe("posted");
    expect(updatedRcpt?.posted_by).toBe(adminSession!.userId);
    expect(updatedRcpt?.transaction_id).toBeTruthy();

    // Assert immutable ledger movements exist and match
    const { data: movements } = await store.db
      .from("stock_movements")
      .select("variant_id, quantity_delta, reason, reference_type, actor_id, transaction_id")
      .eq("transaction_id", updatedRcpt!.transaction_id!);

    expect(movements?.length).toBe(1);
    expect(movements![0].variant_id).toBe(testVariantId);
    expect(Number(movements![0].quantity_delta)).toBe(10);
    expect(movements![0].reason).toBe("goods_receipt");
    expect(movements![0].reference_type).toBe("goods_receipt_line");
    expect(movements![0].actor_id).toBe(adminSession!.userId);
  });

  it("direct service-role RPC call succeeds without auth.uid() dependency", async () => {
    // Calling post_goods_receipt directly through service client verifies no 42501 Forbidden
    // against already posted receipt, raising business ST003 (already posted) instead of 42501.
    const { error } = await store.db.rpc("post_goods_receipt", {
      p_receipt_id: testReceiptId,
      p_actor_id: adminSession!.userId,
    });

    expect(error).toBeTruthy();
    // Error must be business logic ST003 (already posted), NOT 42501 Forbidden
    expect(error?.code).toBe("ST003");
  });

  it("direct service-role RPC call rejects missing actor_id with ST007", async () => {
    const { error } = await store.db.rpc("post_goods_receipt", {
      p_receipt_id: testReceiptId,
      // The generated args type the actor as a string; this test sends the null a careless caller could send.
      p_actor_id: null as unknown as string,
    });

    expect(error).toBeTruthy();
    expect(error?.code).toBe("ST007");
  });
});
