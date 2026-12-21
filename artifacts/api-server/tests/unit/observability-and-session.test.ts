import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const mocks = vi.hoisted(() => ({
  captureException: vi.fn(),
  setTag: vi.fn(),
  setUser: vi.fn(),
  setContext: vi.fn(),
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  updateUserById: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock("@sentry/node", () => ({
  init: vi.fn(),
  pinoIntegration: vi.fn(),
  flush: vi.fn().mockResolvedValue(true),
  captureException: mocks.captureException,
  withScope: (cb: (scope: unknown) => void) =>
    cb({ setTag: mocks.setTag, setUser: mocks.setUser, setContext: mocks.setContext }),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    auth: {
      admin: {
        getUserById: mocks.getUserById,
        generateLink: mocks.generateLink,
        updateUserById: mocks.updateUserById,
      },
    },
  }),
  getSupabase: () => ({
    auth: {
      verifyOtp: mocks.verifyOtp,
    },
  }),
}));

import { extractErrorDetails, isAuthServerError, reportRequestError } from "../../src/lib/observability";
import { sendDbError, sendInternalError } from "../../src/lib/db-error";
import { issueSessionDetailed } from "../../src/lib/auth-session";
import { errorHandler } from "../../src/middlewares/errorHandler";

describe("observability & db-error Sentry reporting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("extracts PostgREST/Auth metadata and sets fallback route on middleware errors", () => {
    const req = {
      id: "req-1",
      method: "POST",
      baseUrl: "",
      path: "/api/sentry-tunnel",
      store: { id: "store-1", slug: "demo" },
      user: { id: "user-1" },
      userRole: "staff",
      storeRole: { id: "role-1", name: "Satıcı" },
    } as unknown as Request;

    const dbErr = {
      message: "duplicate key for +994501234567",
      code: "23505",
      details: "Key (phone, email)=(+994501234567, a@example.com) already exists.",
      hint: "check migration",
      status: 500,
    };
    expect(extractErrorDetails(dbErr)).toEqual({
      code: "23505",
      status: 500,
      details: "Key (phone, email)=([REDACTED_PHONE], [REDACTED_EMAIL]) already exists.",
      hint: "check migration",
    });

    reportRequestError(req, dbErr, "DB error");

    expect(mocks.setTag).toHaveBeenCalledWith("route", "POST /api/sentry-tunnel");
    expect(mocks.setTag).toHaveBeenCalledWith("store_slug", "demo");
    expect(mocks.setTag).toHaveBeenCalledWith("user_role", "staff");
    expect(mocks.setTag).toHaveBeenCalledWith("store_role_id", "role-1"); // #538 §9.1
    expect(mocks.setTag).toHaveBeenCalledWith("error_code", "23505");
    expect(mocks.setUser).toHaveBeenCalledWith({ id: "user-1" });
    expect(mocks.setContext).toHaveBeenCalledWith("error_details", {
      code: "23505",
      status: 500,
      details: "Key (phone, email)=([REDACTED_PHONE], [REDACTED_EMAIL]) already exists.",
      hint: "check migration",
    });
    expect(mocks.captureException).toHaveBeenCalledTimes(1);
    const captured = mocks.captureException.mock.calls[0][0] as Error;
    expect(captured.message).toBe("duplicate key for [REDACTED_PHONE]");
    expect(isAuthServerError({ name: "AuthRetryableFetchError", status: 0 })).toBe(true);
    expect(isAuthServerError({ name: "AuthApiError", status: 400 })).toBe(false);
  });

  it("reports internal DB 500s via sendDbError and sendInternalError", () => {
    const req = { id: "req-2", method: "GET", path: "/orders", log: { error: vi.fn() } } as unknown as Request;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    sendDbError(req, res, { code: "XX000", message: "internal failure" }, { logMessage: "Orders read failed" });
    expect(mocks.captureException).toHaveBeenCalledTimes(1);

    sendInternalError(req, res, { err: new Error("boom") }, "Unexpected failure");
    expect(mocks.captureException).toHaveBeenCalledTimes(2);
  });
});

describe("issueSessionDetailed", () => {
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() } as unknown as Parameters<
    typeof issueSessionDetailed
  >[0];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("issues session via generateLink without calling updateUserById when email is confirmed", async () => {
    mocks.getUserById.mockResolvedValueOnce({
      data: { user: { email: "994501234567.s1@phoneauth.internal", email_confirmed_at: "2026-01-01T00:00:00Z" } },
      error: null,
    });
    mocks.generateLink.mockResolvedValueOnce({ data: { properties: { hashed_token: "tok" } }, error: null });
    mocks.verifyOtp.mockResolvedValueOnce({
      data: { session: { access_token: "acc", refresh_token: "ref" } },
      error: null,
    });

    const res = await issueSessionDetailed(log, "u1", "994501234567.s1@phoneauth.internal");
    expect(res).toEqual({ ok: true, tokens: { access_token: "acc", refresh_token: "ref" } });
    expect(mocks.updateUserById).not.toHaveBeenCalled();
  });

  it("syncs updateUserById before generateLink for phone-only accounts and surfaces 500 errors", async () => {
    mocks.getUserById.mockResolvedValueOnce({ data: { user: { email: null, email_confirmed_at: null } }, error: null });
    mocks.updateUserById.mockResolvedValueOnce({
      data: null,
      error: { message: "Database error", status: 500, code: "unexpected_failure" },
    });

    const res = await issueSessionDetailed(log, "u1", "994501234567.s1@phoneauth.internal");
    expect(res.ok).toBe(false);
    expect(mocks.updateUserById).toHaveBeenCalledTimes(1);
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ errorStatus: 500, errorCode: "unexpected_failure", userId: "u1" }),
      "[Auth Session] updateUser for session failed",
    );
  });
});

describe("errorHandler client 4xx vs internal 500", () => {
  beforeEach(() => vi.clearAllMocks());
  const makeRes = () => ({ headersSent: false, status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() }) as unknown as Response;

  it("handles request.aborted as 400 warn without reporting 500 to Sentry", () => {
    const req = { method: "POST", path: "/api/sentry-tunnel", log: { warn: vi.fn(), error: vi.fn() } } as unknown as Request;
    const res = makeRes();

    errorHandler({ message: "request aborted", type: "request.aborted", status: 400 }, req, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Request aborted" });
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("handles entity.too.large and entity.parse.failed with 4xx and no Sentry event", () => {
    const req = { method: "POST", path: "/api/sentry-tunnel", log: { warn: vi.fn(), error: vi.fn() } } as unknown as Request;
    const res1 = makeRes();
    errorHandler({ message: "too large", type: "entity.too.large", status: 413 }, req, res1, vi.fn());
    expect(res1.status).toHaveBeenCalledWith(413);
    expect(res1.json).toHaveBeenCalledWith({ error: "Payload too large" });

    const res2 = makeRes();
    errorHandler({ message: "bad json", type: "entity.parse.failed", status: 400 }, req, res2, vi.fn());
    expect(res2.status).toHaveBeenCalledWith(400);
    expect(res2.json).toHaveBeenCalledWith({ error: "Invalid request body" });
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("reports unexpected 5xx errors to Sentry and responds with 500", () => {
    const req = { id: "r-500", method: "GET", path: "/api/boom", log: { warn: vi.fn(), error: vi.fn() } } as unknown as Request;
    const res = makeRes();

    errorHandler(new Error("boom"), req, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Internal server error" });
    expect(mocks.captureException).toHaveBeenCalledTimes(1);
  });
});
