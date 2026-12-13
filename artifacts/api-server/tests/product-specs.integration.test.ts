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
let createdProductId = "";

beforeAll(async () => {
  adminSession = await loginTestUser(ORIGIN, "+994550000001");
});

afterAll(async () => {
  if (createdProductId) {
    await db.from("products").delete().eq("id", createdProductId);
  }
});

describe("Product specs integration", () => {
  it("POST /api/admin/products stores specs and GET /api/products/:id/specs returns them ordered by sort_order", async () => {
    const slug = `spec-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const createRes = await fetch(`${ORIGIN}/api/admin/products`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSession.accessToken}`,
      },
      body: JSON.stringify({
        slug,
        price: 25,
        cost_price: 10,
        specs: [
          { spec_key: "Material", spec_value: "Cotton", sort_order: 1 },
          { spec_key: "Color", spec_value: "Red", sort_order: 0 },
        ],
      }),
    });

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string };
    createdProductId = created.id;

    const specsRes = await fetch(`${ORIGIN}/api/products/${createdProductId}/specs`);
    expect(specsRes.status).toBe(200);
    const rows = (await specsRes.json()) as Array<{
      id: string;
      spec_key: string;
      spec_value: string;
      sort_order: number;
    }>;

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ spec_key: "Color", spec_value: "Red", sort_order: 0 });
    expect(rows[1]).toMatchObject({ spec_key: "Material", spec_value: "Cotton", sort_order: 1 });
  });
});
