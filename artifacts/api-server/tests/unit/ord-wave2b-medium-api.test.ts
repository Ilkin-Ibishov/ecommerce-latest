import { describe, it, expect, vi, beforeEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";
import couponsRouter from "../../src/routes/admin/coupons";
import reservationsRouter from "../../src/routes/admin/reservations";
import { csvCell, buildOrdersCsv } from "../../src/routes/admin/orders";

const mocks = vi.hoisted(() => ({
  couponDeleteResult: { data: null as Record<string, unknown> | null, error: null as { code?: string; message: string } | null },
  agedRows: [] as Array<Record<string, unknown>>,
}));

vi.mock("../../src/lib/supabase", async () => {
  // #538: requireTeam reads the role and keys with one get_team_access call (helpers/team-mock).
  const { teamAccess } = await import("./helpers/team-mock");
  return {
  getSupabase: () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "actor-1" } }, error: null }) } }),
  getAdminSupabase: () => ({
    rpc: (fn: string) => (fn === "get_team_access" ? { maybeSingle: async () => teamAccess("admin") } : undefined),
    from: (table: string) => {
      if (table === "users") {
        const q: Record<string, unknown> = { single: async () => ({ data: { role: "admin" }, error: null }), maybeSingle: async () => ({ data: { role: "admin" }, error: null }) };
        q.eq = () => q;
        return { select: () => ({ eq: () => q }) };
      }
      if (table === "coupons") {
        return { delete: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => mocks.couponDeleteResult }) }) }) }) };
      }
      if (table === "reservations_view") {
        let rows = mocks.agedRows;
        const chain = {
          or: (filter: string) => {
            const lte = /created_at\.lte\.\"?([^\",)]+)/.exec(filter)?.[1];
            rows = mocks.agedRows.filter((r) => r.effective_status === "expired" || (lte !== undefined && String(r.created_at) <= lte));
            return chain;
          },
          eq: () => chain,
          neq: () => chain,
          order: () => chain,
          range: async () => ({ data: rows, count: rows.length, error: null }),
        };
        return { select: () => chain };
      }
      return { select: () => withStoreEq({ eq: () => ({}) }) };
    },
  }),
};
});
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));

async function invokeRouter(routerObj: unknown, method: string, path: string, query: Record<string, string> = {}, params: Record<string, string> = {}) {
  const stack = (routerObj as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Missing route ${method} ${path}`);
  let status = 200;
  let body: unknown;
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { body = b; return this; } };
  const req = { headers: { authorization: "Bearer tok" }, store: { id: "s1", slug: "s", status: "active" }, query, params, body: {} };
  for (const h of layer.route.stack) {
    let nextCalled = false;
    await h.handle(req, res, (e?: unknown) => { if (e) throw e; nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, body };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.couponDeleteResult = { data: null, error: null };
  mocks.agedRows = [];
});

describe("Wave 2B Medium ORD API fixes", () => {
  it("ORD-006: DELETE /admin/coupons/:id surfaces 409 FK error", async () => {
    mocks.couponDeleteResult = { data: null, error: { code: "23503", message: "fk" } };
    const apiRes = await invokeRouter(couponsRouter, "DELETE", "/admin/coupons/:id", {}, { id: "c1" });
    expect(apiRes.status).toBe(409);
    expect((apiRes.body as { error: string }).error).toContain("Deactivate it instead");
  });

  it("ORD-007: GET /admin/reservations/aged rejects invalid days with 400 and filters aged rows", async () => {
    const bad = await invokeRouter(reservationsRouter, "GET", "/admin/reservations/aged", { days: "abc" });
    expect(bad.status).toBe(400);

    const now = Date.now();
    mocks.agedRows = [
      { id: "old", status: "active", effective_status: "active", created_at: new Date(now - 65 * 86400e3).toISOString(), expires_at: null },
      { id: "new", status: "active", effective_status: "active", created_at: new Date(now - 10 * 86400e3).toISOString(), expires_at: null },
    ];
    const ok = await invokeRouter(reservationsRouter, "GET", "/admin/reservations/aged", { days: "60" });
    expect(ok.status).toBe(200);
    expect((ok.body as { items: Array<{ id: string }> }).items.map((r) => r.id)).toEqual(["old"]);
  });

  it("ORD-011 & API-008: csvCell neutralizes formula prefixes and quotes every cell", () => {
    expect(csvCell("=1+1")).toBe('"\'=1+1"');
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+994501112233")).toBe('"\'+994501112233"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
    expect(csvCell("\tcmd")).toBe('"\'\tcmd"');
    expect(csvCell("\rcmd")).toBe('"\'\rcmd"');
    expect(csvCell("a,b")).toBe('"a,b"');

    const csv = buildOrdersCsv([{
      id: "abcdef12-0000-0000-0000-000000000000", status: "pending",
      customer_name: '=HYPERLINK("http://x")', customer_phone: "+99450,1234567",
      delivery_address: "Baku, Street 1", notes: "@note",
      total_azn: 25, discount_azn: 0, delivery_fee_azn: null, created_at: "2026-12-06T10:00:00Z",
    }]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(lines[1]).toContain('"\'+99450,1234567"');
    expect(lines[1].split('","')).toHaveLength(12);
  });
});

describe("#715: the orders export names each order by its number", () => {
  it("puts the store's running number first, and the id's first characters for a row without one", () => {
    const row = { status: "pending", customer_name: "A", customer_phone: "1", delivery_address: "B", notes: null,
      total_azn: 5, discount_azn: 0, delivery_fee_azn: null, created_at: "2026-12-25T10:00:00Z" };
    const [head, numbered, old] = buildOrdersCsv([
      { ...row, id: "abcdef12-0000-0000-0000-000000000000", order_number: 1001 },
      { ...row, id: "abcdef12-0000-0000-0000-000000000000" },
    ]).split("\n");
    expect(head.startsWith('"Order No",')).toBe(true);
    expect(numbered.startsWith('"1001",')).toBe(true);
    expect(old.startsWith('"ABCDEF12",')).toBe(true);
  });
});

describe("#497: cancel reason in the orders export", () => {
  it("adds why and who for a cancelled order", () => {
    const csv = buildOrdersCsv([{
      id: "abcdef12-0000-0000-0000-000000000000", status: "cancelled", customer_name: "A", customer_phone: "1",
      delivery_address: "B", notes: null, total_azn: 15, discount_azn: 0, delivery_fee_azn: 5, created_at: "2026-12-20T10:00:00Z",
      cancel_reason: "Customer refused on the phone", cancelled_by_role: "owner",
    }]);
    const [head, row] = csv.split("\n");
    expect(head).toContain('"Cancel reason","Cancelled by"');
    expect(row.endsWith('"Customer refused on the phone","owner"')).toBe(true);
  });
});
