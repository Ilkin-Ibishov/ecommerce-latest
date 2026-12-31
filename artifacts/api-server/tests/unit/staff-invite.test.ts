import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Request, Response, NextFunction } from "express";

/**
 * #536 (docs/design-notes/rbac-v1.md §12.2 A2–A5, §13.3, S14): the WhatsApp invite, its limits, the resend route and
 * the password-required rule of the code sign-in. Database rules: supabase/tests/staff_invites.test.sql.
 */
const h = vi.hoisted(() => ({
  sendOk: true as boolean,
  sendError: undefined as string | undefined,
  messages: [] as Array<{ phone: string; url: string }>,
  invite: null as Record<string, unknown> | null,
  upserts: [] as Array<Record<string, unknown>>,
  target: null as { id: string; phone: string; role: string } | null,
  audits: [] as string[],
  // auth: the signed-in user's role and password
  role: "staff" as string,
  hasPassword: true,
}));

vi.mock("../../src/lib/whatsapp", () => ({
  sendWhatsAppStaffInvite: async (_store: string, phone: string, url: string) => {
    h.messages.push({ phone, url });
    return h.sendOk ? { ok: true } : { ok: false, error: h.sendError };
  },
  sendWhatsAppOTP: async () => ({ ok: true }),
}));

vi.mock("../../src/lib/supabase", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {
      select: () => b, eq: () => b, not: () => b, in: () => b, order: () => b, limit: () => b,
      maybeSingle: async () => ({
        data: table === "users" ? { role: h.role } : table === "store_domains" ? { hostname: "shop.example.az" } : null,
        error: null,
      }),
    };
    return b;
  };
  return { getAdminSupabase: () => ({ from: builder }), getSupabase: () => ({}) };
});

vi.mock("../../src/lib/audit", () => ({
  writeAudit: (input: { action: string }) => void h.audits.push(input.action),
}));

function storeDb() {
  return {
    storeId: "00000000-0000-4000-8000-000000000001",
    from: (table: string) => {
      const b: Record<string, unknown> = {
        select: () => b, eq: () => b, in: () => b,
        maybeSingle: async () =>
          table === "staff_invites" ? { data: h.invite, error: null } : { data: h.target, error: null },
        upsert: async (row: Record<string, unknown>) => {
          h.upserts.push(row);
          return { data: null, error: null };
        },
      };
      return b;
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

// #538: the route runs requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, _res: Response, next: NextFunction): void => {
    req.user = { id: "00000000-0000-4000-8000-0000000000a1" };
    req.admin = storeDb() as unknown as Request["admin"];
    next();
  },
}));

vi.mock("../../src/lib/otp", async (orig) => ({
  ...(await orig<typeof import("../../src/lib/otp")>()),
  verifyOTP: async () => ({ valid: true }),
}));
vi.mock("../../src/lib/auth-session", () => ({
  findOrCreateStoreUser: async () => ({ userId: "00000000-0000-4000-8000-0000000000b1", isNew: false, phone: "+994501112233", email: "x" }),
  issueSessionDetailed: async () => ({ ok: true, tokens: { access_token: "a", refresh_token: "r" } }),
}));
vi.mock("../../src/lib/password-change", () => ({
  readHasPassword: async () => h.hasPassword,
  applyNewPassword: async () => ({ ok: true }),
}));
vi.mock("../../src/lib/auth-security", async (orig) => ({ ...(await orig<typeof import("../../src/lib/auth-security")>()), recordAuthEvent: async () => {}, revokeSessions: async () => true }));

const { bakuDate, inviteRetryAfter, inviteErrorReason, INVITE_DAILY_CAP } = await import("../../src/lib/staff-invite");

let server: Server;
let base = "";
beforeAll(async () => {
  process.env.E2E_DISABLE_AUTH_RATELIMIT = "1";
  const express = (await import("express")).default;
  const users = (await import("../../src/routes/admin/users")).default;
  const auth = (await import("../../src/routes/auth")).default;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  app.use(users);
  app.use("/api", auth);
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>((r) => server.close(() => r())); });
beforeEach(() => {
  h.sendOk = true; h.sendError = undefined; h.messages.length = 0; h.invite = null; h.upserts.length = 0;
  h.target = { id: "00000000-0000-4000-8000-0000000000c1", phone: "+994501234567", role: "staff" };
  h.audits.length = 0; h.role = "staff"; h.hasPassword = true;
});

const NOON = new Date("2026-12-21T08:00:00Z"); // 12:00 in Baku

describe("invite limits (S14)", () => {
  it("dates follow the Baku day", () => {
    expect(bakuDate(new Date("2026-12-20T20:30:00Z"))).toBe("2026-12-21");
    expect(bakuDate(new Date("2026-12-20T19:59:00Z"))).toBe("2026-12-20");
  });
  it("allows the first invite and waits 10 minutes after the last one", () => {
    expect(inviteRetryAfter(null, NOON)).toBe(0);
    const row = { last_sent_at: new Date(NOON.getTime() - 4 * 60_000).toISOString(), last_status: "sent", last_error: null, sent_on: "2026-12-21", sent_count: 1 };
    expect(inviteRetryAfter(row, NOON)).toBe(360);
    expect(inviteRetryAfter({ ...row, last_sent_at: new Date(NOON.getTime() - 11 * 60_000).toISOString() }, NOON)).toBe(0);
  });
  it("stops at five a day until Baku midnight, and a new day starts again", () => {
    const row = { last_sent_at: new Date(NOON.getTime() - 3600_000).toISOString(), last_status: "sent", last_error: null, sent_on: "2026-12-21", sent_count: INVITE_DAILY_CAP };
    expect(inviteRetryAfter(row, NOON)).toBe(12 * 3600);
    expect(inviteRetryAfter({ ...row, sent_on: "2026-12-20" }, NOON)).toBe(0);
  });
  it("keeps failure reasons short", () => {
    expect(inviteErrorReason("messaging_unavailable")).toBe("messaging_unavailable");
    expect(inviteErrorReason(undefined)).toBe("send_failed");
    expect(inviteErrorReason("x".repeat(500)).length).toBe(200);
  });
});

describe("POST /admin/users/:id/resend-invite", () => {
  const resend = (id = "00000000-0000-4000-8000-0000000000c1") =>
    fetch(`${base}/admin/users/${id}/resend-invite`, { method: "POST" });

  it("sends the invite with the store's admin address and records it", async () => {
    const res = await resend();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ invite_status: "sent" });
    expect(h.messages).toEqual([{ phone: "+994501234567", url: "https://shop.example.az/admin" }]);
    expect(h.upserts[0]).toMatchObject({ last_status: "sent", last_error: null, sent_count: 1 });
    expect(h.audits).toEqual(["resend_invite"]);
  });
  it("refuses a second invite within 10 minutes without sending", async () => {
    h.invite = { last_sent_at: new Date(Date.now() - 60_000).toISOString(), last_status: "sent", last_error: null, sent_on: bakuDate(new Date()), sent_count: 1 };
    const res = await resend();
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; retry_after_s: number };
    expect(body.error).toBe("invite_rate_limited");
    expect(body.retry_after_s).toBeGreaterThan(500);
    expect(h.messages).toHaveLength(0);
  });
  it("refuses the sixth invite of the day", async () => {
    h.invite = { last_sent_at: new Date(Date.now() - 3600_000).toISOString(), last_status: "sent", last_error: null, sent_on: bakuDate(new Date()), sent_count: 5 };
    expect((await resend()).status).toBe(429);
  });
  it("answers 503 when WhatsApp cannot send, and records the reason", async () => {
    h.sendOk = false; h.sendError = "messaging_unavailable";
    const res = await resend();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "messaging_unavailable" });
    expect(h.upserts[0]).toMatchObject({ last_status: "failed", last_error: "messaging_unavailable" });
  });
  it("only invites a seller or courier of this store", async () => {
    h.target = { id: "00000000-0000-4000-8000-0000000000c1", phone: "+994501234567", role: "customer" };
    expect((await resend()).status).toBe(404);
    h.target = null;
    expect((await resend()).status).toBe(404);
    expect((await resend("not-a-uuid")).status).toBe(404);
    expect(h.messages).toHaveLength(0);
  });
});

describe("code sign-in of a team member (S46)", () => {
  const verify = (body: Record<string, unknown>) =>
    fetch(`${base}/api/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("refuses a code alone when the member has a password", async () => {
    for (const role of ["staff", "courier", "admin"]) {
      h.role = role;
      const res = await verify({ phone: "+994501112233", code: "123456" });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "password_required" });
    }
  });
  it("lets a member without a password in, and a customer with one", async () => {
    h.hasPassword = false;
    expect((await verify({ phone: "+994501112233", code: "123456" })).status).toBe(200);
    h.hasPassword = true; h.role = "customer";
    expect((await verify({ phone: "+994501112233", code: "123456" })).status).toBe(200);
  });
  it("still lets a member set a new password with a code", async () => {
    const res = await verify({ phone: "+994501112233", code: "123456", new_password: "Lemon-Tree-42" });
    expect(res.status).toBe(200);
  });
});
