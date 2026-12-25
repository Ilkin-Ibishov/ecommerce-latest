import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  dueRows: [] as Array<{ store_id: string }>,
  dueError: null as unknown,
  storeById: new Map<string, { data: { id: string; shared_store_id: string | null } | null; error: unknown }>(),
  purgeSharedStoreSpy: vi.fn(),
  markStorePurgedSpy: vi.fn(),
  writePlatformAuditSpy: vi.fn(),
  getCpSpy: vi.fn(),
  captureCheckInSpy: vi.fn(() => "checkin-1"),
}));

vi.mock("@sentry/node", () => ({
  captureCheckIn: mocks.captureCheckInSpy,
}));

vi.mock("../../src/lib/control-plane-supabase", () => ({
  getControlPlaneSupabase: () => {
    mocks.getCpSpy();
    return {
      from: (table: string) => {
        if (table === "store_offboarding") {
          return {
            select: () => ({
              eq: () => ({
                lte: async () => ({ data: mocks.dueRows, error: mocks.dueError }),
              }),
            }),
          };
        }
        if (table === "stores") {
          return {
            select: () => ({
              eq: (_col: string, id: string) => ({
                maybeSingle: async () => mocks.storeById.get(id) ?? { data: null, error: null },
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };
  },
}));

vi.mock("../../src/lib/platform/purge-store", () => ({
  purgeSharedStore: mocks.purgeSharedStoreSpy,
}));

vi.mock("../../src/lib/platform/purge-records", () => ({
  markStorePurged: mocks.markStorePurgedSpy,
}));

vi.mock("../../src/lib/platform/audit", () => ({
  writePlatformAudit: mocks.writePlatformAuditSpy,
}));

import purgeDueRouter, { PURGE_DUE_MONITOR_CONFIG } from "../../src/routes/platform/offboarding-purge-due";

const STORE_OK = "00000000-0000-4000-8000-0000000000a1";
const STORE_ERR = "00000000-0000-4000-8000-0000000000a2";

describe("POST /api/platform/offboarding/purge-due", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.dueRows = [];
    mocks.dueError = null;
    mocks.storeById.clear();
    mocks.purgeSharedStoreSpy.mockResolvedValue({ tables: { products: 2 }, storageObjectsRemoved: 1, authUsersRemoved: 1 });
    mocks.markStorePurgedSpy.mockResolvedValue(null);

    vi.stubEnv("PLATFORM_SCHEDULER_SECRET", "sched-secret-123");
    vi.stubEnv("CONTROL_PLANE_SUPABASE_URL", "https://cp.supabase.co");
    vi.stubEnv("CONTROL_PLANE_SUPABASE_SERVICE_KEY", "cp-service-key");

    const app = express();
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, () => void> }).log = {
        info: () => {},
        warn: () => {},
        error: () => {},
      };
      next();
    });
    app.use("/api", purgeDueRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("rejects missing or wrong scheduler credential with 403", async () => {
    const res = await fetch(`${baseUrl}/api/platform/offboarding/purge-due`, { method: "POST" });
    expect(res.status).toBe(403);
  });

  it("returns 503 instead of crashing with 500 when control plane env vars are unset", async () => {
    vi.stubEnv("CONTROL_PLANE_SUPABASE_URL", "");
    vi.stubEnv("CONTROL_PLANE_SUPABASE_SERVICE_KEY", "");
    const res = await fetch(`${baseUrl}/api/platform/offboarding/purge-due`, {
      method: "POST",
      headers: { "X-Platform-Service-Token": "sched-secret-123" },
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Control plane is not configured" });
    expect(mocks.getCpSpy).not.toHaveBeenCalled();
  });

  it("purges due shared stores and records store lookup errors under failed", async () => {
    mocks.dueRows = [{ store_id: STORE_OK }, { store_id: STORE_ERR }];
    mocks.storeById.set(STORE_OK, { data: { id: STORE_OK, shared_store_id: "shared-1" }, error: null });
    mocks.storeById.set(STORE_ERR, { data: null, error: { message: "db timeout" } });

    const res = await fetch(`${baseUrl}/api/platform/offboarding/purge-due`, {
      method: "POST",
      headers: { "X-Platform-Service-Token": "sched-secret-123" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: { purged: [STORE_OK], failed: [STORE_ERR], skipped: 0 },
    });
    expect(mocks.purgeSharedStoreSpy).toHaveBeenCalledWith("shared-1");
    expect(mocks.markStorePurgedSpy).toHaveBeenCalledTimes(1);
    expect(mocks.writePlatformAuditSpy).toHaveBeenCalledTimes(1);
    expect(mocks.captureCheckInSpy).toHaveBeenNthCalledWith(
      1,
      { monitorSlug: "platform-purge-due", status: "in_progress" },
      expect.objectContaining({ schedule: { type: "crontab", value: "17 3 * * *" }, checkinMargin: 900, timezone: "UTC" }),
    );
    expect(mocks.captureCheckInSpy).toHaveBeenNthCalledWith(
      2,
      { checkInId: "checkin-1", monitorSlug: "platform-purge-due", status: "error" },
      expect.objectContaining({ schedule: { type: "crontab", value: "17 3 * * *" }, checkinMargin: 900, timezone: "UTC" }),
    );
  });

  it("reports ok cron check-in when all due stores succeed", async () => {
    mocks.dueRows = [{ store_id: STORE_OK }];
    mocks.storeById.set(STORE_OK, { data: { id: STORE_OK, shared_store_id: "shared-1" }, error: null });

    const res = await fetch(`${baseUrl}/api/platform/offboarding/purge-due`, {
      method: "POST",
      headers: { "X-Platform-Service-Token": "sched-secret-123" },
    });
    expect(res.status).toBe(200);
    expect(mocks.captureCheckInSpy).toHaveBeenLastCalledWith(
      { checkInId: "checkin-1", monitorSlug: "platform-purge-due", status: "ok" },
      expect.objectContaining({ schedule: { type: "crontab", value: "17 3 * * *" }, checkinMargin: 900, timezone: "UTC" }),
    );
  });

  it("keeps PURGE_DUE_MONITOR_CONFIG.schedule.value in sync with .github/workflows/purge-due.yml", () => {
    const workflowUrl = new URL("../../../../.github/workflows/purge-due.yml", import.meta.url);
    const workflowContent = readFileSync(workflowUrl, "utf8");
    const match = workflowContent.match(/^\s*-\s*cron:\s*["']([^"']+)["']/m);
    expect(match?.[1]).toBe(PURGE_DUE_MONITOR_CONFIG.schedule.value);
    expect(PURGE_DUE_MONITOR_CONFIG.checkinMargin).toBe(900);
  });
});
