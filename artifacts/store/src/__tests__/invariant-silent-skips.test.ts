import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

let dir = "";
function runSql(relPath: string, sql: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-silent-"));
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, sql);
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}

afterEach(() => {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("no-silent-skips-in-migrations", () => {
  it("reports create table if not exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "CREATE TABLE IF NOT EXISTS foo (id int);\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
    expect(r.stdout).toContain("CREATE TABLE IF NOT EXISTS");
  });

  it("reports create unique index concurrently if not exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_foo ON foo (id);\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports drop policy if exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "DROP POLICY IF EXISTS p_foo ON foo;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports alter table if exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "ALTER TABLE IF EXISTS foo RENAME TO bar;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports add column if not exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "ALTER TABLE foo ADD COLUMN IF NOT EXISTS bar text;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports drop constraint if exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "ALTER TABLE foo DROP CONSTRAINT IF EXISTS fk_bar;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports a statement with a line break between if and not exists", () => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", "CREATE TABLE IF\nNOT EXISTS foo (id int);\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports a DO block with if not exists checking pg_policies", () => {
    const sql = "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'p') THEN CREATE POLICY p ON t FOR SELECT USING (true); END IF; END $$;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports a DO block checking information_schema.columns", () => {
    const sql = "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 't') THEN NULL; END IF; END $$;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports silent skips in control-plane migrations", () => {
    const r = runSql("supabase/control-plane/supabase/migrations/001_cp.sql", "CREATE TABLE IF NOT EXISTS tenants (id uuid);\nALTER TABLE tenants ENABLE ROW LEVEL SECURITY;\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("001_cp.sql:1");
  });

  it.each([
    ["alter type add value", "alter type public.s add value if not exists 'x';\n"],
    ["create materialized view", "create materialized view if not exists public.m as select 1 as a;\n"],
    ["create foreign table", "create foreign table if not exists public.f (a int) server s;\n"],
    ["create server", "create server if not exists s foreign data wrapper w;\n"],
    ["create statistics", "create statistics if not exists st on a, b from public.t;\n"],
    ["create local temporary table", "create local temporary table if not exists t2 (a int);\n"],
    ["drop table after dash string", "select '--'; drop table if exists public.t;\n"],
    ["DO block with count(*) from pg_policies", "do $$ begin if not exists (select count(*) from pg_policies) then null; end if; end $$;\n"],
  ])("reports missed form: %s", (_, sql) => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports a statement on line 3 with line 3", () => {
    const sql = "-- line 1\n-- line 2\nDROP POLICY IF EXISTS p ON t;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:3");
  });

  it("does not report text in a -- comment", () => {
    const sql = "-- CREATE TABLE IF NOT EXISTS foo (id int);\n-- DROP POLICY IF EXISTS p ON t;\n-- IF NOT EXISTS (SELECT 1 FROM pg_policies)\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report drop table if exists in comment after string with quote", () => {
    const sql = "select 'it''s'; -- drop table if exists t;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report plain create and drop statements", () => {
    const sql = "CREATE TABLE foo (id int);\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\nDROP TABLE foo;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report if exists on public table directly after begin", () => {
    const sql = "DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.users WHERE role = 'admin') THEN NULL; END IF; END $$;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report in a migration before the baseline", () => {
    const r = runSql("supabase/migrations/20261129000000_old.sql", "CREATE TABLE IF NOT EXISTS foo (id int);\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\n");
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report in archive/pre-baseline migration", () => {
    const r = runSql("supabase/archive/pre-baseline/migrations/20261001000000_old.sql", "CREATE TABLE IF NOT EXISTS foo (id int);\nALTER TABLE foo ENABLE ROW LEVEL SECURITY;\n");
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("does not report plpgsql checking public.users in a function", () => {
    const sql = "CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF EXISTS (SELECT 1 FROM public.users WHERE role = 'admin') THEN NULL; END IF; END; $$;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("gives 0 hits on the real baseline migration", () => {
    const baselinePath = path.resolve(import.meta.dirname, "../../../../supabase/migrations/20261130061537_remote_schema.sql");
    const baselineSql = fs.readFileSync(baselinePath, "utf8");
    const r = runSql("supabase/migrations/20261130061537_remote_schema.sql", baselineSql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("reports insert/*x*/into stock_movements in reservations.test.sql via reservations-are-not-movements", () => {
    const sql = "insert/*x*/into public.stock_movements (id) values ('00000000-0000-0000-0000-000000000000');\n";
    const r = runSql("supabase/tests/reservations.test.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+reservations-are-not-movements\s+1 total/);
    expect(r.stdout).toContain("reservations.test.sql:1");
    expect(r.stdout).toContain("reservations-are-not-movements");
  });

  it("reports plain insert after string 'image/*' via reservations-are-not-movements", () => {
    const sql = "SELECT 'image/*';\ninsert into public.stock_movements (id) values ('00000000-0000-0000-0000-000000000000');\nselect 1 /* c */;\n";
    const r = runSql("supabase/tests/reservations.test.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+reservations-are-not-movements\s+1 total/);
    expect(r.stdout).toContain("reservations.test.sql:2");
    expect(r.stdout).toContain("reservations-are-not-movements");
  });
});
