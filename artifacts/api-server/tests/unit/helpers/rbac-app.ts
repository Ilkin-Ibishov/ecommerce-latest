import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request, Response, NextFunction, Router } from "express";
import type { Permission } from "@workspace/common";
import type { FakeDb } from "./rbac-fake-db";

/**
 * #542: a test session and an HTTP harness for the role and team routes. `session` is what requireTeam would have
 * loaded (helpers/team-mock runs it in place of the real one): the owner, or an employee with the given keys.
 */
export type TestSession = { userId: string; role: "admin" | "staff"; keys: Permission[]; db: FakeDb | null };

export function sessionMiddleware(get: () => TestSession) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const s = get();
    req.user = { id: s.userId };
    req.storeId = "store-a";
    req.userRole = s.role;
    req.permissions = new Set(s.keys);
    req.admin = s.db as unknown as Request["admin"];
    next();
  };
}

export async function startApp(routers: Router[]): Promise<{ base: string; close: () => Promise<void> }> {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void> }).log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    next();
  });
  for (const r of routers) app.use(r);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) };
}

export async function call(base: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> & unknown[] };
}
