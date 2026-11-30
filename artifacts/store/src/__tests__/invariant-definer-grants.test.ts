import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// The definer-grants invariant once matched no function at all (single-line regex vs
// multi-line bodies) and looked identical to a pass. Feed it known fixtures.
const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

const fn = `CREATE OR REPLACE FUNCTION public.drain_stock(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE product_variants SET on_hand = 0 WHERE id = p_id;
END;
$$;
`;

let dir = "";
function run(sql: string, later?: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-"));
  const migs = path.join(dir, "supabase", "migrations");
  fs.mkdirSync(migs, { recursive: true });
  fs.writeFileSync(path.join(migs, "20261201000000_fixture.sql"), sql);
  if (later) fs.writeFileSync(path.join(migs, "20261202000000_fixture_fix.sql"), later);
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("security-definer-service-role-privileges", () => {
  it("fails when only public is revoked (anon/authenticated keep Supabase's default grant)", () => {
    const r = run(fn + "REVOKE EXECUTE ON FUNCTION public.drain_stock(uuid) FROM public;\nGRANT EXECUTE ON FUNCTION public.drain_stock(uuid) TO service_role;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('"drain_stock" ends with EXECUTE for anon, authenticated');
  });

  it("fails when a client role is granted explicitly", () => {
    const r = run(fn + "REVOKE EXECUTE ON FUNCTION public.drain_stock(uuid) FROM public, anon, authenticated;\nGRANT EXECUTE ON FUNCTION public.drain_stock(uuid) TO authenticated, service_role;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('"drain_stock" ends with EXECUTE for authenticated');
  });

  it("passes when a later migration closes the grant", () => {
    const r = run(
      fn + "REVOKE EXECUTE ON FUNCTION public.drain_stock(uuid) FROM public;\n",
      "REVOKE EXECUTE ON FUNCTION public.drain_stock(uuid) FROM public, anon, authenticated;\nGRANT EXECUTE ON FUNCTION public.drain_stock(uuid) TO service_role;\n",
    );
    expect(r.stdout).toMatch(/ok\s+security-definer-service-role-privileges\s+0 total/);
  });

  it("reports public.is_admin() with the body SELECT true", () => {
    const fakeAdmin = `CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
SELECT true
$$;
`;
    const r = run(fakeAdmin);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('"is_admin" ends with EXECUTE for public, anon, authenticated');
  });

  it("reports public.is_admin(p uuid) RETURNS void, SECURITY DEFINER, granted to anon", () => {
    const fakeOverload = `CREATE OR REPLACE FUNCTION public.is_admin(p uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
END;
$$;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO anon, service_role;
`;
    const r = run(fakeOverload);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('"is_admin" ends with EXECUTE for anon');
  });

  it("gives 0 hits for the baseline's real is_admin() read from its migration file", () => {
    const baselinePath = path.resolve(
      import.meta.dirname,
      "../../../../supabase/migrations/20261130061537_remote_schema.sql",
    );
    const baselineSql = fs.readFileSync(baselinePath, "utf8");
    const match = baselineSql.match(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_admin\s*\(\s*\)[\s\S]*?\$\w*\$;/i,
    );
    expect(match).not.toBeNull();
    const r = run(match![0]);
    expect(r.stdout).toMatch(/ok\s+security-definer-service-role-privileges\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("clears definers and roles when reaching the baseline migration", () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-"));
    const archiveDir = path.join(dir, "supabase", "archive", "pre-baseline", "migrations");
    const migsDir = path.join(dir, "supabase", "migrations");
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.mkdirSync(migsDir, { recursive: true });

    // Archived migration creates and closes drain_stock
    fs.writeFileSync(
      path.join(archiveDir, "20261110000000_old.sql"),
      fn +
        "REVOKE EXECUTE ON FUNCTION public.drain_stock(uuid) FROM public, anon, authenticated;\n" +
        "GRANT EXECUTE ON FUNCTION public.drain_stock(uuid) TO service_role;\n",
    );

    // Baseline creates it again without a REVOKE
    fs.writeFileSync(
      path.join(migsDir, "20261130061537_remote_schema.sql"),
      fn,
    );

    const r = spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('"drain_stock" ends with EXECUTE for public, anon, authenticated');
  });
});

describe("no-client-insert-policy-on-stock-movements", () => {
  const policy = `CREATE POLICY "Movements: staff insert" ON public.stock_movements FOR INSERT WITH CHECK (true);\n`;

  it("fails while a client INSERT policy is live", () => {
    const r = run(policy);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('Policy "Movements: staff insert" allows client INSERT on stock_movements');
  });

  it("passes once a later migration drops it", () => {
    const r = run(policy, `DROP POLICY IF EXISTS "Movements: staff insert" ON public.stock_movements;\n`);
    expect(r.stdout).toMatch(/ok\s+no-client-insert-policy-on-stock-movements\s+0 total/);
  });
});
