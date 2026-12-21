import { describe, it, expect, vi } from "vitest";
import express from "express";
import cors from "cors";
import type { AddressInfo } from "node:net";
import { CorsOriginError, corsRejection } from "../../src/middlewares/corsRejection";

/** A tiny app wired like app.ts: cors with a refusing origin check, then corsRejection, then a 500 handler. */
function buildApp() {
  const app = express();
  app.use(
    cors({
      origin: (origin, callback) =>
        origin === "https://allowed.example" ? callback(null, true) : callback(new CorsOriginError()),
      credentials: true,
    }),
  );
  app.use(corsRejection);
  app.get("/ping", (_req, res) => {
    res.json({ ok: true });
  });
  app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: "Internal server error" });
  });
  return app;
}

async function get(origin: string) {
  const server = buildApp().listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/ping`, { headers: { Origin: origin } });
    return { status: res.status, body: await res.json(), acao: res.headers.get("access-control-allow-origin") };
  } finally {
    server.close();
  }
}

describe("corsRejection", () => {
  it("answers a refused origin with 403, not 500", async () => {
    const r = await get("https://other.example");
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: "Origin not allowed" });
    expect(r.acao).toBeNull();
  });

  it("lets an allowed origin through", async () => {
    const r = await get("https://allowed.example");
    expect(r.status).toBe(200);
    expect(r.acao).toBe("https://allowed.example");
  });

  it("passes any other error on unchanged", () => {
    const next = vi.fn();
    const err = new Error("boom");
    corsRejection(err, {} as express.Request, {} as express.Response, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});
