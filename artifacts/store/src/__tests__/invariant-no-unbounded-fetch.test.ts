import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");
const REL = "artifacts/api-server/src/lib/fixture.ts";

let tmpDir = "";
function runFixture(code: string, rel = REL) {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-fetch-"));
  const file = path.join(tmpDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  return spawnSync(process.execPath, [checker, "--root", tmpDir], { encoding: "utf8" });
}
afterEach(() => {
  if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("no-unbounded-fetch invariant", () => {
  it("fails on a literal fetch() without signal", () => {
    const r = runFixture("export async function h(u: string) { return fetch(u); }");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("no-unbounded-fetch");
  });

  it("fails on an injected Fetch-typed parameter called without signal", () => {
    const r = runFixture(
      "export async function call(u: string, f: Fetch) { return f(u); }",
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("no-unbounded-fetch");
  });

  it("passes an injected fetch called with signal", () => {
    const r = runFixture(
      "export async function call(u: string, f: Fetch) { return f(u, { signal: AbortSignal.timeout(1) }); }",
    );
    expect(r.stdout).toMatch(/ok\s+no-unbounded-fetch\s+0 total/);
  });

  it("fails on a fetchFn defaulted to fetch and called without signal", () => {
    const r = runFixture(
      "export async function expand(u: string, fetchFn: FetchLike = fetch) { return fetchFn(u); }",
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("no-unbounded-fetch");
  });

  it("does not flag an unrelated function named f that is not typed as fetch", () => {
    const r = runFixture("export function run(f: (x: string) => string) { return f('a'); }");
    expect(r.stdout).toMatch(/ok\s+no-unbounded-fetch\s+0 total/);
  });
});
