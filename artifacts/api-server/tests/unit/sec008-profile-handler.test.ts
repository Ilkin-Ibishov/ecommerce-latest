import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const h = vi.hoisted(() => {
  const TOKEN_ID = "token-user-id-1111-2222-3333";
  const capture: {
    fromArg: string | null;
    updateArg: Record<string, unknown> | null;
    eqCol: string | null;
    eqVal: unknown;
    called: boolean;
  } = { fromArg: null, updateArg: null, eqCol: null, eqVal: undefined, called: false };

  function reset() {
    capture.fromArg = null;
    capture.updateArg = null;
    capture.eqCol = null;
    capture.eqVal = undefined;
    capture.called = false;
  }

  return { TOKEN_ID, capture, reset };
});

vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: { authUser?: { id: string } }, _res: unknown, next: () => void): void => {
    req.authUser = { id: h.TOKEN_ID };
    next();
  },
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from(table: string) {
      h.capture.fromArg = table;
      return {
        update(updates: Record<string, unknown>) {
          h.capture.called = true;
          h.capture.updateArg = updates;
          const chain = {
            eq(col: string, val: unknown) {
              if (col === "store_id") return chain;
              h.capture.eqCol = col;
              h.capture.eqVal = val;
              return {
                select() {
                  return {
                    async single() {
                      return {
                        data: {
                          full_name: (updates.full_name as string | null) ?? null,
                          phone: null,
                          default_address: (updates.default_address as string | null) ?? null,
                        },
                        error: null,
                      };
                    },
                  };
                },
              };
            },
          };
          return chain;
        },
      };
    },
  }),
}));

const ATTACKER_ID = "attacker-id-9999-aaaa-bbbb";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const profileRouter = (await import("../../src/routes/profile")).default;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    next();
  });
  app.use(profileRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => h.reset());

describe("PATCH /profile id derivation and whitelist", () => {
  it("derives the update target id from req.authUser, not the body", async () => {
    const res = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: "Token Target" }),
    });

    expect(res.status).toBe(200);
    expect(h.capture.called).toBe(true);
    expect(h.capture.fromArg).toBe("users");
    expect(h.capture.eqCol).toBe("id");
    expect(h.capture.eqVal).toBe(h.TOKEN_ID);
  });

  it("rejects attacker-supplied body id with 400 and never calls update", async () => {
    const res = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: ATTACKER_ID, full_name: "Token Target" }),
    });

    expect(res.status).toBe(400);
    expect(h.capture.called).toBe(false);
    expect(h.capture.eqVal).not.toBe(ATTACKER_ID);
  });

  it("only writes whitelisted columns (never role)", async () => {
    const res = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: "Token Target", default_address: "Baku 10" }),
    });

    expect(res.status).toBe(200);
    expect(h.capture.updateArg).not.toBeNull();
    expect(Object.keys(h.capture.updateArg ?? {}).sort()).toEqual(["default_address", "full_name"]);
    expect("role" in (h.capture.updateArg ?? {})).toBe(false);
  });
});
