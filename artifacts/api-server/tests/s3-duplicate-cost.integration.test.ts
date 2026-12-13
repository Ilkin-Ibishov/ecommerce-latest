import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

/**
 * S3 / #315 through Express: a copied product has no cost the owner never entered, and the owner's
 * first cost on the copy becomes its opening cost, not a correction. Database rules:
 * supabase/tests/s3_duplicate_cost.test.sql.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { persistSession: false },
});

let owner: AuthSession;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${owner.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  owner = await loginTestUser(ORIGIN, generatePhone());
  const { error } = await db.from("users").update({ role: "admin" }).eq("id", owner.userId);
  if (error) throw new Error(`set role admin: ${error.message}`);
});

afterAll(async () => {
  await cleanupTestUser(owner.userId);
});

describe("S3 product copy cost (#315)", () => {
  it("a copy of a product with no cost gets none, and its first cost is its opening cost", async () => {
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { data: src, error: srcErr } = await db.from("products")
      .insert({ slug: `s315-src-${tag}`, price: 20 }).select("id").single();
    expect(srcErr).toBeNull();
    const dup = await call("POST", `/admin/products/${src!.id}/duplicate`);
    expect(dup.status).toBe(201);
    const { id: copyId } = (await dup.json()) as { id: string };
    const { data: copy } = await db.from("products").select("slug, sku").eq("id", copyId).single();
    const { data: variant } = await db.from("product_variants").select("id")
      .eq("product_id", copyId).eq("is_default", true).single();
    const noCost = await db.from("variant_costs").select("variant_id").eq("variant_id", variant!.id);
    expect(noCost.data).toEqual([]);

    const edit = await call("PATCH", `/admin/products/${copyId}`, {
      slug: copy!.slug, sku: copy!.sku ?? undefined, price: 20, cost_price: 7.5,
    });
    expect(edit.status).toBe(200);
    const { data: cost } = await db.from("variant_costs").select("cost_price, opening_cost")
      .eq("variant_id", variant!.id).single();
    expect(Number(cost!.opening_cost)).toBe(7.5);
    expect(Number(cost!.cost_price)).toBe(7.5);
    const corrections = await db.from("variant_cost_corrections").select("id").eq("variant_id", variant!.id);
    expect(corrections.data).toEqual([]);
  });
});
