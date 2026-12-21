import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Logger } from "pino";

// IP block (Ilkin 2026-12-14, lib/ip-block.ts): the code gate and the sign-in check, with the database mocked.
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  events: [] as Array<{ storeId: string; event: string; ip?: string | null }>,
}));

vi.mock("../../src/lib/supabase", () => ({ getAdminSupabase: () => ({ rpc: h.rpc }) }));
vi.mock("../../src/lib/auth-security", () => ({
  recordAuthEvent: async (_log: unknown, storeId: string, event: string, d: { ip?: string | null }) => {
    h.events.push({ storeId, event, ip: d.ip });
  },
}));

import { isIpBlocked, passIpCodeGate, IP_DAILY_CODE_LIMIT } from "../../src/lib/ip-block";
import { ipBlockGuard } from "../../src/middlewares/ip-block";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() } as unknown as Logger;
const STORE = DEFAULT_STORE_ID;

beforeEach(() => {
  h.rpc.mockReset();
  h.events.length = 0;
});

describe("passIpCodeGate", () => {
  it("lets a code through and sends the limit of 20", async () => {
    h.rpc.mockResolvedValue({ data: { allowed: true, blocked: false }, error: null });
    expect(await passIpCodeGate(log, STORE, "203.0.113.7")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("otp_ip_gate", { p_store_id: STORE, p_ip: "203.0.113.7", p_max: 20 });
    expect(IP_DAILY_CODE_LIMIT).toBe(20);
    expect(h.events).toEqual([]);
  });

  it("refuses the code and writes the block to the audit log when the IP is blocked now", async () => {
    h.rpc.mockResolvedValue({ data: { allowed: false, blocked: true }, error: null });
    expect(await passIpCodeGate(log, STORE, "203.0.113.7")).toBe(false);
    expect(h.events).toEqual([{ storeId: STORE, event: "ip_blocked", ip: "203.0.113.7" }]);
  });

  it("refuses an IP that was already blocked without a second audit row", async () => {
    h.rpc.mockResolvedValue({ data: { allowed: false, blocked: false }, error: null });
    expect(await passIpCodeGate(log, STORE, "203.0.113.7")).toBe(false);
    expect(h.events).toEqual([]);
  });

  it("fails open on a database error", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await passIpCodeGate(log, STORE, "203.0.113.7")).toBe(true);
  });
});

describe("ipBlockGuard", () => {
  const run = async (blocked: boolean | "error") => {
    h.rpc.mockResolvedValue(blocked === "error" ? { data: null, error: { message: "down" } } : { data: blocked, error: null });
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await ipBlockGuard({ ip: "203.0.113.7", log } as never, res as never, next);
    return { res, next };
  };

  it("answers 403 ip_blocked for a blocked IP", async () => {
    const { res, next } = await run(true);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "ip_blocked", reason: "ip_blocked" });
    expect(next).not.toHaveBeenCalled();
  });

  it("passes an IP that is not blocked, and passes on a database error", async () => {
    expect((await run(false)).next).toHaveBeenCalled();
    expect((await run("error")).next).toHaveBeenCalled();
  });

  it("isIpBlocked is false without an IP", async () => {
    expect(await isIpBlocked(log, undefined)).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
