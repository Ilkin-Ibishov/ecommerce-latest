import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

// The session middlewares start their role read with the token's unverified subject while Supabase Auth checks the
// token (one round trip saved per signed-in request). The early result counts only after Auth confirms the same id.
const h = vi.hoisted(() => ({
  getUser: vi.fn(),
}));

vi.mock("../../src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getUser: h.getUser } }),
  getAdminSupabase: vi.fn(),
}));

import { unverifiedSubject, verifyBearerUserAnd } from "../../src/middlewares/verifyBearerUser";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function jwt(payload: Record<string, unknown>): string {
  const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${part({ alg: "ES256" })}.${part(payload)}.sig`;
}

function req(token: string | null): Request {
  return { headers: token ? { authorization: `Bearer ${token}` } : {} } as unknown as Request;
}

function res() {
  const r = { status: vi.fn(), json: vi.fn() };
  r.status.mockReturnValue(r);
  r.json.mockReturnValue(r);
  return r;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  h.getUser.mockReset();
});

describe("unverifiedSubject", () => {
  it("reads a uuid sub from a JWT payload", () => {
    expect(unverifiedSubject(jwt({ sub: A }))).toBe(A);
  });

  it("is null for a non-JWT, a broken payload or a non-uuid sub", () => {
    expect(unverifiedSubject("t")).toBeNull();
    expect(unverifiedSubject("a.%%%.c")).toBeNull();
    expect(unverifiedSubject(jwt({ sub: "admin-1" }))).toBeNull();
    expect(unverifiedSubject(jwt({}))).toBeNull();
  });
});

describe("verifyBearerUserAnd", () => {
  it("starts the read before Auth has answered and uses it when Auth confirms the same id", async () => {
    const auth = deferred<{ data: { user: { id: string } | null }; error: null }>();
    h.getUser.mockReturnValue(auth.promise);
    const read = vi.fn(async (id: string) => ({ role: "admin", id }));

    const pending = verifyBearerUserAnd(req(jwt({ sub: A })), res() as unknown as Response, { logContext: "t" }, read);
    await new Promise((r) => setTimeout(r, 0));
    expect(read).toHaveBeenCalledWith(A); // already running while Auth is still pending

    auth.resolve({ data: { user: { id: A } }, error: null });
    const out = await pending;
    expect(out?.user.id).toBe(A);
    expect(out?.loaded).toEqual({ role: "admin", id: A });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("drops the early read and reads again for the verified id when they differ", async () => {
    h.getUser.mockResolvedValue({ data: { user: { id: B } }, error: null });
    const read = vi.fn(async (id: string) => ({ id }));

    const out = await verifyBearerUserAnd(req(jwt({ sub: A })), res() as unknown as Response, { logContext: "t" }, read);
    expect(out?.loaded).toEqual({ id: B });
    expect(read).toHaveBeenLastCalledWith(B);
  });

  it("answers 401 and never returns the early read when Auth rejects the token", async () => {
    h.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401, message: "invalid JWT" } });
    const read = vi.fn(async () => {
      throw new Error("must not surface");
    });
    const r = res();

    const out = await verifyBearerUserAnd(req(jwt({ sub: A })), r as unknown as Response, { logContext: "t" }, read);
    expect(out).toBeNull();
    expect(r.status).toHaveBeenCalledWith(401);
  });

  it("reads only after verification for a token without a usable subject", async () => {
    const order: string[] = [];
    h.getUser.mockImplementation(async () => {
      order.push("auth");
      return { data: { user: { id: A } }, error: null };
    });
    const read = vi.fn(async (id: string) => {
      order.push(`read:${id}`);
      return id;
    });

    const out = await verifyBearerUserAnd(req("opaque-token"), res() as unknown as Response, { logContext: "t" }, read);
    expect(out?.loaded).toBe(A);
    expect(order).toEqual(["auth", `read:${A}`]);
  });

  it("answers 401 without a read when there is no token", async () => {
    const read = vi.fn();
    const r = res();
    expect(await verifyBearerUserAnd(req(null), r as unknown as Response, { logContext: "t" }, read)).toBeNull();
    expect(r.status).toHaveBeenCalledWith(401);
    expect(read).not.toHaveBeenCalled();
  });
});
