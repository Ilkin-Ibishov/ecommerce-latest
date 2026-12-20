import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// TR-2 FR-2.3: the store never writes a table through Supabase; the rule reports any from(...) chain that does.
const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

let dir = "";
function run(relPath: string, code: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-client-writes-"));
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, code);
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}

afterEach(() => {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("no-client-table-writes", () => {
  it.each(["insert({ a: 1 })", "update({ total_azn: 1 })", "upsert({ slug: 'a' })", "delete()"])(
    "reports supabase.from(...).%s in store code",
    (call) => {
      const r = run("artifacts/store/src/lib/queries/x.ts", `export const f = (s: any) =>\n  s\n    .from("orders")\n    .${call}\n    .eq("id", "1");\n`);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/FAIL\s+no-client-table-writes\s+1 total/);
      expect(r.stdout).toContain("x.ts:3");
    },
  );

  it("reports a write on a variable that holds a from(...) query", () => {
    const r = run("artifacts/store/src/lib/queries/x.ts", `let q = supabase.from("coupons");\nq = q.update({ usage_limit: 9 }).eq("code", "X");\n`);
    expect(r.stdout).toMatch(/FAIL\s+no-client-table-writes\s+1 total/);
    expect(r.stdout).toContain("x.ts:2");
  });

  it("reports a write on a variable whose from(...) is on the next line", () => {
    const r = run("artifacts/store/src/lib/queries/x.ts", `const coupons = (supabase as any)\n  .from("coupons");\nawait coupons.update({ usage_limit: 9 });\n`);
    expect(r.stdout).toMatch(/FAIL\s+no-client-table-writes\s+1 total/);
    expect(r.stdout).toContain("x.ts:3");
  });

  it("reports a write when the table name is a variable", () => {
    const r = run("artifacts/store/src/lib/queries/x.ts", `const T = "orders";\nsupabase.from(T).update({ total_azn: 1 }).eq("id", "1");\n`);
    expect(r.stdout).toMatch(/FAIL\s+no-client-table-writes\s+1 total/);
    expect(r.stdout).toContain("x.ts:2");
  });

  it("passes reads, and delete on a Set or URLSearchParams", () => {
    const r = run(
      "artifacts/store/src/lib/queries/x.ts",
      `export const f = (s: any) => s.from("banners").select("*").order("sort_order");\n` +
        `const ids = new Set<string>(); ids.delete("a");\nconst p = new URLSearchParams(); p.delete("q");\n` +
        `const a = Array.from(ids); const b = Uint8Array.from([1]);\n`,
    );
    expect(r.stdout).toMatch(/ok\s+no-client-table-writes\s+0 total/);
  });

  it("ignores test files and code outside the store", () => {
    const a = run("artifacts/store/src/__tests__/x.test.ts", `await s.from("orders").delete();\n`);
    expect(a.stdout).toMatch(/ok\s+no-client-table-writes\s+0 total/);
    const b = run("artifacts/api-server/src/routes/x.ts", `await db.from("orders").update({ status: "x" });\n`);
    expect(b.stdout).toMatch(/ok\s+no-client-table-writes\s+0 total/);
  });
});
