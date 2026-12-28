import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { loginTestUser } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { DEFAULT_STORE_ID, serviceClient } from "./helpers/store.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const TEST_PHONE = "+994501234002";

const admin = serviceClient();

describe("Cart Integration Tests", () => {
  let userId: string;
  let accessToken: string;
  let testProductId: string;

  beforeAll(async () => {
    const session = await loginTestUser(BASE_URL, TEST_PHONE);
    userId = session.userId;
    accessToken = session.accessToken;

    const { data: products, error: prodErr } = await admin
      .from("products")
      .select("id")
      // Only the first store: cart_items default to it, and parallel tests create stores with products of their own.
      .eq("store_id", DEFAULT_STORE_ID)
      .limit(1)
      .single();

    if (prodErr || !products) {
      throw new Error("No products found in database. Seed data is required for cart tests.");
    }

    testProductId = products.id;
    await admin.from("cart_items").delete().eq("user_id", userId);
  });

  afterAll(async () => {
    if (userId) {
      await admin.from("cart_items").delete().eq("user_id", userId);
      await cleanupTestUser(userId);
    }
  });

  it("should add a product to cart via merge endpoint", async () => {
    const sessionId = `test-cart-add-${Date.now()}`;

    // Insert a guest cart item with a unique session ID
    const { error: insertError } = await admin
      .from("cart_items")
      .insert({
        session_id: sessionId,
        product_id: testProductId,
        quantity: 2,
      });

    expect(insertError).toBeNull();

    // Merge the guest session into the authenticated user's cart
    const res = await fetch(`${BASE_URL}/api/cart/merge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ session_id: sessionId }),
    });

    expect(res.status).toBe(200);

    const body = (await res.json()) as { merged: number };
    expect(body.merged).toBe(1);

    // Verify the item is now in the user's cart
    const cartRes = await fetch(`${BASE_URL}/api/cart`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    expect(cartRes.status).toBe(200);

    const cartItems = (await cartRes.json()) as Array<{
      id: string;
      quantity: number;
      product_id: string;
      products: { id: string } | null;
    }>;

    const addedItem = cartItems.find(
      (item) => (item.products?.id ?? item.product_id) === testProductId
    );
    expect(addedItem).toBeDefined();
    expect(addedItem!.quantity).toBeGreaterThanOrEqual(2);
  });

  it("should update cart item quantity", async () => {
    // Ensure a cart item exists for this test (self-contained)
    await admin.from("cart_items").delete().eq("user_id", userId);
    const { data: inserted, error: insertError } = await admin
      .from("cart_items")
      .insert({ user_id: userId, session_id: "test-update", product_id: testProductId, quantity: 1 })
      .select("id")
      .single();

    expect(insertError).toBeNull();
    expect(inserted).toBeDefined();
    const cartItemId = inserted!.id;

    // Update quantity
    const { error: updateError } = await admin
      .from("cart_items")
      .update({ quantity: 5 })
      .eq("id", cartItemId);

    expect(updateError).toBeNull();

    // Verify updated state via GET /api/cart
    const res = await fetch(`${BASE_URL}/api/cart`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    expect(res.status).toBe(200);

    const cartItems = (await res.json()) as Array<{
      id: string;
      quantity: number;
      products: { id: string };
    }>;

    const updatedItem = cartItems.find((item) => item.id === cartItemId);
    expect(updatedItem).toBeDefined();
    expect(updatedItem!.quantity).toBe(5);
  });

  it("should remove item from cart", async () => {
    // Ensure a cart item exists for this test (self-contained)
    await admin.from("cart_items").delete().eq("user_id", userId);
    const { data: inserted, error: insertError } = await admin
      .from("cart_items")
      .insert({ user_id: userId, session_id: "test-remove", product_id: testProductId, quantity: 1 })
      .select("id")
      .single();

    expect(insertError).toBeNull();
    expect(inserted).toBeDefined();
    const cartItemId = inserted!.id;

    // Remove the cart item
    const { error: deleteError } = await admin
      .from("cart_items")
      .delete()
      .eq("id", cartItemId);

    expect(deleteError).toBeNull();

    // Verify the item is no longer in the cart
    const res = await fetch(`${BASE_URL}/api/cart`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    expect(res.status).toBe(200);

    const cartItems = (await res.json()) as Array<{
      id: string;
      quantity: number;
      products: { id: string };
    }>;

    const removedItem = cartItems.find((item) => item.id === cartItemId);
    expect(removedItem).toBeUndefined();
  });

  it("should return updated cart state in response after merge", async () => {
    // Clean slate
    await admin.from("cart_items").delete().eq("user_id", userId);

    const sessionId = `test-cart-state-${Date.now()}`;

    const { error: insertError } = await admin
      .from("cart_items")
      .insert({
        session_id: sessionId,
        product_id: testProductId,
        quantity: 3,
      });

    expect(insertError).toBeNull();

    // Merge and verify the response confirms the merge count
    const mergeRes = await fetch(`${BASE_URL}/api/cart/merge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ session_id: sessionId }),
    });

    expect(mergeRes.status).toBe(200);

    const mergeBody = (await mergeRes.json()) as { merged: number };
    expect(mergeBody.merged).toBe(1);

    // Confirm the cart now reflects the merged item
    const cartRes = await fetch(`${BASE_URL}/api/cart`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    expect(cartRes.status).toBe(200);

    const cartItems = (await cartRes.json()) as Array<{
      id: string;
      quantity: number;
      product_id: string;
      products: { id: string } | null;
    }>;

    const mergedItem = cartItems.find(
      (item) => (item.products?.id ?? item.product_id) === testProductId
    );
    expect(mergedItem).toBeDefined();
    expect(mergedItem!.quantity).toBeGreaterThan(0);
  });

  it("should return 401 for unauthenticated cart request", async () => {
    const res = await fetch(`${BASE_URL}/api/cart`);

    expect(res.status).toBe(401);

    const body = (await res.json()) as { error: string };
    expect(body.error).toBeDefined();
  });

  it("should return 401 for unauthenticated cart merge request", async () => {
    const res = await fetch(`${BASE_URL}/api/cart/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: "some-session" }),
    });

    expect(res.status).toBe(401);

    const body = (await res.json()) as { error: string };
    expect(body.error).toBeDefined();
  });
});
