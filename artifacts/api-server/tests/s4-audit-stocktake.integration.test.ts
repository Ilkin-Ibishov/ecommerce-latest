import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { serviceClient } from "./helpers/store.js";
import { readJson } from "./helpers/http.js";

/**
 * S4 audit findings 1, 2 and 4 through Express: a full count's confirm carries each item with its quantity, an
 * opening cost of 0 needs the "pulsuz" tick, and an item that already has a cost takes no opening cost. Nothing is
 * posted here: a full count would zero other tests' items in the shared store, and an opening count posts once a
 * store. The ledger side is proven in supabase/tests/s4_stocktake_opening_cost.test.sql and
 * s4_stocktake_confirm_zones.test.sql. Needs the API server (CI integration-e2e).
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A variant with `onHand` units; with a cost it gets an opening cost first. */
async function variant(onHand: number, cost: number | null): Promise<string> {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { data: product, error: pErr } = await db
    .from("products").insert({ slug: `fixture-s4audit-${stamp}`, price: 10, stock: 0, sort_order: 1_000_000 }).select("id").single();
  if (pErr || !product) throw new Error(`product: ${pErr?.message}`);
  await db.from("product_translations").insert({ product_id: product.id, lang_code: "az", title: `Audit məhsulu ${stamp}` });
  const { data: v, error: vErr } = await db
    .from("product_variants").insert({ product_id: product.id, sku: `FIX-AUD-${stamp}`, price: 10, on_hand: 0, is_default: true }).select("id").single();
  if (vErr || !v) throw new Error(`variant: ${vErr?.message}`);
  if (cost !== null) {
    const { error } = await db.rpc("set_opening_cost", { p_variant_id: v.id, p_cost: cost, p_is_free: false });
    if (error) throw new Error(`opening cost: ${error.message}`);
  }
  if (onHand > 0) {
    const { error } = await db.from("stock_movements").insert({
      variant_id: v.id, quantity_delta: onHand, reason: "opening_balance", reference_type: "manual", actor_id: session.userId,
    });
    if (error) throw new Error(`opening balance: ${error.message}`);
  }
  return v.id;
}

async function draft(kind: { is_full?: boolean; is_opening_count?: boolean }, lines: Array<[string, number]>): Promise<string> {
  const res = await call("POST", "/admin/stocktakes", { title: `Audit ${Date.now()}`, ...kind });
  expect(res.status).toBe(201);
  const id = (await readJson(res)).id as string;
  for (const [variant_id, counted_quantity] of lines) {
    expect((await call("POST", `/admin/stocktakes/${id}/lines`, { variant_id, counted_quantity })).status).toBe(201);
  }
  return id;
}

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  expect((await db.from("users").update({ role: "admin" }).eq("id", session.userId)).error).toBeNull();
});

afterAll(async () => {
  if (!session) return;
  await db.from("users").update({ role: "customer" }).eq("id", session.userId);
  await cleanupTestUser(session.userId);
});

describe("S4 audit: counts and costs through the API", () => {
  it("finding 2: the full count's confirm must carry each item with the quantity the owner saw", async () => {
    const counted = await variant(3, 5);
    const missed = await variant(2, 5);
    const id = await draft({ is_full: true }, [[counted, 3]]);

    const bare = await call("POST", `/admin/stocktakes/${id}/post`, { confirmed_uncounted: [missed] });
    expect(bare.status).toBe(400);

    const list = (await readJson(await call("GET", `/admin/stocktakes/${id}/uncounted`))).items as Array<{ variant_id: string; on_hand: number }>;
    const seen = list.map((i) => ({ variant_id: i.variant_id, on_hand: i.variant_id === missed ? 1 : i.on_hand }));
    const changed = await call("POST", `/admin/stocktakes/${id}/post`, { confirmed_uncounted: seen });
    expect(changed.status).toBe(409);
    const body = await readJson<{ items: Array<{ variant_id: string }> }>(changed);
    expect(body).toMatchObject({ error: "uncounted_not_confirmed", code: "ST082" });
    expect(body.items.find((i: { variant_id: string }) => i.variant_id === missed)).toMatchObject({ on_hand: 2 });

    expect((await call("DELETE", `/admin/stocktakes/${id}`)).status).toBeLessThan(300);
  });

  it("findings 1 and 4: an opening cost of 0 needs the tick; an item with a cost takes none", async () => {
    const fresh = await variant(0, null);
    const costed = await variant(0, 5);
    const id = await draft({ is_opening_count: true }, [[fresh, 4], [costed, 2]]);
    const save = (costs: unknown[]) => call("POST", `/admin/stocktakes/${id}/opening-costs`, { costs });

    const noTick = await save([{ variant_id: fresh, opening_unit_cost: 0 }]);
    expect(noTick.status).toBe(400);
    expect(await readJson(noTick)).toMatchObject({ code: "ST061", items: [expect.objectContaining({ variant_id: fresh })] });

    const overCost = await save([{ variant_id: costed, opening_unit_cost: 9 }]);
    expect(overCost.status).toBe(409);
    expect(await readJson(overCost)).toMatchObject({ code: "ST062", items: [expect.objectContaining({ variant_id: costed })] });

    expect((await save([{ variant_id: fresh, opening_unit_cost: 0, cost_is_free: true }])).status).toBe(200);
    const { data: row } = await db.from("stocktake_opening_costs").select("opening_unit_cost, cost_is_free")
      .eq("stocktake_id", id).eq("variant_id", fresh).single();
    expect(row).toMatchObject({ cost_is_free: true });
    expect(Number(row!.opening_unit_cost)).toBe(0);

    const review = await readJson<{ items: Array<{ variant_id: string }> }>(await call("GET", `/admin/stocktakes/${id}/variance`));
    const byId = (v: string) => review.items.find((i: { variant_id: string }) => i.variant_id === v);
    expect(byId(fresh)).toMatchObject({ has_cost: false, opening_cost_is_free: true });
    expect(byId(costed)).toMatchObject({ has_cost: true, unit_cost: 5 });

    expect((await call("DELETE", `/admin/stocktakes/${id}`)).status).toBeLessThan(300);
  });
});
