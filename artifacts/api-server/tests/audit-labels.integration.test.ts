// #651, #652: a "Kim nə etdi" line keeps old → new values and the name of what changed, also after a delete.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { createTestStore, loginStoreAdmin, type TestStore } from "./helpers/test-store.js";

const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

let store: TestStore;
let adminSession: AuthSession;

async function send(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  const res = await fetch(`${ORIGIN}/api/admin/products${path}`, {
    method,
    headers: { ...store.headers, "Content-Type": "application/json", Authorization: `Bearer ${adminSession.accessToken}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as { id?: string; error?: unknown } };
}

/** The audit write is not awaited by the route, so poll for the line. */
async function auditLine(action: string, entityId: string): Promise<Record<string, unknown> | null> {
  for (let i = 0; i < 30; i++) {
    const { data } = await store.db.from("audit_log").select("changes").eq("action", action).eq("entity_id", entityId);
    if (data && data.length > 0) return data[0]!.changes as Record<string, unknown>;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

beforeAll(async () => {
  store = await createTestStore("audit-labels");
  adminSession = await loginStoreAdmin(ORIGIN, store);
});

afterAll(async () => {
  if (adminSession) await cleanupTestUser(adminSession.userId);
  await store?.remove();
});

describe("audit lines keep old → new and the target's name", () => {
  it("a price change keeps the old price and the product title", async () => {
    const slug = `audit-price-${Date.now()}`;
    const created = await send("POST", "", {
      slug, price: 45, cost_price: 10, translations: [{ lang_code: "az", title: "Qırmızı qutu" }],
    });
    expect(created.status).toBe(201);
    const id = created.body.id!;

    const res = await send("PATCH", `/${id}/price`, { price: 39 });
    expect(res.status).toBe(200);
    const line = await auditLine("update_product_price", id);
    expect(line).toMatchObject({ label: "Qırmızı qutu", changes: { price: [45, 39] } });
  });

  it("a product edit logs only the changed fields", async () => {
    const slug = `audit-edit-${Date.now()}`;
    const created = await send("POST", "", {
      slug, price: 20, cost_price: 5, translations: [{ lang_code: "az", title: "Mavi qutu" }],
    });
    const id = created.body.id!;
    const res = await send("PATCH", `/${id}`, {
      slug, price: 20, cost_price: 5, translations: [{ lang_code: "az", title: "Göy qutu" }],
    });
    expect(res.status).toBe(200);
    const line = await auditLine("update_product", id);
    expect(line).toMatchObject({ label: "Göy qutu", changes: { "title.az": ["Mavi qutu", "Göy qutu"] } });
    expect(Object.keys((line?.changes ?? {}) as object)).toEqual(["title.az"]);
  });

  it("a deleted product keeps its name, SKU and price", async () => {
    const slug = `audit-del-${Date.now()}`;
    const created = await send("POST", "", {
      slug, price: 12, sku: `DEL-${Date.now()}`, cost_price: 3, translations: [{ lang_code: "az", title: "Silinəcək qutu" }],
    });
    const id = created.body.id!;
    const res = await send("DELETE", `/${id}`);
    expect(res.status).toBe(200);
    const line = await auditLine("delete_product", id);
    expect(line).toMatchObject({ label: "Silinəcək qutu", price: 12 });
    expect(typeof line?.sku).toBe("string");
  });
});
