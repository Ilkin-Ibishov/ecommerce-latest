import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Permission } from "@workspace/common";

const h = vi.hoisted(() => {
  const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
  const state = {
    role: "staff" as "admin" | "staff",
    permissions: ["counter.view"] as Permission[],
    rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
    rpcResult: { data: { channel_id: "11111111-1111-4111-8111-111111111111", markup_amount: 4.7, charged_amount: 239.7 } as unknown, error: null as unknown },
  };
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    state.rpcCalls.push({ fn, args });
    return state.rpcResult;
  });
  return { ACTOR_ID, state, rpc };
});

vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/middlewares/requireTeam")>();
  const { teamMock } = await import("./helpers/team-mock");
  const session = (req: Request, _res: Response, next: NextFunction) => {
    req.user = { id: h.ACTOR_ID, phone: "+994500000000" } as Request["user"];
    req.userRole = h.state.role;
    req.permissions = new Set(h.state.permissions);
    req.admin = { rpc: h.rpc } as unknown as Request["admin"];
    next();
  };
  return teamMock(actual, session);
});

import counterSalesRouter from "../../src/routes/admin/counter-sales";

const CH_ID = "11111111-1111-4111-8111-111111111111";
let server: Server;
let baseUrl: string;

const post = (path: string, body: unknown) =>
  fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(counterSalesRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.state.role = "staff";
  h.state.permissions = ["counter.view"];
  h.state.rpcCalls.length = 0;
  h.state.rpcResult = { data: { channel_id: CH_ID, markup_amount: 4.7, charged_amount: 239.7 }, error: null };
  h.rpc.mockClear();
});

describe("POST /admin/counter/installment-quote (#407 PR 4)", () => {
  it("allows sellers with counter.view and returns AZN-only quote without markup_pct", async () => {
    const res = await post("/admin/counter/installment-quote", { channel_id: CH_ID, amount: 235 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ channel_id: CH_ID, markup_amount: 4.7, charged_amount: 239.7 });
    expect(h.state.rpcCalls[0]).toEqual({
      fn: "installment_quote",
      args: { p_channel_id: CH_ID, p_amount: 235, p_session_user: h.ACTOR_ID },
    });
  });

  it("rejects invalid payloads and callers without counter.view|counter.manage", async () => {
    expect((await post("/admin/counter/installment-quote", { channel_id: "bad", amount: 100 })).status).toBe(400);
    expect((await post("/admin/counter/installment-quote", { channel_id: CH_ID, amount: -5 })).status).toBe(400);
    h.state.permissions = ["stock.view"];
    expect((await post("/admin/counter/installment-quote", { channel_id: CH_ID, amount: 100 })).status).toBe(403);
  });
});
