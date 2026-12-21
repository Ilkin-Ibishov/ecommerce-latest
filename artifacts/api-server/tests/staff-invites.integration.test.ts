import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { serviceClient } from "./helpers/store.js";

/**
 * #536 (docs/design-notes/rbac-v1.md §12.2 A2–A4, §13.3, S14, S46) through Express. Needs the API server (CI
 * integration-e2e). Outside production WhatsApp sends are mocked and succeed (lib/whatsapp.ts), so every invite here
 * is "sent". Database rules: supabase/tests/staff_invites.test.sql.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
const db = serviceClient();
const made: string[] = [];

let owner: AuthSession;
let seller: AuthSession;

const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const code = async (phone: string): Promise<string> => {
  const res = await fetch(`${BASE}/dev/mock-otp`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }),
  });
  return ((await res.json()) as { code: string }).code;
};

type TeamRow = { id: string; has_password?: boolean; last_sign_in_at?: string | null; invite_status?: string | null };
const teamRow = async (id: string): Promise<TeamRow | undefined> => {
  const res = await call(owner.accessToken, "GET", "/admin/users?role=team");
  expect(res.status).toBe(200);
  return ((await res.json()) as { users: TeamRow[] }).users.find((u) => u.id === id);
};

beforeAll(async () => {
  [owner, seller] = await Promise.all([0, 1].map(() => loginTestUser(ORIGIN, generatePhone())));
  made.push(owner.userId, seller.userId);
  expect((await db.from("users").update({ role: "admin" }).eq("id", owner.userId)).error).toBeNull();
  expect((await db.from("users").update({ role: "staff" }).eq("id", seller.userId)).error).toBeNull();
});

afterAll(async () => {
  for (const id of made) {
    await db.from("users").update({ role: "customer" }).eq("id", id);
    await cleanupTestUser(id);
  }
});

describe("#536 employee sign-in", () => {
  it("the team list shows sign-in and invite status, and a resend is recorded then limited", async () => {
    const before = await teamRow(seller.userId);
    expect(before).toMatchObject({ has_password: false, invite_status: null });
    expect(before?.last_sign_in_at).toEqual(expect.any(String)); // loginTestUser signed in with a code

    const first = await call(owner.accessToken, "POST", `/admin/users/${seller.userId}/resend-invite`);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ invite_status: "sent" });
    expect((await teamRow(seller.userId))?.invite_status).toBe("sent");

    const second = await call(owner.accessToken, "POST", `/admin/users/${seller.userId}/resend-invite`);
    expect(second.status).toBe(429);
    const body = (await second.json()) as { error: string; retry_after_s: number };
    expect(body.error).toBe("invite_rate_limited");
    expect(body.retry_after_s).toBeGreaterThan(0);
  });

  it("a seller cannot resend invites, and a customer gets no invite", async () => {
    expect((await call(seller.accessToken, "POST", `/admin/users/${owner.userId}/resend-invite`)).status).toBe(403);
    const customer = await loginTestUser(ORIGIN, generatePhone());
    made.push(customer.userId);
    expect((await call(owner.accessToken, "POST", `/admin/users/${customer.userId}/resend-invite`)).status).toBe(404);
  });

  it("adding a seller sends the invite and says so", async () => {
    const res = await call(owner.accessToken, "POST", "/admin/users", { phone: generatePhone(), role: "staff" });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: { id: string }; invite_status: string };
    made.push(body.user.id);
    expect(body.invite_status).toBe("sent");
    expect((await teamRow(body.user.id))?.invite_status).toBe("sent");
  });

  it("a team member with a password cannot sign in with a code alone; one without sets it", async () => {
    const phone = generatePhone();
    const signUp = await fetch(`${BASE}/auth/otp/verify`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code: await code(phone), new_password: "Lemon-Tree-42" }),
    });
    expect(signUp.status).toBe(200);
    const token = ((await signUp.json()) as { access_token: string }).access_token;
    const id = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub as string;
    made.push(id);
    expect((await db.from("users").update({ role: "staff" }).eq("id", id)).error).toBeNull();

    const codeOnly = await fetch(`${BASE}/auth/otp/verify`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code: await code(phone) }),
    });
    expect(codeOnly.status).toBe(400);
    expect(await codeOnly.json()).toEqual({ error: "password_required" });
    expect((await teamRow(id))?.has_password).toBe(true);
  });
});
