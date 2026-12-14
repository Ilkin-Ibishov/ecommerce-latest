import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

/**
 * Phone and password sign-in through Express (design note password-sign-in.md). Database rules:
 * supabase/tests/password_sign_in.test.sql. Each test uses its own random phone, so tests never share a throttle.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { persistSession: false },
});

const GOOD = "Lemon-Tree-42";
const OTHER = "Pomegranate-77";
const made: string[] = [];

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

async function code(phone: string): Promise<string> {
  const res = await fetch(`${BASE}/dev/mock-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  return ((await res.json()) as { code: string }).code;
}

/** Signs a new phone up with a code and a password; returns the session answer. */
async function signUp(phone: string, password: string): Promise<{ access_token: string; has_password: boolean }> {
  const res = await post("/auth/otp/verify", { phone, code: await code(phone), new_password: password });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { access_token: string; has_password: boolean };
  const userId = JSON.parse(Buffer.from(body.access_token.split(".")[1], "base64url").toString()).sub as string;
  made.push(userId);
  return body;
}

const profileStatus = async (token: string) =>
  (await fetch(`${BASE}/profile`, { headers: { Authorization: `Bearer ${token}` } })).status;

afterAll(async () => {
  for (const id of made) await cleanupTestUser(id);
});

describe("password sign-in", () => {
  it("a weak password is refused before the code is used, then a good one signs up", async () => {
    const phone = generatePhone();
    const c = await code(phone);
    const weak = await post("/auth/otp/verify", { phone, code: c, new_password: "password123" });
    expect(weak.status).toBe(400);
    expect(await weak.json()).toEqual({ error: "weak_password", reason: "too_common" });
    const withPhone = await post("/auth/otp/verify", { phone, code: c, new_password: `x${phone.slice(4)}` });
    expect(await withPhone.json()).toEqual({ error: "weak_password", reason: "contains_phone" });

    const ok = await post("/auth/otp/verify", { phone, code: c, new_password: GOOD });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { access_token: string; has_password: boolean };
    expect(body.has_password).toBe(true);
    made.push(JSON.parse(Buffer.from(body.access_token.split(".")[1], "base64url").toString()).sub);
  });

  it("signs in with the right password and answers one 401 for a wrong password and an unknown phone", async () => {
    const phone = generatePhone();
    await signUp(phone, GOOD);

    const ok = await post("/auth/password/login", { phone, password: GOOD });
    expect(ok.status).toBe(200);
    const session = (await ok.json()) as { access_token: string; has_password: boolean };
    expect(session.has_password).toBe(true);
    expect(await profileStatus(session.access_token)).toBe(200);

    const wrong = await post("/auth/password/login", { phone, password: OTHER });
    const unknown = await post("/auth/password/login", { phone: generatePhone(), password: GOOD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: "invalid_credentials" });
    expect(await unknown.json()).toEqual({ error: "invalid_credentials" });
  });

  it("an account made by code alone has no password, and the password sign-in refuses it the same way", async () => {
    const phone = generatePhone();
    const session = await loginTestUser(ORIGIN, phone);
    made.push(session.userId);
    const again = await post("/auth/otp/verify", { phone, code: await code(phone) });
    expect(((await again.json()) as { has_password: boolean }).has_password).toBe(false);
    expect((await post("/auth/password/login", { phone, password: GOOD })).status).toBe(401);
  });

  it("five wrong passwords start a wait, and even the right password waits", async () => {
    const phone = generatePhone();
    await signUp(phone, GOOD);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await post("/auth/password/login", { phone, password: OTHER })).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401]);
    const blocked = await post("/auth/password/login", { phone, password: GOOD });
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { error: string; retry_after: number };
    expect(body.error).toBe("too_many_attempts");
    expect(body.retry_after).toBeGreaterThan(800);

    // A WhatsApp code proves the phone and clears the wait.
    await post("/auth/otp/verify", { phone, code: await code(phone), new_password: GOOD });
    expect((await post("/auth/password/login", { phone, password: GOOD })).status).toBe(200);
  });

  it("a reset to a different password ends the old sessions; the same password again ends none", async () => {
    const phone = generatePhone();
    const first = await signUp(phone, GOOD);
    expect(await profileStatus(first.access_token)).toBe(200);

    const same = await post("/auth/otp/verify", { phone, code: await code(phone), new_password: GOOD });
    expect(same.status).toBe(200);
    expect(await profileStatus(first.access_token)).toBe(200);

    const reset = await post("/auth/otp/verify", { phone, code: await code(phone), new_password: OTHER });
    expect(reset.status).toBe(200);
    const fresh = (await reset.json()) as { access_token: string };
    expect(await profileStatus(first.access_token)).toBe(401);
    expect(await profileStatus(fresh.access_token)).toBe(200);
    expect((await post("/auth/password/login", { phone, password: GOOD })).status).toBe(401);
    expect((await post("/auth/password/login", { phone, password: OTHER })).status).toBe(200);
  });
});

describe("owner clears a seller's password", () => {
  let owner: AuthSession;

  beforeAll(async () => {
    owner = await loginTestUser(ORIGIN, generatePhone());
    made.push(owner.userId);
    const { error } = await db.from("users").update({ role: "admin" }).eq("id", owner.userId);
    if (error) throw new Error(`set role admin: ${error.message}`);
  });

  it("clears a courier's password and ends their sessions; refuses a customer and an unknown id", async () => {
    const phone = generatePhone();
    const courier = await signUp(phone, GOOD);
    const courierId = made[made.length - 1];
    expect((await db.from("users").update({ role: "courier" }).eq("id", courierId)).error).toBeNull();

    const res = await post(`/admin/users/${courierId}/reset-password`, {}, owner.accessToken);
    expect(res.status).toBe(200);
    expect(await profileStatus(courier.access_token)).toBe(401);
    expect((await post("/auth/password/login", { phone, password: GOOD })).status).toBe(401);

    const customerPhone = generatePhone();
    await signUp(customerPhone, GOOD);
    const customerId = made[made.length - 1];
    const refused = await post(`/admin/users/${customerId}/reset-password`, {}, owner.accessToken);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "not_staff" });

    const missing = await post("/admin/users/00000000-0000-4000-8000-00000000abcd/reset-password", {}, owner.accessToken);
    expect(missing.status).toBe(404);
  });

  it("a seller cannot clear anyone's password", async () => {
    const seller = await signUp(generatePhone(), GOOD);
    const sellerId = made[made.length - 1];
    expect((await db.from("users").update({ role: "staff" }).eq("id", sellerId)).error).toBeNull();
    const res = await post(`/admin/users/${owner.userId}/reset-password`, {}, seller.access_token);
    expect(res.status).toBe(403);
  });
});
