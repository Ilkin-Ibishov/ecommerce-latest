import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { loginTestUser, type AuthSession } from "./helpers/auth";

const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const db = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { persistSession: false },
});

let adminSession: AuthSession;
const createdProductIds: string[] = [];

beforeAll(async () => {
  adminSession = await loginTestUser(ORIGIN, "+994550000001");
});

afterAll(async () => {
  if (createdProductIds.length > 0) {
    await db.from("products").delete().in("id", createdProductIds);
  }
});

describe("SF-02/AD-01 Admin product price validation integration", () => {
  it("POST /api/admin/products rejects price <= 0 and original_price <= 0 with 400 { error }", async () => {
    const slugBase = `price-val-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    for (const badPrice of [0, -10]) {
      const res = await fetch(`${ORIGIN}/api/admin/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminSession.accessToken}`,
        },
        body: JSON.stringify({ slug: `${slugBase}-${badPrice}`, price: badPrice }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: unknown };
      expect(typeof body.error).toBe("string");
    }

    const badOrigRes = await fetch(`${ORIGIN}/api/admin/products`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSession.accessToken}`,
      },
      body: JSON.stringify({ slug: `${slugBase}-orig0`, price: 10, original_price: 0 }),
    });
    expect(badOrigRes.status).toBe(400);
    const badOrigBody = (await badOrigRes.json()) as { error?: unknown };
    expect(typeof badOrigBody.error).toBe("string");
  });

  it("PATCH /api/admin/products/:id rejects price <= 0 and original_price <= 0 with 400 { error }", async () => {
    const slug = `price-upd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const createRes = await fetch(`${ORIGIN}/api/admin/products`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSession.accessToken}`,
      },
      body: JSON.stringify({ slug, price: 25, cost_price: 10 }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string };
    createdProductIds.push(created.id);

    for (const payload of [
      { slug, price: 0 },
      { slug, price: -5 },
      { slug, price: 25, original_price: 0 },
      { slug, price: 25, original_price: -1 },
    ]) {
      const res = await fetch(`${ORIGIN}/api/admin/products/${created.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminSession.accessToken}`,
        },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: unknown };
      expect(typeof body.error).toBe("string");
    }
  });
});
