import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";

// #715: every order gets a running number per store from 1001, given by the database, so orders placed at the same
// moment never share one. The customer's pages show it, and the old links (the id's first 8 characters) keep working.
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

let store: TestStore;
let session: AuthSession;

beforeAll(async () => {
  store = await createTestStore("order-number");
  session = await loginTestUser(ORIGIN, generatePhone(), store.headers);
});

afterAll(async () => {
  if (session) await cleanupTestUser(session.userId);
  await store?.remove();
});

const order = (i: number) => ({
  user_id: session.userId,
  customer_name: `N${i}`,
  customer_phone: session.phone,
  delivery_address: "Baku",
  subtotal_azn: 5,
  discount_azn: 0,
  total_azn: 5,
});

describe("#715 order numbers", () => {
  it("orders placed at the same moment get different numbers, from 1001 in a new store", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => store.db.from("orders").insert(order(i)).select("id, order_number").single()),
    );
    for (const r of results) expect(r.error).toBeNull();
    const numbers = results.map((r) => Number(r.data!.order_number)).sort((a, b) => a - b);
    expect(numbers).toEqual([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]);
  });

  it("the tracking page answers with the number, by the old short link and by the id", async () => {
    const { data: first, error } = await store.db
      .from("orders").select("id, order_number").eq("store_id", store.id).eq("order_number", 1001).single();
    expect(error).toBeNull();
    const headers = { ...store.headers, Authorization: `Bearer ${session.accessToken}` };
    for (const ref of [first!.id.slice(0, 8), first!.id]) {
      const res = await fetch(`${ORIGIN}/api/profile/orders/${ref}`, { headers });
      expect(res.status).toBe(200);
      expect((await res.json()) as { order_number: number }).toMatchObject({ id: first!.id, order_number: 1001 });
    }
  });
});
