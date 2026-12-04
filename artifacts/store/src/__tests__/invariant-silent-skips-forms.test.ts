import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

let dir = "";
function runSql(relPath: string, sql: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-silent-forms-"));
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, sql);
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}

afterEach(() => {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("no-silent-skips-in-migrations forms and comments", () => {
  it.each([
    ["alter table drop if exists", "alter table public.t drop if exists c;\n"],
    ["exception duplicate_object on policy", "do $$ begin create policy p on public.t for select using (true); exception when duplicate_object then null; end $$;\n"],
    ["exception duplicate_object on type", "do $$ begin create type public.s as enum ('a'); exception when duplicate_object then null; end $$;\n"],
    ["exception duplicate_object after or", "do $$ begin create type public.s as enum ('a'); exception when unique_violation or duplicate_object then null; end $$;\n"],
    ["if select count(*) from pg_policies", "do $$ begin if (select count(*) from pg_policies where policyname = 'p') = 0 then create policy p on public.t for select using (true); end if; end $$;\n"],
    ["if to_regclass", "do $$ begin if to_regclass('public.t') is null then create table public.t (id int); end if; end $$;\n"],
    ["if to_regtype", "do $$ begin if to_regtype('public.s') is null then create type public.s as enum ('a'); end if; end $$;\n"],
    ["drop table with inline comment containing apostrophe", "drop table /* don't */ if exists public.t;\n"],
  ])("reports %s on line 1", (_, sql) => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:1");
  });

  it("reports a real skip after a multi-line block comment with its line number", () => {
    const sql = "/* line 1\n   line 2\n*/\nDROP TABLE IF EXISTS public.t;\n";
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+no-silent-skips-in-migrations\s+1 total/);
    expect(r.stdout).toContain("20261201000000_t.sql:4");
  });

  it.each([
    ["multi-line rollback block comment", "/*\n Rollback: DROP TABLE IF EXISTS public.t;\n*/\nCREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;\n"],
    ["single-line rollback block comment with semicolon", "/* rollback: drop table if exists public.t; */\nCREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;\n"],
    ["nested block comment", "/* outer /* inner */ drop table if exists public.t; */\nCREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;\n"],
    ["-- don't comment followed by plain SQL", "-- don't\nCREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;\n"],
    ["string containing /* before a later comment", "SELECT '/*'; /* drop table if exists public.t; */\nCREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;\n"],
    ["if (select count(*) from public.users) = 0", "DO $$ BEGIN IF (SELECT count(*) FROM public.users) = 0 THEN NULL; END IF; END $$;\n"],
  ])("does not report %s", (_, sql) => {
    const r = runSql("supabase/migrations/20261201000000_t.sql", sql);
    expect(r.stdout).toMatch(/ok\s+no-silent-skips-in-migrations\s+0 total/);
    expect(r.status).toBe(0);
  });

  it("reports one-line insert after string 'image/*' and before block comment via reservations-are-not-movements", () => {
    const sql = "select 'image/*'; insert into public.stock_movements (id) values (gen_random_uuid()); select 1 /* c */;\n";
    const r = runSql("supabase/tests/reservations.test.sql", sql);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL\s+reservations-are-not-movements\s+1 total/);
    expect(r.stdout).toContain("reservations.test.sql:1");
  });
});
