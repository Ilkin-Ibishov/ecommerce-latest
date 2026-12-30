import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import type { Permission } from "@workspace/common";

interface MockUser {
  id: string;
  phone: string;
  full_name: string | null;
  role: "customer" | "staff" | "courier" | "admin";
  created_at?: string;
}

interface RpcCall {
  fn: string;
  args: Record<string, unknown>;
}

const h = vi.hoisted(() => {
  // A real uuid: the route rejects a malformed id before any other check.
  const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
  const state = {
    authRole: "admin" as "admin" | "staff" | "shopper" | "none",
    actingUserId: ACTOR_ID,
    users: new Map<string, MockUser>(),
    authCreated: [] as Array<{ id: string; email: string; app_metadata?: { store_id?: string } }>,
    rpcCalls: [] as RpcCall[],
    // Set to an id: createUser fails as "already registered" and the phone lookup finds this auth user.
    existingAuthUserId: null as string | null,
    // Set to make change_team_member fail with this error (a race the route's own checks cannot see).
    forceRpcError: null as { code: string; message: string } | null,
    // #538: a "staff" caller's keys (undefined: the Seller keys, helpers/team-mock).
    permissions: undefined as string[] | undefined,
  };
  const revoke = vi.fn(async () => true);

  function reset() {
    state.authRole = "admin";
    state.actingUserId = ACTOR_ID;
    state.users.clear();
    state.authCreated.length = 0;
    state.rpcCalls.length = 0;
    state.existingAuthUserId = null;
    state.forceRpcError = null;
    state.permissions = undefined;
    revoke.mockClear();
    state.users.set(ACTOR_ID, {
      id: ACTOR_ID,
      phone: "+994509990001",
      full_name: "Admin",
      role: "admin",
      created_at: new Date().toISOString(),
    });
  }

  return { state, reset, ACTOR_ID, revoke };
});
const ACTOR_ID = h.ACTOR_ID;

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/lib/auth-security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/auth-security")>()),
  revokeSessions: h.revoke,
}));
// #536: team rows carry sign-in and invite state; none here.
vi.mock("../../src/lib/team-activation", () => ({
  loadTeamActivation: async () => ({ byUser: new Map(), error: null }),
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, res: Response, next: NextFunction): void => {
    // #538: through requireTeam a seller now signs in too; guard() and the handler decide by permission.
    if (h.state.authRole !== "admin" && h.state.authRole !== "staff") {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    if (h.state.authRole === "staff") {
      req.userRole = "staff";
      if (h.state.permissions) req.permissions = new Set(h.state.permissions as Permission[]);
    }
    req.user = { id: h.state.actingUserId };
    req.admin = {
      from: (table: string) => {
        if (table === "orders") {
          // GET /admin/users counts orders per user (fetchAllPaged): none here.
          const orders: Record<string, unknown> = {};
          for (const k of ["select", "in", "order"]) orders[k] = () => orders;
          orders.range = () => Promise.resolve({ data: [], error: null });
          return orders;
        }
        if (table !== "users") return {};
        return {
          select: (_cols?: string, opts?: { count?: string }) => {
            let roleFilter: string | undefined;
            let phoneInFilter: string[] | undefined;
            let roleInFilter: string[] | undefined;
            let rangeFilter: [number, number] | undefined;
            let idEqFilter: string | undefined;

            const builder = {
              eq: (col: string, val: string) => {
                if (col === "role") roleFilter = val;
                if (col === "id") idEqFilter = val;
                return builder;
              },
              in: (col: string, vals: string[]) => {
                if (col === "phone") phoneInFilter = vals;
                if (col === "role") roleInFilter = vals;
                return builder;
              },
              or: (_expr: string) => builder,
              order: (_col: string, _opts?: unknown) => builder,
              // The list query filters after range() (role, search), so range keeps the chain and `then` answers.
              range: (start: number, end: number) => {
                rangeFilter = [start, end];
                return builder;
              },
              maybeSingle: () => {
                let u: MockUser | undefined;
                if (idEqFilter) u = h.state.users.get(idEqFilter);
                return Promise.resolve({ data: u ?? null, error: null });
              },
              single: () => {
                let u: MockUser | undefined;
                if (idEqFilter) u = h.state.users.get(idEqFilter);
                return Promise.resolve({ data: u ?? null, error: u ? null : { message: "Not found" } });
              },
              then: (resolve: (val: unknown) => void) => {
                let filtered = Array.from(h.state.users.values());
                if (phoneInFilter) {
                  filtered = filtered.filter((u) => phoneInFilter!.includes(u.phone));
                }
                if (roleFilter) {
                  filtered = filtered.filter((u) => u.role === roleFilter);
                }
                if (roleInFilter) filtered = filtered.filter((u) => roleInFilter!.includes(u.role));
                const sliced = rangeFilter ? filtered.slice(rangeFilter[0], rangeFilter[1] + 1) : filtered;
                resolve({ data: sliced, count: opts?.count === "exact" ? filtered.length : sliced.length, error: null });
              },
            };
            return builder;
          },
          update: (patch: Partial<MockUser>) => ({
            eq: (_col: string, id: string) => {
              const u = h.state.users.get(id);
              if (u) h.state.users.set(id, { ...u, ...patch });
              return Promise.resolve({ data: null, error: null });
            },
          }),
          // The route writes the profile with upsert(..., { onConflict: "id", ignoreDuplicates: true }):
          // insert when absent, leave an existing row untouched.
          upsert: (payload: { id: string; phone: string; full_name: string | null }) => {
            if (!h.state.users.has(payload.id)) {
              h.state.users.set(payload.id, {
                id: payload.id,
                phone: payload.phone,
                full_name: payload.full_name,
                role: "customer",
                created_at: new Date().toISOString(),
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          insert: (payload: { id: string; phone: string; full_name: string | null }) => ({
            then: (resolve: (val: unknown) => void) => {
              h.state.users.set(payload.id, {
                id: payload.id,
                phone: payload.phone,
                full_name: payload.full_name,
                role: "customer",
                created_at: new Date().toISOString(),
              });
              resolve({ data: null, error: null });
            },
            select: () => ({
              single: () => {
                const created: MockUser = {
                  id: payload.id,
                  phone: payload.phone,
                  full_name: payload.full_name,
                  role: "customer",
                  created_at: new Date().toISOString(),
                };
                h.state.users.set(payload.id, created);
                return Promise.resolve({ data: created, error: null });
              },
            }),
          }),
        };
      },
      rpc: (fn: string, args: Record<string, unknown>) => {
        h.state.rpcCalls.push({ fn, args });
        // #538: the routes call change_team_member, which checks §11 and then calls set_user_role.
        if (fn === "change_team_member") {
          if (h.state.forceRpcError) return Promise.resolve({ data: null, error: h.state.forceRpcError });
          const targetId = args.p_user as string;
          const targetRole = args.p_role as MockUser["role"];
          const u = h.state.users.get(targetId);
          if (!u) {
            return Promise.resolve({ data: null, error: { message: "User not found", code: "ST041" } });
          }
          if (u.role === "admin" && targetRole !== "admin") {
            const adminCount = Array.from(h.state.users.values()).filter((x) => x.role === "admin").length;
            if (adminCount <= 1) {
              return Promise.resolve({
                data: null,
                error: { message: "ST040: At least one admin must remain in the store", code: "ST040" },
              });
            }
          }
          const oldRole = u.role;
          u.role = targetRole;
          return Promise.resolve({ data: oldRole, error: null });
        }
        if (fn === "find_auth_user_id_by_email") {
          return Promise.resolve({ data: h.state.existingAuthUserId, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      // The real handle exposes the service client as `raw` (auth admin calls); here the mock is its own raw client.
      get raw() {
        return this;
      },
      auth: {
        admin: {
          createUser: ({ email, app_metadata }: { email: string; app_metadata?: { store_id?: string } }) => {
            if (h.state.existingAuthUserId) {
              return Promise.resolve({ data: { user: null }, error: { message: "already registered" } });
            }
            const id = randomUUID();
            h.state.authCreated.push({ id, email, app_metadata });
            return Promise.resolve({ data: { user: { id } }, error: null });
          },
        },
      },
    } as unknown as Request["admin"];
    next();
  },
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const usersRouter = (await import("../../src/routes/admin/users")).default;
  const app = express();
  app.use(express.json());
  // pino-http is absent here; routes only call req.log.{error,warn,info}.
  app.use((req, _res, next) => {
    req.store = { id: ACTOR_ID, slug: "", status: "active" };
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  app.use(usersRouter);
  await new Promise<void>((r) => {
    server = app.listen(0, () => r());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

beforeEach(() => {
  h.reset();
});

describe("Admin Users & Staff Management API", () => {
  describe("403 Forbidden for non-admin tokens", () => {
    const roles: Array<"shopper" | "staff"> = ["shopper", "staff"];

    for (const role of roles) {
      it(`denies GET /admin/users for ${role}`, async () => {
        h.state.authRole = role;
        const res = await fetch(`${baseUrl}/admin/users`);
        expect(res.status).toBe(403);
      });

      it(`denies POST /admin/users for ${role}`, async () => {
        h.state.authRole = role;
        const res = await fetch(`${baseUrl}/admin/users`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: "+994501234567", role: "staff" }),
        });
        expect(res.status).toBe(403);
      });

      it(`denies PATCH /admin/users/:id/role for ${role}`, async () => {
        h.state.authRole = role;
        const targetId = randomUUID();
        const res = await fetch(`${baseUrl}/admin/users/${targetId}/role`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "staff" }),
        });
        expect(res.status).toBe(403);
      });
    }
  });

  describe("Bypass phone reservations", () => {
    const bypassPhones = ["+994550000001", "+994550000002", "+994550000003"];

    for (const phone of bypassPhones) {
      it(`refuses POST /admin/users for bypass phone ${phone}`, async () => {
        const res = await fetch(`${baseUrl}/admin/users`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, role: "staff" }),
        });
        expect(res.status).toBe(400);
        const body = (await res.json()) as { error: string };
        expect(body.error).toBe("phone_reserved");
      });
    }

    it("refuses PATCH /admin/users/:id/role for target with bypass phone when new role is not customer", async () => {
      const bypassUserId = randomUUID();
      h.state.users.set(bypassUserId, {
        id: bypassUserId,
        phone: "+994550000002",
        full_name: "Staff Bypass",
        role: "staff",
      });

      const res = await fetch(`${baseUrl}/admin/users/${bypassUserId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "courier" }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("phone_reserved");
    });
  });

  describe("Unknown ID handling", () => {
    it("returns 404 for unknown user id and executes no audit line", async () => {
      const unknownId = randomUUID();
      const res = await fetch(`${baseUrl}/admin/users/${unknownId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "staff" }),
      });
      expect(res.status).toBe(404);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("not_found");

      const rpcSetRole = h.state.rpcCalls.filter((c) => c.fn === "change_team_member");
      expect(rpcSetRole).toHaveLength(0);
    });
  });

  describe("Staff provisioning and role updates", () => {
    it("creates a new staff user via auth.admin.createUser and change_team_member", async () => {
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994 50 111 22 33", full_name: "Rashad", role: "staff" }),
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { success: boolean; user: MockUser };
      expect(body.success).toBe(true);
      expect(body.user.phone).toBe("+994501112233");
      expect(body.user.role).toBe("staff");

      expect(h.state.authCreated).toHaveLength(1);
      // Auth users carry no phone: the internal address holds the digits and the store.
      expect(h.state.authCreated[0].email).toMatch(/^994501112233\..+@phoneauth\.internal$/);
      expect(h.state.authCreated[0].app_metadata?.store_id).toBeTruthy();

      const setRoleCall = h.state.rpcCalls.find((c) => c.fn === "change_team_member");
      expect(setRoleCall).toBeDefined();
      expect(setRoleCall?.args.p_role).toBe("staff");
      expect(setRoleCall?.args.p_actor).toBe(ACTOR_ID);
    });

    it("promotes an existing customer to staff without re-creating auth user", async () => {
      const custId = randomUUID();
      h.state.users.set(custId, {
        id: custId,
        phone: "+994503334455",
        full_name: "Existing Customer",
        role: "customer",
      });

      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994503334455", role: "staff" }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean; promoted: boolean; user: MockUser };
      expect(body.success).toBe(true);
      expect(body.promoted).toBe(true);
      expect(body.user.role).toBe("staff");

      expect(h.state.authCreated).toHaveLength(0);
      const setRoleCall = h.state.rpcCalls.find((c) => c.fn === "change_team_member");
      expect(setRoleCall?.args.p_user).toBe(custId);
      expect(setRoleCall?.args.p_role).toBe("staff");
    });

    it("refuses duplicate staff or admin creation with 409 already_staff", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, {
        id: staffId,
        phone: "+994504445566",
        full_name: "Existing Staff",
        role: "staff",
      });

      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994504445566", role: "staff" }),
      });
      expect(res.status).toBe(409);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("already_staff");
    });

    it("refuses to re-role an admin found only through the auth fallback", async () => {
      // An admin whose profile phone is in a format the phone lookup misses.
      const otherAdmin = randomUUID();
      h.state.users.set(otherAdmin, {
        id: otherAdmin,
        phone: "+994 50 777 66 55",
        full_name: "Other Admin",
        role: "admin",
        created_at: new Date().toISOString(),
      });
      h.state.existingAuthUserId = otherAdmin;
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994507776655", role: "staff" }),
      });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe("already_staff");
      expect(h.state.users.get(otherAdmin)?.role).toBe("admin");
      expect(h.state.rpcCalls.some((c) => c.fn === "change_team_member")).toBe(false);
    });

    it("refuses self-demotion when the caller id is sent in upper case", async () => {
      const res = await fetch(`${baseUrl}/admin/users/${ACTOR_ID.toUpperCase()}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "customer" }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("cannot_demote_self");
      expect(h.state.users.get(ACTOR_ID)?.role).toBe("admin");
    });

    it("prevents self-demotion on PATCH /admin/users/:id/role", async () => {
      const res = await fetch(`${baseUrl}/admin/users/${ACTOR_ID}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "staff" }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("cannot_demote_self");
      expect(h.state.users.get(ACTOR_ID)?.role).toBe("admin");
    });

    it("prevents demoting another admin with 403 cannot_demote_admin (CNT-009)", async () => {
      const otherAdminId = randomUUID();
      h.state.users.set(otherAdminId, {
        id: otherAdminId,
        phone: "+994505556677",
        full_name: "Other Admin",
        role: "admin",
      });

      const res = await fetch(`${baseUrl}/admin/users/${otherAdminId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "staff" }),
      });
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("cannot_demote_admin");
      expect(h.state.users.get(otherAdminId)?.role).toBe("admin");
    });

    it("returns 200 without rpc call when setting the same role", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, {
        id: staffId,
        phone: "+994507778899",
        full_name: "Staff",
        role: "staff",
      });

      const res = await fetch(`${baseUrl}/admin/users/${staffId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "staff" }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { success: boolean; old_role: string; new_role: string };
      expect(body.success).toBe(true);
      expect(body.old_role).toBe("staff");
      expect(body.new_role).toBe("staff");

      const setRoleCall = h.state.rpcCalls.find((c) => c.fn === "change_team_member");
      expect(setRoleCall).toBeUndefined();
    });
  });

  // S2: couriers, and one owner per store (docs/tasks/s2-roles.md, criterion 7).
  describe("Courier role and one owner", () => {
    it("adds a new courier by phone", async () => {
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994 50 222 33 44", full_name: "Kamran", role: "courier" }),
      });
      expect(res.status).toBe(201);
      expect(((await res.json()) as { user: MockUser }).user.role).toBe("courier");
      expect(h.state.rpcCalls.find((c) => c.fn === "change_team_member")?.args.p_role).toBe("courier");
    });

    it("refuses to add an owner by phone", async () => {
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994502223345", role: "admin" }),
      });
      expect(res.status).toBe(400);
      expect(h.state.authCreated).toHaveLength(0);
      expect(h.state.rpcCalls.some((c) => c.fn === "change_team_member")).toBe(false);
    });

    it("treats an existing courier as already staff", async () => {
      const courierId = randomUUID();
      h.state.users.set(courierId, { id: courierId, phone: "+994502223346", full_name: "Courier", role: "courier" });
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994502223346", role: "staff" }),
      });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe("already_staff");
    });

    it("changes a seller to a courier", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, { id: staffId, phone: "+994502223347", full_name: "Seller", role: "staff" });
      const res = await fetch(`${baseUrl}/admin/users/${staffId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "courier" }),
      });
      expect(res.status).toBe(200);
      expect((await res.json()) as { old_role: string; new_role: string }).toMatchObject({ old_role: "staff", new_role: "courier" });
      expect(h.state.users.get(staffId)?.role).toBe("courier");
    });

    it("refuses to make anyone an owner through a role change", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, { id: staffId, phone: "+994502223348", full_name: "Seller", role: "staff" });
      const res = await fetch(`${baseUrl}/admin/users/${staffId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "admin" }),
      });
      expect(res.status).toBe(400);
      expect(h.state.users.get(staffId)?.role).toBe("staff");
      expect(h.state.rpcCalls.some((c) => c.fn === "change_team_member")).toBe(false);
    });

    it("maps the database's owner guards to stable errors", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, { id: staffId, phone: "+994502223349", full_name: "Seller", role: "staff" });
      const patch = () =>
        fetch(`${baseUrl}/admin/users/${staffId}/role`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "customer" }),
        });

      h.state.forceRpcError = { code: "ST043", message: "The owner role cannot be changed here" };
      let res = await patch();
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe("cannot_demote_admin");

      h.state.forceRpcError = { code: "ST044", message: "This store already has an owner" };
      res = await patch();
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe("store_has_owner");
    });
  });

  // #538 (rbac-v1.md §13.3): permissions on the team routes, change_team_member, store roles, sessions.
  describe("team members by permission (#538)", () => {
    const get = (q: string) => fetch(`${baseUrl}/admin/users${q}`);

    it("lists customers with customers.view and team rows with employees.view; no role needs both", async () => {
      h.state.authRole = "staff";
      h.state.permissions = ["employees.view"];
      expect((await get("?role=team")).status).toBe(200);
      const refused = await get("?role=customer");
      expect(refused.status).toBe(403);
      expect(((await refused.json()) as { error: string }).error).toBe("missing_permission");
      expect((await get("")).status).toBe(403);
      h.state.permissions = ["customers.view"];
      expect((await get("?role=customer")).status).toBe(200);
      expect((await get("?role=staff")).status).toBe(403);
      h.state.permissions = ["customers.view", "employees.view"];
      expect((await get("")).status).toBe(200);
    });

    it("refuses a Seller every team route (no employees.* or customers.view)", async () => {
      h.state.authRole = "staff";
      expect((await get("?role=customer")).status).toBe(403);
      expect((await get("?role=team")).status).toBe(403);
    });

    it("adds store_role to every row (null without one)", async () => {
      const res = await get("?role=team");
      const body = (await res.json()) as { users: Array<{ id: string; store_role: unknown }> };
      expect(body.users.length).toBeGreaterThan(0);
      expect(body.users.every((u) => u.store_role === null)).toBe(true);
    });

    it("lets a holder of employees.manage add a seller, with the chosen store role or the default (null)", async () => {
      h.state.authRole = "staff";
      h.state.permissions = ["employees.view", "employees.manage", "stock.view"];
      const roleId = randomUUID();
      const res = await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994 50 444 55 66", role: "staff", store_role_id: roleId }),
      });
      expect(res.status).toBe(201);
      const call = h.state.rpcCalls.find((c) => c.fn === "change_team_member");
      expect(call?.args).toMatchObject({ p_actor: ACTOR_ID, p_role: "staff", p_store_role_id: roleId });
      expect(((await res.json()) as { user: { store_role: unknown } }).user.store_role).toBeNull();

      h.state.rpcCalls.length = 0;
      await fetch(`${baseUrl}/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+994 50 444 55 67", role: "courier" }),
      });
      expect(h.state.rpcCalls.find((c) => c.fn === "change_team_member")?.args.p_store_role_id).toBeNull();
    });

    it("passes the §11 refusals of change_team_member through as their stable errors", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, { id: staffId, phone: "+994502223350", full_name: "Seller", role: "staff" });
      h.state.forceRpcError = { code: "RB023", message: "The employee has permissions you do not" };
      const res = await fetch(`${baseUrl}/admin/users/${staffId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "courier" }),
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe("target_stronger_than_actor");
    });

    it("ends sessions on removal and on a change to or from courier, not on staff to staff", async () => {
      const staffId = randomUUID();
      h.state.users.set(staffId, { id: staffId, phone: "+994502223351", full_name: "Seller", role: "staff" });
      const patch = (body: Record<string, unknown>) => fetch(`${baseUrl}/admin/users/${staffId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect((await patch({ role: "staff", store_role_id: randomUUID() })).status).toBe(200);
      expect(h.state.rpcCalls.some((c) => c.fn === "change_team_member")).toBe(true);
      expect(h.revoke).not.toHaveBeenCalled();
      expect((await patch({ role: "courier" })).status).toBe(200);
      expect(h.revoke).toHaveBeenCalledTimes(1);
      expect((await patch({ role: "staff" })).status).toBe(200);
      expect(h.revoke).toHaveBeenCalledTimes(2);
      expect((await patch({ role: "customer" })).status).toBe(200);
      expect(h.revoke).toHaveBeenCalledTimes(3);
    });
  });
});
