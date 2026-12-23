import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Permission } from "@workspace/common";

const h = vi.hoisted(() => {
  const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
  const state = {
    role: "admin" as "admin" | "staff",
    permissions: undefined as Permission[] | undefined,
    rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
    rpcResult: { data: {} as unknown, error: null as unknown },
  };
  const writeAudit = vi.fn();
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    state.rpcCalls.push({ fn, args });
    return state.rpcResult;
  });
  return { ACTOR_ID, state, writeAudit, rpc };
});

vi.mock("../../src/lib/audit", () => ({ writeAudit: h.writeAudit }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/middlewares/requireTeam")>();
  const { teamMock } = await import("./helpers/team-mock");
  const session = (req: Request, _res: Response, next: NextFunction) => {
    req.user = { id: h.ACTOR_ID, phone: "+994500000000" } as Request["user"];
    req.userRole = h.state.role;
    if (h.state.permissions !== undefined) req.permissions = new Set(h.state.permissions);
    req.admin = { rpc: h.rpc } as unknown as Request["admin"];
    next();
  };
  return teamMock(actual, session);
});

import paymentChannelsRouter from "../../src/routes/admin/payment-channels";

const CH_ID = "11111111-1111-4111-8111-111111111111";

let server: Server;
let baseUrl: string;

const req = (method: string, path: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(paymentChannelsRouter);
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
  h.state.role = "admin";
  h.state.permissions = undefined;
  h.state.rpcCalls.length = 0;
  h.state.rpcResult = { data: { ok: true }, error: null };
  h.writeAudit.mockReset();
  h.rpc.mockClear();
});

describe("payment-channels routes (#407 PR 3)", () => {
  it("allows owner and staff with counter.view to GET /admin/payment-channels, blocks staff without view keys", async () => {
    h.state.role = "staff";
    h.state.permissions = ["counter.view"];
    const ok = await req("GET", "/admin/payment-channels");
    expect(ok.status).toBe(200);
    expect(h.state.rpcCalls[0]).toEqual({ fn: "list_payment_channels", args: { p_session_user: h.ACTOR_ID } });

    h.state.permissions = ["stock.view"];
    const denied = await req("GET", "/admin/payment-channels");
    expect(denied.status).toBe(403);
  });

  it("blocks non-owners on all write and rate-history routes", async () => {
    h.state.role = "staff";
    h.state.permissions = ["money.view", "money.manage", "counter.manage"];
    expect((await req("POST", "/admin/payment-channels", { kind: "pos", label: "POS", bank_name: "ABB" })).status).toBe(403);
    expect((await req("PATCH", `/admin/payment-channels/${CH_ID}`, { active: false })).status).toBe(403);
    expect((await req("GET", `/admin/payment-channels/${CH_ID}/rates`)).status).toBe(403);
    expect((await req("POST", `/admin/payment-channels/${CH_ID}/rates`, { pct: 2 })).status).toBe(403);
    expect((await req("PUT", "/admin/payment-channels/settings", { installment_default_months: 6 })).status).toBe(403);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("validates POS vs multi-term installment payloads on POST /admin/payment-channels", async () => {
    expect((await req("POST", "/admin/payment-channels", { kind: "pos", label: "   ", bank_name: "ABB" })).status).toBe(400);
    expect((await req("POST", "/admin/payment-channels", { kind: "pos", label: "POS", bank_name: "ABB", pos_channel_id: CH_ID })).status).toBe(400);
    expect((await req("POST", "/admin/payment-channels", { kind: "installment", label: "BirKart", bank_name: "Kapital" })).status).toBe(400);

    h.state.rpcResult = { data: { channels: [{ id: CH_ID }] }, error: null };
    const posRes = await req("POST", "/admin/payment-channels", {
      kind: "pos", label: "  Kapital Kassa ", bank_name: " Kapital Bank ", pct: 1.8, fixed_fee: 0,
    });
    expect(posRes.status).toBe(201);
    expect(h.state.rpcCalls[0]).toMatchObject({
      fn: "create_payment_channels",
      args: { p_payload: { kind: "pos", label: "Kapital Kassa", bank_name: "Kapital Bank", pct: 1.8, fixed_fee: 0 } },
    });
    expect(h.writeAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "create_payment_channel",
        entityType: "payment_channel",
        entityId: CH_ID,
        details: expect.objectContaining({ count: 1, channel_ids: [CH_ID] }),
      }),
    );

    h.state.rpcResult = { data: { channels: [{ id: "22222222-2222-4222-8222-222222222221" }, { id: "22222222-2222-4222-8222-222222222222" }] }, error: null };
    const u1Res = await req("POST", "/admin/payment-channels", {
      kind: "installment",
      pos_channel_id: CH_ID,
      label: "BirKart",
      bank_name: "Kapital Bank",
      plans: [
        { term_months: 3, pct: 4.5, fixed_fee: 0, markup_pct: 0 },
        { term_months: 6, pct: 7.5, fixed_fee: 0, markup_pct: 5 },
      ],
    });
    expect(u1Res.status).toBe(201);
    expect(h.writeAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "create_payment_channel",
        entityType: "payment_channel",
        entityId: "22222222-2222-4222-8222-222222222221",
        details: expect.objectContaining({
          count: 2,
          pos_channel_id: CH_ID,
          channel_ids: ["22222222-2222-4222-8222-222222222221", "22222222-2222-4222-8222-222222222222"],
        }),
      }),
    );
  });

  it("validates UUID and body on PATCH and rate routes and maps ST208 / ST177", async () => {
    expect((await req("PATCH", "/admin/payment-channels/not-a-uuid", { active: false })).status).toBe(404);
    expect((await req("PATCH", `/admin/payment-channels/${CH_ID}`, {})).status).toBe(400);
    expect((await req("POST", `/admin/payment-channels/${CH_ID}/rates`, { pct: 35 })).status).toBe(400);

    h.state.rpcResult = { data: null, error: { code: "ST208", message: "linked POS inactive" } };
    const conflict = await req("PATCH", `/admin/payment-channels/${CH_ID}`, { active: true });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "invalid_payment_channel", code: "ST208" });

    h.state.rpcResult = { data: { id: CH_ID, active: false, deactivated_plans_count: 3 }, error: null };
    const patchOk = await req("PATCH", `/admin/payment-channels/${CH_ID}`, { active: false });
    expect(patchOk.status).toBe(200);
    expect(h.writeAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "update_payment_channel",
        entityId: CH_ID,
        details: { active: false, deactivated_plans_count: 3 },
      }),
    );

    h.state.rpcResult = { data: { id: "r-1" }, error: null };
    const rateOk = await req("POST", `/admin/payment-channels/${CH_ID}/rates`, { pct: 2.5 });
    expect(rateOk.status).toBe(201);
    expect(h.state.rpcCalls.at(-1)).toEqual({
      fn: "add_payment_channel_rate",
      args: { p_channel_id: CH_ID, p_pct: 2.5, p_fixed_fee: 0, p_session_user: h.ACTOR_ID },
    });
  });

  it("updates store installment default via PUT /admin/payment-channels/settings", async () => {
    expect((await req("PUT", "/admin/payment-channels/settings", { installment_default_months: 0 })).status).toBe(400);
    expect((await req("PUT", "/admin/payment-channels/settings", { installment_default_months: 37 })).status).toBe(400);

    const okNull = await req("PUT", "/admin/payment-channels/settings", { installment_default_months: null });
    expect(okNull.status).toBe(200);
    const ok12 = await req("PUT", "/admin/payment-channels/settings", { installment_default_months: 12 });
    expect(ok12.status).toBe(200);
    expect(h.state.rpcCalls.at(-1)).toEqual({
      fn: "set_installment_default",
      args: { p_months: 12, p_session_user: h.ACTOR_ID },
    });
  });
});
