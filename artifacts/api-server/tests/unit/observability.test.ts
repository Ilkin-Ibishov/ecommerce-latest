import { describe, it, expect, vi } from "vitest";
import express from "express";
import { AddressInfo } from "node:net";
import { reportError, nameRequestSpan } from "../../src/lib/observability";
import { writeAudit } from "../../src/lib/audit";

describe("observability", () => {
  it("reportError is a no-op when Sentry is not initialised", () => {
    expect(() =>
      reportError(new Error("boom"), { requestId: "r1", storeId: "s1" }),
    ).not.toThrow();
  });

  it("nameRequestSpan calls next and adds no listener while Sentry is not initialised", () => {
    const next = vi.fn();
    const on = vi.fn();
    nameRequestSpan({} as never, { on } as never, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(on).not.toHaveBeenCalled();
  });

  it("writeAudit emits a structured log line without the details payload", () => {
    const info = vi.fn();
    const insert = vi.fn().mockResolvedValue({ error: null });
    writeAudit({
      admin: { from: () => ({ insert }) } as never,
      req: { log: { info, error: vi.fn() }, store: { id: "store-1" } } as never,
      actorId: "u1",
      action: "update_order_status",
      entityType: "order",
      entityId: "o1",
      details: { customer_phone: "+994500000000" },
    });
    expect(info).toHaveBeenCalledTimes(1);
    const fields = info.mock.calls[0]![0] as Record<string, unknown>;
    expect(fields).toMatchObject({
      event: "audit",
      action: "update_order_status",
      entity_id: "o1",
      store_id: "store-1",
    });
    expect(JSON.stringify(fields)).not.toContain("994");
  });
});

describe("request id", () => {
  it("echoes a valid inbound X-Request-Id and generates one otherwise", async () => {
    const { default: app } = await import("../../src/app");
    const probe = express();
    probe.use(app);
    const server = probe.listen(0);
    const { port } = server.address() as AddressInfo;
    try {
      const a = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { "x-request-id": "trace-abc-12345" },
      });
      expect(a.headers.get("x-request-id")).toBe("trace-abc-12345");
      const b = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { "x-request-id": "bad id!" },
      });
      expect(b.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
      const preflight = await fetch(`http://127.0.0.1:${port}/api/health`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://test.satio.website",
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "x-store-id",
        },
      });
      expect(preflight.headers.get("access-control-max-age")).toBe("86400");
    } finally {
      server.close();
    }
    // Importing the whole app takes about 4 s alone and more in the full unit run (#338).
  }, 20_000);
});
