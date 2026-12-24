import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";

/**
 * Row level security on `users` and `orders`, read straight through PostgREST with the public anon key, the way a
 * browser could. The API uses the service role and its own store filter, so the API tests stay green when RLS is
 * off; these tests do not. Checked on Dec 21: with `alter table … disable row level security` on either table, every
 * other integration test still passed while the anon key read every user and order.
 * Positive control: each customer reads their own row, so an empty answer means "refused", not "broken query".
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
let store: TestStore;
let alice: AuthSession;
let bob: AuthSession;
let orderId = "";

/** A PostgREST client with the anon key, signed in as `token` when given, for the test store. */
function browser(token?: string) {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { "x-store-id": store.id, ...(token ? { Authorization: `Bearer ${token}` } : {}) } },
  });
}

/** Rows the client may see, with "permission denied" (42501) counted as none. */
async function visible(client: ReturnType<typeof browser>, table: "users" | "orders", id: string) {
  const { data, error } = await client.from(table).select("id").eq("id", id);
  if (error) {
    expect(error.code, error.message).toBe("42501");
    return [];
  }
  return data ?? [];
}

beforeAll(async () => {
  store = await createTestStore("rls");
  [alice, bob] = await Promise.all([0, 1].map(() => loginTestUser(ORIGIN, generatePhone(), store.headers)));
  const order = await store.db
    .from("orders")
    .insert({
      store_id: store.id, user_id: alice.userId, customer_name: "Alice RLS", customer_phone: alice.phone,
      delivery_address: "Bakı, test", subtotal_azn: 10, total_azn: 10,
    })
    .select("id")
    .single();
  expect(order.error).toBeNull();
  orderId = order.data!.id;
});

afterAll(async () => {
  if (orderId) await store.db.from("orders").delete().eq("id", orderId);
  for (const who of [alice, bob]) if (who) await cleanupTestUser(who.userId);
  await store.remove();
});

describe("RLS: users and orders read straight from the database", () => {
  it("the owner of the row reads it (positive control)", async () => {
    expect(await visible(browser(alice.accessToken), "users", alice.userId)).toEqual([{ id: alice.userId }]);
    expect(await visible(browser(alice.accessToken), "orders", orderId)).toEqual([{ id: orderId }]);
  });

  it("the anon key reads no user and no order", async () => {
    expect(await visible(browser(), "users", alice.userId)).toEqual([]);
    expect(await visible(browser(), "orders", orderId)).toEqual([]);
  });

  it("another customer of the same store reads neither", async () => {
    expect(await visible(browser(bob.accessToken), "users", alice.userId)).toEqual([]);
    expect(await visible(browser(bob.accessToken), "orders", orderId)).toEqual([]);
  });
});
