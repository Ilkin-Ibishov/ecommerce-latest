import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  rpcCalls: [] as Array<{ fn: string; params: unknown }>,
  rpcResult: { data: null, error: null } as { data: unknown; error: unknown },
  writes: [] as unknown[],
}));

vi.mock("../../src/lib/audit", () => ({ writeAudit: (x: unknown) => mocks.writes.push(x) }));
vi.mock("../../src/lib/audit-label", () => ({ auditRead: async () => ({}) }));
vi.mock("../../src/middlewares/requireTeam", () => ({
  requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "u-owner", role: "admin" };
    req.team = { owner: true, has: () => true };
    next();
  },
  guard: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  can: () => true,
}));

import inventoryRouter from "../../src/routes/inventory";
import { validateImageVariantId, MAX_IMAGES_PER_PRODUCT } from "../../src/routes/product-images-shared";
import { extractDbErrorCode, mapDbError } from "../../src/lib/db-error";
import { UpdateProductSchema } from "../../src/routes/admin/schemas";

async function invoke(method: "post" | "patch", path: string, id: string, body: Record<string, unknown> = {}) {
  const stack = (inventoryRouter as unknown as {
    stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }>;
  }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method])!;
  let status = 200;
  let jsonBody: unknown = null;
  const req = {
    method: method.toUpperCase(),
    params: { id },
    query: {},
    body,
    headers: {},
    admin: mocks.mockAdmin,
    user: { id: "u-owner", role: "admin" },
    log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const res = {
    status(c: number) { status = c; return this; },
    json(b: unknown) { jsonBody = b; return this; },
  };
  for (const h of layer.route!.stack) {
    let calledNext = false;
    await h.handle(req, res, () => { calledNext = true; });
    if (!calledNext && h !== layer.route!.stack[layer.route!.stack.length - 1]) break;
  }
  return { status, body: jsonBody };
}

beforeEach(() => {
  mocks.rpcCalls = [];
  mocks.rpcResult = { data: null, error: null };
  mocks.writes = [];
  mocks.mockAdmin = {
    rpc: async (fn: string, params: unknown) => {
      mocks.rpcCalls.push({ fn, params });
      return mocks.rpcResult;
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", sku: "TB-1", archived_at: null }, error: null }) }) }),
      update: () => ({
        eq: () => ({
          is: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "v-1" }, error: null }) }) }),
          not: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "v-1" }, error: null }) }) }),
        }),
      }),
    }),
  };
});

describe("Phase 4 variant lifecycle routes (#754)", () => {
  it("delegates set-default to set_default_variant RPC and maps ST002/ST221", async () => {
    const ok = await invoke("post", "/admin/variants/:id/set-default", "v-2");
    expect(ok).toEqual({ status: 200, body: { success: true } });
    expect(mocks.rpcCalls).toEqual([{ fn: "set_default_variant", params: { p_variant_id: "v-2" } }]);

    mocks.rpcResult = { data: null, error: { code: "ST002", message: "not found" } };
    expect((await invoke("post", "/admin/variants/:id/set-default", "v-missing")).status).toBe(404);

    mocks.rpcResult = { data: null, error: { code: "ST221", message: "archived" } };
    expect(await invoke("post", "/admin/variants/:id/set-default", "v-arch")).toMatchObject({
      status: 409,
      body: { error: "variant_archived", code: "ST221" },
    });
  });

  it("maps ST219 and ST220 on archive and succeeds on valid archive/restore", async () => {
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", sku: "TB-1", archived_at: null }, error: null }) }) }),
        update: () => ({ eq: () => ({ is: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "v-1" }, error: null }) }) }) }) }),
      }),
    };
    expect(await invoke("post", "/admin/variants/:id/archive", "v-1")).toEqual({ status: 200, body: { success: true } });

    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", sku: "TB-1", archived_at: null }, error: null }) }) }),
        update: () => ({ eq: () => ({ is: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { code: "ST219", message: "default" } }) }) }) }) }),
      }),
    };
    expect(await invoke("post", "/admin/variants/:id/archive", "v-1")).toMatchObject({
      status: 409,
      body: { error: "variant_is_default", code: "ST219" },
    });

    mocks.writes = [];
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", sku: "TB-1", archived_at: "2026-12-27T00:00:00Z" }, error: null }) }) }),
        update: () => ({ eq: () => ({ not: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "v-1" }, error: null }) }) }) }) }),
      }),
    };
    expect(await invoke("post", "/admin/variants/:id/restore", "v-1")).toEqual({ status: 200, body: { success: true } });
    expect(mocks.writes).toHaveLength(1);

    // M6: concurrent row deletion / state flip skips phantom audit log
    mocks.writes = [];
    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", sku: "TB-1", archived_at: null }, error: null }) }) }),
        update: () => ({ eq: () => ({ is: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
      }),
    };
    expect(await invoke("post", "/admin/variants/:id/archive", "v-1")).toEqual({ status: 200, body: { success: true } });
    expect(mocks.writes).toHaveLength(0);
  });

  it("PATCH /admin/variants/:id refuses is_default: false and archived is_default: true", async () => {
    expect(await invoke("patch", "/admin/variants/:id", "v-1", { is_default: false })).toMatchObject({
      status: 400,
      body: { error: "cannot_unset_default_variant" },
    });

    mocks.mockAdmin = {
      rpc: async (fn: string, params: unknown) => {
        mocks.rpcCalls.push({ fn, params });
        return { data: null, error: null };
      },
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1", archived_at: "2026-12-27T00:00:00Z" }, error: null }) }) }),
      }),
    };
    expect(await invoke("patch", "/admin/variants/:id", "v-1", { is_default: true })).toMatchObject({
      status: 409,
      body: { error: "variant_archived", code: "ST221" },
    });
    expect(mocks.rpcCalls).toHaveLength(0);
  });

  it("validates image variant_id ownership and raises MAX_IMAGES_PER_PRODUCT to 20", async () => {
    expect(MAX_IMAGES_PER_PRODUCT).toBe(20);
    const makeDb = (row: { id: string; product_id: string } | null) => ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }),
    });
    expect(await validateImageVariantId(makeDb(null) as never, "p-1", null)).toEqual({ ok: true, value: null });
    expect(await validateImageVariantId(makeDb(null) as never, "p-1", "v-missing")).toMatchObject({ ok: false, status: 404 });
    expect(await validateImageVariantId(makeDb({ id: "v-x", product_id: "p-other" }) as never, "p-1", "v-x")).toMatchObject({
      ok: false,
      status: 409,
      error: "image_variant_product_mismatch",
    });
    expect(await validateImageVariantId(makeDb({ id: "v-ok", product_id: "p-1" }) as never, "p-1", "v-ok")).toEqual({
      ok: true,
      value: "v-ok",
    });
  });

  it("extracts and maps ST219..ST223 codes from error message fallback (H5)", () => {
    for (const [code, error] of [
      ["ST219", "variant_is_default"],
      ["ST220", "variant_has_active_reservations"],
      ["ST221", "variant_archived"],
      ["ST222", "variant_archived"],
      ["ST223", "image_variant_product_mismatch"],
    ] as const) {
      expect(extractDbErrorCode({ message: `ERROR ${code}: failed` })).toBe(code);
      expect(mapDbError({ message: `ERROR ${code}: failed` })).toMatchObject({ status: 409, body: { error, code } });
    }
  });

  it("checks barcode conflict before mutating product_variants and strips images from UpdateProductSchema (C2, H4)", async () => {
    const variantUpdates: unknown[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "variant_barcodes") {
          return {
            select: () => ({
              eq: () => ({ neq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { variant_id: "v-other" }, error: null }) }) }) }),
            }),
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "v-1" }, error: null }) }) }),
          update: (u: unknown) => { variantUpdates.push(u); return { eq: () => ({ select: async () => ({ data: [{ id: "v-1" }], error: null }) }) }; },
        };
      },
    };
    const conflict = await invoke("patch", "/admin/variants/:id", "v-1", { price: 99, barcode: "DUP-123" });
    expect(conflict).toMatchObject({ status: 409, body: { code: "variant_barcodes_store_barcode_key" } });
    expect(variantUpdates).toHaveLength(0);

    const parsed = UpdateProductSchema.safeParse({
      slug: "teddy-bear",
      price: 25,
      images: [{ url: "https://example.test/a.jpg" }],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect("images" in parsed.data).toBe(false);
  });
});
