import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const mocks = vi.hoisted(() => ({
  sentryDsn: undefined as string | undefined,
  fetchSpy: vi.fn(),
}));

vi.mock("../../src/lib/config", () => ({
  config: {
    get sentryDsn() { return mocks.sentryDsn; },
  },
}));

import { sentryTunnelHandler } from "../../src/routes/sentry-tunnel";

function mockRes() {
  let statusCode = 200;
  let jsonBody: unknown;
  const headers: Record<string, string> = {};
  const res = {
    writableEnded: false,
    setHeader(name: string, value: string) { headers[name] = value; return this; },
    status(code: number) { statusCode = code; return this; },
    json(payload: unknown) { jsonBody = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
  return {
    res: res as unknown as Response,
    getStatus: () => statusCode,
    getJson: () => jsonBody,
    getHeader: (name: string) => headers[name],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sentryDsn = "https://abc@o4512067995369472.ingest.de.sentry.io/111111";
  vi.stubGlobal("fetch", mocks.fetchSpy);
});

describe("POST /api/sentry-tunnel", () => {
  it("rejects empty body with 400", async () => {
    const { res, getStatus } = mockRes();
    await sentryTunnelHandler({ body: Buffer.alloc(0) } as unknown as Request, res);
    expect(getStatus()).toBe(400);
    expect(mocks.fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects non-Sentry DSNs (SSRF guard) with 403", async () => {
    const envelope = Buffer.from(JSON.stringify({ dsn: "https://key@evil.example.com/123" }) + "\n{}");
    const { res, getStatus } = mockRes();
    await sentryTunnelHandler({ body: envelope } as unknown as Request, res);
    expect(getStatus()).toBe(403);
    expect(mocks.fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a different Sentry org host when SENTRY_DSN is configured", async () => {
    const envelope = Buffer.from(JSON.stringify({ dsn: "https://key@o999999.ingest.sentry.io/123" }) + "\n{}");
    const { res, getStatus } = mockRes();
    await sentryTunnelHandler({ body: envelope } as unknown as Request, res);
    expect(getStatus()).toBe(403);
    expect(mocks.fetchSpy).not.toHaveBeenCalled();
  });

  it("forwards valid envelope for matching Sentry org host, sets CORP header, and cancels upstream body", async () => {
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    mocks.fetchSpy.mockResolvedValue({ status: 200, body: { cancel: cancelSpy } });
    const envelope = Buffer.from(JSON.stringify({ dsn: "https://key@o4512067995369472.ingest.de.sentry.io/4512600398168144" }) + "\n{}");
    const { res, getStatus, getHeader } = mockRes();
    await sentryTunnelHandler({ body: envelope } as unknown as Request, res);
    expect(getStatus()).toBe(200);
    expect(getHeader("Cross-Origin-Resource-Policy")).toBe("cross-origin");
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(mocks.fetchSpy).toHaveBeenCalledWith(
      "https://o4512067995369472.ingest.de.sentry.io/api/4512600398168144/envelope/",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("returns 502 when Sentry upstream fetch rejects", async () => {
    mocks.fetchSpy.mockRejectedValue(new Error("timeout"));
    const envelope = Buffer.from(JSON.stringify({ dsn: "https://key@o4512067995369472.ingest.de.sentry.io/4512600398168144" }) + "\n{}");
    const { res, getStatus, getJson } = mockRes();
    await sentryTunnelHandler({ body: envelope } as unknown as Request, res);
    expect(getStatus()).toBe(502);
    expect(getJson()).toEqual({ error: "Sentry upstream unreachable" });
  });

  it("rejects forwarding with 403 when server SENTRY_DSN is unset", async () => {
    mocks.sentryDsn = undefined;
    const envelope = Buffer.from(JSON.stringify({ dsn: "https://key@o4512067995369472.ingest.de.sentry.io/4512600398168144" }) + "\n{}");
    const { res, getStatus } = mockRes();
    await sentryTunnelHandler({ body: envelope } as unknown as Request, res);
    expect(getStatus()).toBe(403);
    expect(mocks.fetchSpy).not.toHaveBeenCalled();
  });
});
