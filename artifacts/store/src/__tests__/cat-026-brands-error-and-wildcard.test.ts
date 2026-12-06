// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  ilikeCalls: [] as Array<[string, string]>,
  writeAuditSpy: vi.fn(),
  listResult: {
    rows: [] as unknown[],
    count: 0,
    loading: false,
    error: null,
    page: 1,
    totalPages: 1,
    search: "",
    searchInput: "",
    setSearchInput: vi.fn(),
    refetch: vi.fn(),
  },
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k }) }));
// Stable result object: BrandsPage syncs rows into state in an effect, so a fresh `rows: []`
// on every render would re-trigger it forever.
vi.mock("@/lib/hooks/useAdminList", () => ({ useAdminList: () => mocks.listResult }));
vi.mock("@/lib/hooks/useConfirm", () => ({
  useConfirm: () => ({ confirm: vi.fn(), dialogProps: { open: false, title: "", message: "", onConfirm: vi.fn(), onCancel: vi.fn() } }),
}));
vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "admin-1" };
    req.admin = {
      from: (table: string) => {
        if (table !== "brand_entries") throw new Error(`Unexpected table ${table}`);
        return {
          select: () => ({
            ilike: (col: string, pat: string) => {
              mocks.ilikeCalls.push([col, pat]);
              return { limit: async () => ({ data: [], error: null }) };
            },
            order: () => ({
              limit: async () => ({ data: [{ sort_order: 0 }], error: null }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: "b-new" }, error: null }),
            }),
          }),
        };
      },
    };
    next();
  },
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import BrandsPage from "@/pages/admin/BrandsPage";
import brandsRouter from "../../../api-server/src/routes/admin/brands-management";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("CAT-026: brand form error messages and LIKE wildcard escaping", () => {
  it("shows nameRequired for empty name and saveFailed banner (not invalidUrl) for network failure", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    render(React.createElement(BrandsPage));

    fireEvent.click(screen.getByRole("button", { name: /Admin\.Brands\.addBrand/ }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Brands.save" }));

    expect(await screen.findByText("Admin.Brands.nameRequired")).toBeTruthy();
    expect(screen.queryByText("Admin.Brands.nameExists")).toBeNull();

    fireEvent.change(screen.getByLabelText("Admin.Brands.brandName"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText("Admin.Brands.logoUrl"), { target: { value: "https://cdn.example.com/a.svg" } });
    mocks.adminFetchSpy.mockRejectedValueOnce(new TypeError("Network down"));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Brands.save" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Admin.Brands.saveFailed");
    });
    expect(screen.queryByText("Admin.Brands.invalidUrl")).toBeNull();
  });

  it("escapes _ and % wildcards in brand duplicate name ilike query", async () => {
    type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
    const layer = (brandsRouter as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === "/admin/brands" && l.route.methods.post)!;
    let status = 200;
    let sent = false;
    const req = { method: "POST", params: {}, query: {}, body: { name: "A_B%C", logo_url: "https://cdn.example.com/a.svg" }, headers: {} } as unknown as Request;
    const res = { status(c: number) { status = c; return this; }, json() { sent = true; return this; } } as unknown as Response;
    for (const h of layer.route!.stack) {
      if (sent) break;
      let next = false;
      await h.handle(req, res, () => { next = true; });
      if (!next && !sent) break;
    }

    expect(status).toBe(201);
    expect(mocks.ilikeCalls).toContainEqual(["name", "A\\_B\\%C"]);
  });
});
