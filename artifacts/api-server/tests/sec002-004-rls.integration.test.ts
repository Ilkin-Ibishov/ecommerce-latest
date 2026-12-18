import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

const admin: SupabaseClient<Database> = createClient<Database>(
  SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
    auth: { autoRefreshToken: false, persistSession: false },
  },
);

function anonClient(): SupabaseClient<Database> {
  return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe("SEC-002 RLS integration: size_guides not client-writable", () => {
  let categoryIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const sizeGuideIds = new Set<string>();

  beforeAll(async () => {
    categoryIds = [];
    while (categoryIds.length < 3) {
      const slug = `test-cat-rls-${Date.now()}-${categoryIds.length}`;
      const { data: created, error: catErr } = await admin
        .from("categories")
        .insert({ slug })
        .select("id")
        .single();
      if (catErr || !created) {
        throw new Error(`[SEC-002] failed creating category: ${catErr?.message}`);
      }
      categoryIds.push(created.id);
      createdCategoryIds.push(created.id);
    }
  });

  afterAll(async () => {
    if (sizeGuideIds.size > 0) {
      await admin.from("size_guides").delete().in("id", Array.from(sizeGuideIds));
    }
    if (createdCategoryIds.length > 0) {
      await admin.from("size_guides").delete().in("category_id", createdCategoryIds);
      await admin.from("categories").delete().in("id", createdCategoryIds);
    }
  });

  it("anon INSERT into size_guides is rejected at the RLS layer (42501)", async () => {
    const anon = anonClient();
    const { data, error } = await anon
      .from("size_guides")
      .insert({ category_id: categoryIds[0], headers: [], rows: [], measurement_unit: "cm" })
      .select("id");

    const persistedId = data?.[0]?.id;
    if (persistedId) sizeGuideIds.add(persistedId);

    const { data: persisted } = persistedId
      ? await admin.from("size_guides").select("id").eq("id", persistedId).maybeSingle()
      : { data: null };

    expect(persisted).toBeNull();
    if (error) expect(error.code).toBe("42501");
    else expect(data ?? []).toEqual([]);
  });

  it("anon UPDATE of an existing size_guides row is rejected / has no effect", async () => {
    const { data: seeded, error: seedErr } = await admin
      .from("size_guides")
      .insert({ category_id: categoryIds[1], headers: [], rows: [], measurement_unit: "cm" })
      .select("id")
      .single();
    if (seedErr || !seeded) throw new Error(`[SEC-002] seed failed: ${seedErr?.message}`);
    sizeGuideIds.add(seeded.id);

    const anon = anonClient();
    const { error } = await anon
      .from("size_guides")
      .update({ measurement_unit: "in" })
      .eq("id", seeded.id)
      .select("id");

    const { data: after } = await admin
      .from("size_guides")
      .select("measurement_unit")
      .eq("id", seeded.id)
      .single();

    expect(after?.measurement_unit).toBe("cm");
    if (error) expect(error.code).toBe("42501");
  });

  it("anon DELETE of an existing size_guides row is rejected / has no effect", async () => {
    const { data: seeded, error: seedErr } = await admin
      .from("size_guides")
      .insert({ category_id: categoryIds[2], headers: [], rows: [], measurement_unit: "cm" })
      .select("id")
      .single();
    if (seedErr || !seeded) throw new Error(`[SEC-002] seed failed: ${seedErr?.message}`);
    sizeGuideIds.add(seeded.id);

    const anon = anonClient();
    const { error } = await anon.from("size_guides").delete().eq("id", seeded.id).select("id");

    const { data: after } = await admin
      .from("size_guides")
      .select("id")
      .eq("id", seeded.id)
      .maybeSingle();

    expect(after?.id).toBe(seeded.id);
    if (error) expect(error.code).toBe("42501");
  });
});

describe("SEC-003 RLS integration: coupons not anon-readable", () => {
  let hasActiveCoupons = false;

  beforeAll(async () => {
    const { count } = await admin
      .from("coupons")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true);
    hasActiveCoupons = (count ?? 0) > 0;
  });

  it("anon SELECT on coupons returns no rows", async () => {
    expect(hasActiveCoupons).toBe(true);

    const anon = anonClient();
    const { data, error } = await anon
      .from("coupons")
      .select("code, discount_type, discount_value, min_order_amount, max_uses");

    expect(error).toBeNull();
    expect(data ?? []).toEqual([]);
  });
});
