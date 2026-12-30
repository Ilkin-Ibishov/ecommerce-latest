import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

// Role authority comes from public.users.role only (read by get_team_access); auth metadata is user-writable.
// #543: was the requireStaffOrAdmin role-source test; that middleware was removed and requireTeam is the team session.
// Lives in the env-validation unit project so it runs under `pnpm test:unit` (no database, no env).
const state = vi.hoisted(() => ({
  access: null as { role: string | null; permissions: string[] } | null,
  user: { id: "u1", email: "u@example.com", app_metadata: { role: "admin" }, user_metadata: { role: "admin" } },
}));

vi.mock("../../src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getClaims: async () => ({ data: state.user ? { claims: { sub: state.user.id } } : null, error: null }) } }),
  getAdminSupabase: () => ({
    rpc: (fn: string) => {
      if (fn !== "get_team_access") throw new Error(`Unexpected rpc: ${fn}`);
      return { maybeSingle: async () => ({ data: state.access, error: null }) };
    },
  }),
}));

async function run() {
  const { requireTeam } = await import("../../src/middlewares/requireTeam");
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const req = { headers: { authorization: "Bearer t" }, store: { id: "s1", slug: "s", status: "active" } };
  const next = vi.fn();
  await requireTeam(req as unknown as Request, res as unknown as Response, next as unknown as NextFunction);
  return { res, next };
}

describe("requireTeam role source", () => {
  beforeEach(() => {
    state.access = null;
  });

  it("403 when metadata says admin but there is no team row", async () => {
    const { res, next } = await run();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("403 when the team row has a null role", async () => {
    state.access = { role: null, permissions: [] };
    const { res, next } = await run();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes when the team row role is admin", async () => {
    state.access = { role: "admin", permissions: [] };
    const { res, next } = await run();
    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });
});
