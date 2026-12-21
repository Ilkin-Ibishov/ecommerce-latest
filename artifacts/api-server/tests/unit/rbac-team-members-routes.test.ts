import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { Permission } from "@workspace/common";
import { createFakeDb, OWNER_ID } from "./helpers/rbac-fake-db";
import { call, startApp, type TestSession } from "./helpers/rbac-app";

/**
 * #542 (rbac-v1.md §13.3, §11.2; S14, S24, T4): PUT /admin/users/:id/store-role, PATCH /admin/users/:id and the §11.2
 * check on POST /admin/users/:id/resend-invite, against a fake database whose assign_store_role and
 * rbac_assert_team_change refuse like the F1 functions (helpers/rbac-fake-db.ts). Each rule 1–6 is refused.
 */
const h = vi.hoisted(() => ({ session: null as unknown as TestSession, invites: [] as string[] }));

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/rbac-app")).sessionMiddleware(() => h.session)));
vi.mock("../../src/lib/staff-invite", () => ({
  sendStaffInvite: async (_req: unknown, _db: unknown, member: { id: string }) => {
    h.invites.push(member.id);
    return { status: "sent" };
  },
}));

const SELLER: Permission[] = ["stock.view", "stock.manage", "counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate"];
const HR: Permission[] = ["employees.view", "employees.manage", ...SELLER];
let db = createFakeDb();
let app: { base: string; close: () => Promise<void> };
let sellerRole = "";
let seller = "";

beforeAll(async () => {
  app = await startApp([(await import("../../src/routes/admin/team-members")).default, (await import("../../src/routes/admin/users")).default]);
});
afterAll(async () => app.close());
beforeEach(() => {
  db = createFakeDb();
  h.invites.length = 0;
  h.session = { userId: OWNER_ID, role: "admin", keys: [], db };
  sellerRole = db.addRole("Satıcı", SELLER, { isDefault: true });
  seller = db.addUser({ role: "staff", store_role_id: sellerRole, full_name: "Ana" });
});
/** An employee who holds `keys` signs in. */
const asEmployee = (keys: Permission[]) => {
  const id = db.addUser({ role: "staff", store_role_id: db.addRole(`HR ${keys.length}`, keys), full_name: "Boss" });
  h.session = { userId: id, role: "staff", keys, db };
  return id;
};

describe("PUT /admin/users/:id/store-role", () => {
  it("gives a seller another role and answers the old one; the owner may", async () => {
    const cashier = db.addRole("Kassir", ["counter.view"]);
    const res = await call(app.base, "PUT", `/admin/users/${seller}/store-role`, { store_role_id: cashier });
    expect(res).toEqual({ status: 200, body: { old_store_role_id: sellerRole, store_role_id: cashier } });
    expect(db.user(seller)?.store_role_id).toBe(cashier);
  });

  it("refuses a courier or the owner (409 target_not_staff), a foreign role (422) and a bad body", async () => {
    const courier = db.addUser({ role: "courier" });
    expect((await call(app.base, "PUT", `/admin/users/${courier}/store-role`, { store_role_id: sellerRole })).body).toEqual({ error: "target_not_staff", code: "RB020" });
    expect((await call(app.base, "PUT", `/admin/users/${OWNER_ID}/store-role`, { store_role_id: sellerRole })).status).toBe(409);
    expect((await call(app.base, "PUT", `/admin/users/${seller}/store-role`, { store_role_id: OWNER_ID })).body).toEqual({ error: "invalid_role", code: "RB021" });
    expect((await call(app.base, "PUT", `/admin/users/${seller}/store-role`, { store_role_id: "x" })).body).toEqual({ error: "invalid_input" });
    expect((await call(app.base, "PUT", "/admin/users/nope/store-role", { store_role_id: sellerRole })).status).toBe(404);
  });

  it("refuses an employee without employees.manage (the Seller, T2)", async () => {
    asEmployee(SELLER);
    expect(await call(app.base, "PUT", `/admin/users/${seller}/store-role`, { store_role_id: sellerRole })).toEqual({ status: 403, body: { error: "missing_permission" } });
    expect(db.calls).toEqual([]);
  });

  it("T4: refuses rules 1, 3, 4 and 5 of §11.2 for a holder of employees.manage", async () => {
    const me = asEmployee(HR);
    const strong = db.addRole("Pul", ["money.view"]);
    const peerRole = db.addRole("HR 2", HR);
    const peer = db.addUser({ role: "staff", store_role_id: peerRole });
    const rich = db.addUser({ role: "staff", store_role_id: strong });
    const put = (who: string, role: string) => call(app.base, "PUT", `/admin/users/${who}/store-role`, { store_role_id: role });
    expect((await put(me, sellerRole)).body).toEqual({ error: "cannot_change_own_role", code: "RB022" }); // rule 1
    expect((await put(rich, sellerRole)).body).toEqual({ error: "target_stronger_than_actor", code: "RB023" }); // rule 3
    expect((await put(seller, strong)).body).toEqual({ error: "cannot_assign_stronger_role", code: "RB024" }); // rule 4
    expect((await put(peer, sellerRole)).body).toEqual({ error: "target_manages_employees", code: "RB025" }); // rule 5
    expect((await put(seller, peerRole)).status).toBe(200); // within its own keys
  });
});

describe("PATCH /admin/users/:id (rename, S24)", () => {
  it("renames a seller or courier, trims the name and audits the old and new name", async () => {
    const res = await call(app.base, "PATCH", `/admin/users/${seller}`, { full_name: "  Ana Məmmədova " });
    expect(res).toEqual({ status: 200, body: { id: seller, full_name: "Ana Məmmədova" } });
    expect(db.user(seller)?.full_name).toBe("Ana Məmmədova");
    expect(db.tables().audit_log).toEqual([{ actor_id: OWNER_ID, action: "rename_team_member", entity: "user", entity_id: seller, changes: { old_name: "Ana", new_name: "Ana Məmmədova" } }]);
  });

  it("refuses the owner (rule 2), a customer, an empty name and a missing permission", async () => {
    expect(await call(app.base, "PATCH", `/admin/users/${OWNER_ID}`, { full_name: "X" })).toEqual({ status: 403, body: { error: "cannot_demote_admin" } });
    const customer = db.addUser({ role: "customer" });
    expect((await call(app.base, "PATCH", `/admin/users/${customer}`, { full_name: "X" })).status).toBe(404);
    expect(await call(app.base, "PATCH", `/admin/users/${seller}`, { full_name: "  " })).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect((await call(app.base, "PATCH", `/admin/users/${seller}`, { phone: "+994" })).status).toBe(400);
    asEmployee(SELLER);
    expect((await call(app.base, "PATCH", `/admin/users/${seller}`, { full_name: "X" })).body).toEqual({ error: "missing_permission" });
  });

  it("T4: refuses rules 1, 3, 5 and 6 (a courier counts as orders.manage + money.manage)", async () => {
    const me = asEmployee(HR);
    const peer = db.addUser({ role: "staff", store_role_id: db.addRole("HR 2", HR) });
    const rich = db.addUser({ role: "staff", store_role_id: db.addRole("Pul", ["money.view"]) });
    const courier = db.addUser({ role: "courier" });
    const rename = (who: string) => call(app.base, "PATCH", `/admin/users/${who}`, { full_name: "Yeni" });
    expect((await rename(me)).body).toEqual({ error: "cannot_change_own_role", code: "RB022" });
    expect((await rename(rich)).body).toEqual({ error: "target_stronger_than_actor", code: "RB023" });
    expect((await rename(peer)).body).toEqual({ error: "target_manages_employees", code: "RB025" });
    expect((await rename(courier)).body).toEqual({ error: "target_stronger_than_actor", code: "RB023" });
    expect(db.tables().audit_log ?? []).toEqual([]);
    expect((await rename(seller)).status).toBe(200);
    h.session = { ...h.session, keys: [...HR, "money.view", "money.manage"] };
    db.tables().store_role_permissions.push({ role_id: db.user(me)?.store_role_id, permission_key: "money.view" }, { role_id: db.user(me)?.store_role_id, permission_key: "money.manage" });
    expect((await rename(courier)).status).toBe(200);
  });
});

describe("POST /admin/users/:id/resend-invite (S14, §11.2)", () => {
  it("lets the owner resend, and refuses a holder of employees.manage on a stronger member or a peer", async () => {
    expect(await call(app.base, "POST", `/admin/users/${seller}/resend-invite`)).toEqual({ status: 200, body: { invite_status: "sent" } });
    asEmployee(HR);
    const peer = db.addUser({ role: "staff", store_role_id: db.addRole("HR 2", HR) });
    const courier = db.addUser({ role: "courier" });
    expect((await call(app.base, "POST", `/admin/users/${peer}/resend-invite`)).body).toEqual({ error: "target_manages_employees", code: "RB025" });
    expect((await call(app.base, "POST", `/admin/users/${courier}/resend-invite`)).body).toEqual({ error: "target_stronger_than_actor", code: "RB023" });
    expect(h.invites).toEqual([seller]);
    expect((await call(app.base, "POST", `/admin/users/${seller}/resend-invite`)).status).toBe(200);
    expect((await call(app.base, "POST", `/admin/users/${OWNER_ID}/resend-invite`)).status).toBe(404);
  });
});
