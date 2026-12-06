// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  navigateSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../../api-server/src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));
vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
  useLocation: () => ["/admin/products/new", mocks.navigateSpy],
}));
vi.mock("@/lib/admin-fetch", () => ({
  AdminApiError: class AdminApiError extends Error {
    code?: string;
    constructor(msg: string, _status?: number, data?: { code?: string }) {
      super(msg);
      this.code = data?.code;
    }
  },
  adminFetch: vi.fn(),
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));
vi.mock("@/components/admin/ProductImagePanel", () => ({ ProductImagePanel: () => null }));
vi.mock("@/components/admin/ProductVariantManager", () => ({ ProductVariantManager: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }),
  }),
}));

import productsRouter from "../../../api-server/src/routes/admin/products";
import { CreateProductSchema, UpdateProductSchema } from "../../../api-server/src/routes/admin/schemas";
import ProductFormPage from "@/pages/admin/ProductFormPage";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invokeRoute(method: "post" | "patch", path: string, body: unknown, params: Record<string, string> = {}) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} not found`);
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { respBody = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody as { error?: string } | undefined };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mockAdmin = { from: () => { throw new Error("DB must not be called on invalid input"); } };
});

afterEach(() => cleanup());

describe("SF-02/AD-01: Admin product price and original_price validation", () => {
  it.each([0, -1, -0.01, NaN, Infinity, -Infinity, "10", null, undefined])(
    "CreateProductSchema & POST /admin/products reject invalid price %p with 400 { error }",
    async (badPrice) => {
      expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: badPrice }).success).toBe(false);
      const res = await invokeRoute("post", "/admin/products", { slug: "valid-slug", price: badPrice });
      expect(res.status).toBe(400);
      expect(typeof res.body?.error).toBe("string");
      expect(res.body!.error!.length).toBeGreaterThan(0);
    },
  );

  it.each([0, -5, NaN, Infinity, "20"])(
    "UpdateProductSchema & PATCH /admin/products/:id reject invalid original_price %p with 400 { error }",
    async (badOrig) => {
      expect(UpdateProductSchema.safeParse({ slug: "valid-slug", price: 10, original_price: badOrig }).success).toBe(false);
      const res = await invokeRoute("patch", "/admin/products/:id", { slug: "valid-slug", price: 10, original_price: badOrig }, { id: "prod-1" });
      expect(res.status).toBe(400);
      expect(typeof res.body?.error).toBe("string");
    },
  );

  it("allows null or omitted original_price when price > 0", () => {
    expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: 0.01, original_price: null }).success).toBe(true);
    expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: 12.5 }).success).toBe(true);
  });

  it("ProductFormPage sets min=0.01, step=0.01, required ONLY on price input and shows localized error", async () => {
    render(React.createElement(ProductFormPage));

    const priceInput = screen.getByLabelText("Admin.ProductForm.labelPrice") as HTMLInputElement;
    const origInput = screen.getByLabelText("Admin.ProductForm.labelOriginalPrice") as HTMLInputElement;

    expect(priceInput.min).toBe("0.01");
    expect(priceInput.step).toBe("0.01");
    expect(priceInput.required).toBe(true);

    expect(origInput.min).toBe("0");
    expect(origInput.step).toBe("0.01");
    expect(origInput.required).toBe(false);

    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelSlug"), { target: { value: "valid-slug" } });
    fireEvent.change(screen.getByLabelText("Admin.ProductForm.labelTitle"), { target: { value: "Sample" } });
    fireEvent.change(priceInput, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.ProductForm.saveProduct" }));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((el) => (el.textContent ?? "").includes("Admin.ProductForm.invalidPrice"))).toBe(true);
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();
  });
});
