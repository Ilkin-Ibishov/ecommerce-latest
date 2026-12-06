// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  actorId: "11111111-1111-4111-8111-111111111111",
  rpcSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: mocks.actorId };
    next();
  },
}));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k }) }));

import usersRouter from "../../../api-server/src/routes/admin/users";
import { userErrorKey } from "@/components/admin/user-error-key";
import { UserRoleControl } from "@/components/admin/UserRoleControl";
import messages from "@/lib/i18n/messages";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }>;
  };
}

async function invoke(method: "post" | "patch", path: string, opts: { params?: Record<string, string>; body?: unknown }) {
  const stack = (usersRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method} ${path} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = {
    method: method.toUpperCase(),
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    headers: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CNT-009 & API-006: admin role protection and user phone update error check", () => {
  it("CNT-009: returns 403 cannot_demote_admin when demoting another admin and translates across locales", async () => {
    const otherAdminId = "22222222-2222-4222-8222-222222222222";
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: otherAdminId, phone: "+994501112233", role: "admin" },
              error: null,
            }),
          }),
        }),
      }),
      rpc: mocks.rpcSpy,
    };

    const resCustomer = await invoke("patch", "/admin/users/:id/role", {
      params: { id: otherAdminId },
      body: { role: "customer" },
    });
    expect(resCustomer.status).toBe(403);
    expect(resCustomer.body).toEqual({ error: "cannot_demote_admin" });

    const resStaff = await invoke("patch", "/admin/users/:id/role", {
      params: { id: otherAdminId },
      body: { role: "staff" },
    });
    expect(resStaff.status).toBe(403);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();

    expect(userErrorKey("cannot_demote_admin")).toBe("Admin.Users.error.cannot_demote_admin");
    for (const loc of ["az", "en", "ru"] as const) {
      expect(messages[loc].Admin.Users.error.cannot_demote_admin).toBeTruthy();
    }

    render(
      React.createElement(UserRoleControl, {
        userId: otherAdminId,
        role: "admin",
        callerId: mocks.actorId,
        saving: false,
        onChangeRole: vi.fn(),
      }),
    );
    const select = screen.getByLabelText("Admin.Users.changeRole") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
  });

  it("API-006: POST /admin/users returns 500 when phone normalization update fails and skips set_user_role", async () => {
    const existingId = "33333333-3333-4333-8333-333333333333";
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({
          in: async () => ({
            data: [{ id: existingId, phone: "994501234567", full_name: "Existing", role: "customer" }],
            error: null,
          }),
        }),
        update: () => ({
          eq: async () => ({ error: { code: "XX000", message: "db error" } }),
        }),
      }),
      rpc: mocks.rpcSpy,
    };

    const res = await invoke("post", "/admin/users", {
      body: { phone: "+994501234567", role: "staff" },
    });
    expect(res.status).toBe(500);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });
});
