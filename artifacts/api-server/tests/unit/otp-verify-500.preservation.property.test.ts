import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import express, { type Express } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import fc from "fast-check";
import { errorHandler } from "../../src/middlewares/errorHandler.js";

process.env.E2E_DISABLE_AUTH_RATELIMIT = "1";

const TEST_PHONE = "+994550000001";
const TEST_CODE = "999999";
const TEST_PHONES = new Set(["+994550000001", "+994550000002", "+994550000003"]);

const state = vi.hoisted(() => ({
  existingRow: { id: "00000000-0000-4000-8000-000000000001" } as { id: string } | null,
  signIn: {
    data: {
      session: {
        access_token: "preservation-access-token",
        refresh_token: "preservation-refresh-token",
      },
    },
    error: null as { message: string } | null,
  },
}));

vi.mock("../../src/lib/supabase", () => {
  const usersBuilder: Record<string, unknown> = {
    select: () => usersBuilder,
    eq: () => usersBuilder,
    maybeSingle: async () => ({ data: state.existingRow, error: null }),
    upsert: async () => ({ data: null, error: null }),
  };
  const adminClient = {
    from: () => usersBuilder,
    auth: {
      admin: {
        createUser: async () => ({ data: null, error: null }),
        listUsers: async () => ({ data: { users: [] }, error: null }),
        updateUserById: async () => ({ data: null, error: null }),
        generateLink: async () => ({ data: { properties: { hashed_token: "hash" } }, error: null }),
      },
    },
  };
  const anonClient = {
    auth: { verifyOtp: async () => state.signIn },
  };
  return { getAdminSupabase: () => adminClient, getSupabase: () => anonClient };
});

let capturedError: Error | null = null;

async function buildApp(): Promise<Express> {
  const { default: authRouter } = await import("../../src/routes/auth.js");
  const app = express();
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    (req as unknown as { log: Record<string, () => void> }).log = {
      error: () => {},
      info: () => {},
      warn: () => {},
      debug: () => {},
    };
    next();
  });
  app.use(express.json());
  app.use("/api", authRouter);
  app.use((err: Error, _req: express.Request, _res: express.Response, next: express.NextFunction) => {
    capturedError = err;
    next(err);
  });
  app.use(errorHandler);
  return app;
}

type VerifyBody = {
  success?: boolean;
  isNew?: boolean;
  error?: string;
  reason?: string;
  access_token?: string;
  refresh_token?: string;
};

describe("POST /api/auth/otp/verify behavior", () => {
  let server: Server;
  let baseUrl: string;

  async function postVerify(payload: Record<string, unknown>): Promise<{ status: number; body: VerifyBody }> {
    const res = await fetch(`${baseUrl}/api/auth/otp/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: res.status, body: (await res.json()) as VerifyBody };
  }

  beforeAll(async () => {
    const app = await buildApp();
    await new Promise<void>((resolveListen) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        resolveListen();
      });
    });
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server.close(() => r()));
  });

  beforeEach(() => {
    capturedError = null;
    state.existingRow = { id: "00000000-0000-4000-8000-000000000001" };
  });

  it("already-linked verify is idempotent and returns 200 with tokens", async () => {
    const first = await postVerify({ phone: TEST_PHONE, code: TEST_CODE });
    const second = await postVerify({ phone: TEST_PHONE, code: TEST_CODE });

    for (const r of [first, second]) {
      expect(r.status).toBe(200);
      expect(r.body.success).toBe(true);
      expect(r.body.isNew).toBe(false);
      expect(r.body.access_token).toBe("preservation-access-token");
      expect(r.body.refresh_token).toBe("preservation-refresh-token");
    }
    expect(capturedError).toBeNull();
  });

  it("property: missing or blank phone/code returns 400", async () => {
    const fieldArb = fc.constantFrom<string | undefined>(undefined, "", "+994551112233");
    const codeArb = fc.constantFrom<string | undefined>(undefined, "", "123456");

    await fc.assert(
      fc.asyncProperty(fieldArb, codeArb, async (phone, code) => {
        fc.pre(!phone || !code);
        const payload: Record<string, unknown> = {};
        if (phone !== undefined) payload.phone = phone;
        if (code !== undefined) payload.code = code;

        const { status, body } = await postVerify(payload);
        expect(status).toBe(400);
        expect(body.error).toBe("Phone and code are required");
      }),
      { numRuns: 30 },
    );
    expect(capturedError).toBeNull();
  });

  it("property: valid-format phones with wrong codes return 400 Verification failed", async () => {
    const suffixArb = fc.integer({ min: 100_000_000, max: 999_999_999 });
    const codeArb = fc.integer({ min: 100_000, max: 999_999 });

    await fc.assert(
      fc.asyncProperty(suffixArb, codeArb, async (suffix, codeNum) => {
        const phone = `+994${suffix}`;
        const code = String(codeNum);
        fc.pre(!(TEST_PHONES.has(phone) && code === TEST_CODE));

        const { status, body } = await postVerify({ phone, code });
        expect(status).toBe(400);
        expect(body.error).toBe("Verification failed");
        expect(body.reason).toBe("not_found_or_expired");
        expect(body.access_token).toBeUndefined();
      }),
      { numRuns: 40 },
    );
    expect(capturedError).toBeNull();
  });
});
