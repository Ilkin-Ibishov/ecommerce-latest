import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

function serviceClient(): SupabaseClient<Database> {
  return createClient<Database>(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function anonClient(): SupabaseClient<Database> {
  return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe("SEC-002 preservation: size_guides public read + service-role write", () => {
  const admin = serviceClient();
  let categoryId: string;
  let insertedId: string;

  beforeAll(async () => {
    const { data: category, error } = await admin
      .from("categories")
      .insert({ slug: `test-cat-preserve-${Date.now()}` })
      .select("id")
      .single();
    if (error || !category) throw new Error(`[SEC-002] failed creating category: ${error?.message}`);
    categoryId = category.id;
  });

  afterAll(async () => {
    if (insertedId) await admin.from("size_guides").delete().eq("id", insertedId);
    if (categoryId) await admin.from("categories").delete().eq("id", categoryId);
  });

  it("service-role insert persists and public anon-key select returns the row", async () => {
    const { data: created, error: insErr } = await admin
      .from("size_guides")
      .insert({
        category_id: categoryId,
        headers: ["Size", "Chest", "Waist"],
        rows: [["S", "90", "70"]],
        measurement_unit: "cm",
      })
      .select("id, category_id")
      .single();

    expect(insErr).toBeNull();
    expect(created?.id).toBeTruthy();
    insertedId = created!.id;

    const anon = anonClient();
    const { data, error } = await anon.from("size_guides").select("id, category_id").eq("id", insertedId);

    expect(error).toBeNull();
    expect((data ?? []).some((row) => row.id === insertedId)).toBe(true);
  });
});

describe("SEC-003 preservation: admin coupon list and WELCOME10 validation", () => {
  const admin = serviceClient();
  let createdCouponId: string | null = null;

  beforeAll(async () => {
    const { data: existing } = await admin
      .from("coupons")
      .select("id")
      .eq("code", "WELCOME10")
      .maybeSingle();
    if (!existing) {
      const { data: created, error } = await admin
        .from("coupons")
        .insert({
          code: "WELCOME10",
          discount_type: "percentage",
          discount_value: 10,
          min_order_amount: 50,
          is_active: true,
        })
        .select("id")
        .single();
      if (error || !created) throw new Error(`[SEC-003] failed creating WELCOME10: ${error?.message}`);
      createdCouponId = created.id;
    }
  });

  afterAll(async () => {
    if (createdCouponId) await admin.from("coupons").delete().eq("id", createdCouponId);
  });

  it("service-role select returns coupon list including WELCOME10", async () => {
    const { data, error } = await admin
      .from("coupons")
      .select("id, code, discount_type, discount_value, is_active")
      .order("created_at", { ascending: false });

    expect(error).toBeNull();
    expect((data ?? []).some((c) => c.code === "WELCOME10")).toBe(true);
  });

  it("POST /api/coupons/validate validates WELCOME10 and returns 10% discount", async () => {
    const res = await fetch(`${BASE_URL}/api/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "WELCOME10", subtotal: 100 }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      code: string;
      discount_type: string;
      discount_value: number;
      discount_amount: number;
    };
    expect(body.code).toBe("WELCOME10");
    expect(body.discount_type).toBe("percentage");
    expect(Number(body.discount_value)).toBe(10);
    expect(body.discount_amount).toBe(10);
  });
});
