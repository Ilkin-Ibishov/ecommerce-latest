import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PERMISSIONS, isPermission, type Permission } from "@workspace/common";
import { ROUTE_PERMISSIONS, permits } from "../../src/lib/route-permissions";
import { ROUTE_GUARDS } from "./route-guard-table";

/**
 * #538 T2 (docs/design-notes/rbac-v1.md §5.2, §15.1), route level: a Seller gets the same answer as a pre-F2 `staff`
 * member on every team route. The old answer is the frozen role table (route-guard-table.ts): "seller" routes let
 * staff through, "owner" routes refused them. The new answer is ROUTE_PERMISSIONS evaluated against the Seller
 * template, read from the catalog seed. The owner passes every route (T4). Inline rules inside a handler (§4.3, §9.2)
 * keep the same split by mapping each limit to a key the Seller lacks; they are covered by the handler tests.
 */
const seed = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations/20261221100000_rbac_catalog.sql"),
  "utf8",
);

function templates(): Map<string, Set<Permission>> {
  const block = seed.slice(seed.indexOf("INSERT INTO public.role_template_permissions"));
  const out = new Map<string, Set<Permission>>();
  for (const m of block.matchAll(/\('([a-z_]+)',\s*ARRAY\[([^\]]*)\]\)/g)) {
    const keys = [...m[2].matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((k) => k[1]).filter(isPermission);
    out.set(m[1], new Set(keys));
  }
  return out;
}

const TEMPLATES = templates();
const SELLER = TEMPLATES.get("seller") ?? new Set<Permission>();
const holder = (keys: ReadonlySet<Permission>) => ({ owner: false, has: (p: Permission) => keys.has(p) });

// The old table writes an array path joined by ","; each path is its own route now (admin/margins.ts).
const OLD = Object.entries(ROUTE_GUARDS).flatMap(([key, guard]) => {
  const [method, paths] = [key.slice(0, key.indexOf(" ")), key.slice(key.indexOf(" ") + 1)];
  return paths.split(",").map((path) => ({ key: `${method} ${path}`, guard }));
});

// Routes added after the frozen table; each is listed with why it is not compared.
const NEW_ROUTES: Record<string, string> = {
  "GET /admin/me": "§13.1 session, TEAM",
  // #542 §13.2, §13.3: the Seller holds neither employees.view nor employees.manage, so none of these opens to it.
  "GET /admin/permissions": "employees.view",
  "GET /admin/role-templates": "employees.view",
  "GET /admin/roles": "employees.view",
  "POST /admin/roles": "OWNER",
  "PUT /admin/roles/:id": "OWNER",
  "DELETE /admin/roles/:id": "OWNER",
  "PUT /admin/users/:id/store-role": "employees.manage",
  "PATCH /admin/users/:id": "employees.manage",
  // #578 the till's favourites: a Seller sees them, whoever manages products edits them.
  "GET /admin/counter/favorites": "counter.view",
  "POST /admin/counter/favorites": "products.manage",
  "DELETE /admin/counter/favorites/:productId": "products.manage",
  // TILL-1: the till's left menu and its lists, a read like the till's search.
  "GET /admin/counter/catalog": "counter.view",
  "POST /admin/counter/lookup": "counter.view",
  // A new draft from a reversed goods receipt: whoever may type a receipt may take its lines over (owner, 2026-12-23).
  "POST /admin/receipts/:id/copy": "stock.manage",
  // #614: agreed delivery or pickup window set/edited by staff managing orders until shipped (pickup: delivered).
  "PATCH /admin/orders/:id/delivery-window": "orders.manage",
  "GET /admin/orders/:id/delivery-window/history": "orders.view",
  // #658: hiding, archiving and restoring products is a catalog change.
  "PATCH /admin/products/bulk-status": "products.manage",
  // #506, #508: closed days and hours are store settings, so they stay with the owner.
  "GET /admin/delivery-schedule": "OWNER",
  "POST /admin/delivery-schedule/closed-days": "OWNER",
  "DELETE /admin/delivery-schedule/closed-days/:day": "OWNER",
  "POST /admin/delivery-schedule/slots": "OWNER",
  "PATCH /admin/delivery-schedule/slots/:id": "OWNER",
  "DELETE /admin/delivery-schedule/slots/:id": "OWNER",
  // #615 Part E: the monthly WhatsApp counts sit beside the store's WhatsApp settings, so they stay with the owner.
  "GET /admin/settings/whatsapp/usage": "OWNER",
  // Evolution API v2 QR pairing sits beside the store's WhatsApp settings, owner-only.
  "POST /admin/settings/whatsapp/connect": "OWNER",
  // #754: product option types and values belong to catalog management.
  "POST /admin/products/:id/options": "products.manage",
  "POST /admin/options/:optionTypeId/values": "products.manage",
  "DELETE /admin/options/:optionTypeId": "products.manage",
  "DELETE /admin/option-values/:valueId": "products.manage",
  // #754 Phase 4: variant lifecycle and image-variant assignment belong to catalog management.
  "POST /admin/variants/:id/set-default": "products.manage",
  "POST /admin/variants/:id/archive": "products.manage",
  "POST /admin/variants/:id/restore": "products.manage",
  "PATCH /admin/products/:id/images/:imageId": "products.manage",
  // #785: renaming options and deleting a variant without history are catalog changes.
  "PATCH /admin/options/:optionTypeId": "products.manage",
  "PATCH /admin/option-values/:valueId": "products.manage",
  "DELETE /admin/variants/:id": "products.manage",
  // #890: the Today screen in one request; the page needs money.view, which a Seller does not hold.
  "GET /admin/today": "money.view",
  // #939: the product page's "Alış" panel reads posted goods receipts, which a Seller already reads on GET /admin/receipts.
  "GET /admin/products/:id/purchases": "stock.view",
  // #958: staff results and bonuses. A Seller has no money.view; every team member may read their own results.
  "GET /admin/team/results": "money.view",
  "GET /admin/team/bonuses": "money.view",
  "GET /admin/team/bonus-rules": "OWNER",
  "GET /admin/me/results": "TEAM",
};

describe("Seller = pre-F2 staff on every route (#538 T2)", () => {
  it("reads the seven Seller keys of §5.1 from the seed", () => {
    expect([...SELLER].sort()).toEqual(
      ["counter.manage", "counter.view", "orders.manage", "orders.view", "reviews.moderate", "stock.manage", "stock.view"],
    );
  });

  it("compares every route of the old table and every route of the registry", () => {
    expect(OLD).toHaveLength(227); // 233 until the web image search route was removed (2026-12-22), 232 until the
    // old till bundles' five API routes were removed (#341)
    const compared = new Set(OLD.map((r) => r.key));
    expect(Object.keys(ROUTE_PERMISSIONS).filter((k) => !compared.has(k)).sort()).toEqual(Object.keys(NEW_ROUTES).sort());
    expect(OLD.filter((r) => ROUTE_PERMISSIONS[r.key] === undefined).map((r) => r.key)).toEqual([]);
  });

  it("opens none of the routes added after the table to a Seller, except the session (#542), the till's favourites (#578), its left menu (TILL-1), the POST twin of its search, the copy of a reversed receipt and a product's purchases (#939)", () => {
    expect(Object.entries(NEW_ROUTES).map(([k]) => `${k}: ${ROUTE_PERMISSIONS[k]}`)).toEqual(
      Object.entries(NEW_ROUTES).map(([k, e]) => `${k}: ${e === "§13.1 session, TEAM" ? "TEAM" : e}`),
    );
    const opened = Object.keys(NEW_ROUTES).filter((k) => permits(ROUTE_PERMISSIONS[k], holder(SELLER)));
    expect(opened).toEqual(["GET /admin/me", "GET /admin/counter/favorites", "GET /admin/counter/catalog", "POST /admin/counter/lookup", "POST /admin/receipts/:id/copy", "PATCH /admin/orders/:id/delivery-window", "GET /admin/orders/:id/delivery-window/history", "GET /admin/products/:id/purchases", "GET /admin/me/results"]);
  });

  it("loses no route a staff member could call (0 losses)", () => {
    const losses = OLD.filter((r) => r.guard === "seller" && !permits(ROUTE_PERMISSIONS[r.key], holder(SELLER)));
    expect(losses.map((r) => `${r.key}: ${ROUTE_PERMISSIONS[r.key]}`)).toEqual([]);
  });

  it("gains no route that was the owner's (0 gains)", () => {
    const gains = OLD.filter((r) => r.guard === "owner" && permits(ROUTE_PERMISSIONS[r.key], holder(SELLER)));
    expect(gains.map((r) => `${r.key}: ${ROUTE_PERMISSIONS[r.key]}`)).toEqual([]);
  });

  it("lets the owner through every route, and a member with every key through every non-OWNER route (T4)", () => {
    const all = new Set<Permission>(PERMISSIONS);
    const entries = Object.entries(ROUTE_PERMISSIONS);
    expect(entries.filter(([, e]) => !permits(e, { owner: true, has: () => false })).map(([k]) => k)).toEqual([]);
    expect(entries.filter(([, e]) => e !== "OWNER" && !permits(e, holder(all))).map(([k]) => k)).toEqual([]);
  });

  it("gives a member without keys only the TEAM routes", () => {
    const open = Object.entries(ROUTE_PERMISSIONS).filter(([, e]) => permits(e, holder(new Set()))).map(([k]) => k);
    expect(open.sort()).toEqual(["GET /admin/inbox", "GET /admin/inbox/count", "GET /admin/me", "GET /admin/me/results", "POST /admin/inbox/seen"]);
  });

  it("refuses every OWNER route to every template", () => {
    const leaks = [...TEMPLATES].flatMap(([name, keys]) =>
      Object.entries(ROUTE_PERMISSIONS).filter(([, e]) => e === "OWNER" && permits(e, holder(keys))).map(([k]) => `${name}: ${k}`));
    expect(leaks).toEqual([]);
  });
});
