import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// S4 AC 25: the schema replay job runs verify_stock_integrity after the pgTAP tests and after the API tests, and
// fails on any row. #812: the PR test job runs it and the data invariants after the E2E tests too. The jobs
// themselves are proven only by a CI run; this keeps the wiring from being dropped.
const root = path.resolve(import.meta.dirname, "../../../../");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("verify_stock_integrity in CI (S4 AC 25)", () => {
  const rebuild = read("scripts/db/rebuild.mjs");
  const runner = read("scripts/db/data-invariants.mjs");
  const sql = read("scripts/db/verify-integrity.sql");
  const workflow = read(".github/workflows/schema-replay.yml");

  it("rebuild.mjs runs the check after the pgTAP tests and after the API tests", () => {
    const tests = rebuild.indexOf('runPgTap("supabase/tests")');
    const afterTests = rebuild.indexOf('verifyIntegrity("ecommerce-latest", "the pgTAP tests")');
    const api = rebuild.indexOf("await runApiTests(storeEnv)");
    const afterApi = rebuild.indexOf('verifyIntegrity("ecommerce-latest", "the API tests")');
    expect(tests).toBeGreaterThan(-1);
    expect(afterTests).toBeGreaterThan(tests);
    expect(api).toBeGreaterThan(-1);
    expect(afterApi).toBeGreaterThan(api);
    expect(rebuild.indexOf('runDataInvariants("the API tests")')).toBeGreaterThan(afterApi);
    expect(rebuild).toContain('import { verifyIntegrity, runPgTap, runDataInvariants } from "./data-invariants.mjs"');
    expect(runner).toContain('fs.readFileSync("scripts/db/verify-integrity.sql")');
    expect(runner).toMatch(/if \(r\.status !== 0\) throw new Error\(`verify_stock_integrity failed/);
  });

  it("#812: the data invariants fail on a failed rule, and the PR test job runs both checks after the E2E tests", () => {
    expect(runner).toContain("pnpm exec supabase test db --workdir . ${dir}");
    expect(runner).toContain('runPgTap("supabase/invariants")');
    expect(runner).toMatch(/if \(r\.status !== 0 \|\| !out\.includes\("Result: PASS"\)\) throw new Error/);
    expect(runner).toMatch(/if \(Number\(files\) !== count\) throw new Error/);
    const testYml = read(".github/workflows/test.yml");
    expect(testYml.indexOf("run: pnpm run db:invariants")).toBeGreaterThan(testYml.indexOf("run: pnpm --filter @workspace/store run test:e2e"));
    expect(read("package.json")).toContain('"db:invariants": "node scripts/db/data-invariants.mjs"');
  });

  it("the SQL checks every store under store_api claims and raises on a row", () => {
    expect(sql).toMatch(/FOR v_store IN SELECT s\.id FROM public\.stores s/);
    expect(sql).toMatch(/json_build_object\('role', 'store_api', 'store_id', v_store\.id\)/);
    expect(sql).toMatch(/FROM public\.verify_stock_integrity\(\)/);
    expect(sql).toMatch(/IF v_total > 0 THEN\s+RAISE EXCEPTION/);
  });

  it("the schema replay job runs the full rebuild, API tests included", () => {
    expect(workflow).toMatch(/run: pnpm db:rebuild --check\s*$/m);
    expect(workflow).not.toMatch(/db:rebuild[^\n]*--skip-api/);
  });
});
