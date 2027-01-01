import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * scripts/agent/check-pr-tier.mjs is the CI half of skill dev-cycle: it fails a PR whose description has no tier,
 * a tier below what the changed paths call for, or an unticked gate. Run as CI runs it, through the CLI.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SCRIPT = path.join(ROOT, "scripts/agent/check-pr-tier.mjs");
const TEMPLATE = readFileSync(path.join(ROOT, ".github/pull_request_template.md"), "utf8");

type File = [path: string, added?: number, deleted?: number];

function check(body: string, files: File[], extra: string[] = []): { ok: boolean; out: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "pr-tier-"));
  writeFileSync(path.join(dir, "body.md"), body);
  writeFileSync(path.join(dir, "files.txt"), files.map(([p, a = 1, d = 0]) => `${a}\t${d}\t${p}`).join("\n"));
  const args = [SCRIPT, "--body-file", path.join(dir, "body.md"), "--files-file", path.join(dir, "files.txt"), ...extra];
  try {
    const out = execFileSync(process.execPath, args, { encoding: "utf8", stdio: "pipe", env: { PATH: process.env.PATH } });
    return { ok: true, out };
  } catch (e) {
    const err = e as { stderr: string };
    return { ok: false, out: err.stderr };
  }
}

/** The template with the given tier and every gate up to it ticked. */
function filled(tier: "S" | "M" | "L", more = ""): string {
  const ticked = TEMPLATE.replace("Tier: S", `Tier: ${tier}`).replace(/- \[ \]/g, "- [x]");
  return ticked + more;
}

describe("check-pr-tier", () => {
  it("passes a ticked S PR on a one-file UI fix", () => {
    expect(check(filled("S"), [["artifacts/store/src/pages/ProductPage.tsx", 4, 2]]).ok).toBe(true);
  });

  it("fails a PR with no tier line", () => {
    const r = check("## What changed\nfix", [["docs/x.md"]]);
    expect(r.ok).toBe(false);
    expect(r.out).toMatch(/No "Tier: S"/);
  });

  it("ignores a tier written only inside an HTML comment", () => {
    expect(check("<!-- Tier: S -->", [["docs/x.md"]]).ok).toBe(false);
  });

  it.each<[string, File[], string]>([
    ["a migration", [["supabase/migrations/20261228000000_x.sql"]], "M"],
    ["stock code", [["artifacts/api-server/src/routes/inventory-stock-adjust.ts"]], "M"],
    ["two layers", [["artifacts/store/src/a.tsx"], ["artifacts/api-server/src/b.ts"]], "M"],
    ["a large diff", [["artifacts/store/src/a.tsx", 250, 100]], "M"],
    ["store, API and database", [["artifacts/store/src/a.tsx"], ["artifacts/api-server/src/b.ts"], ["supabase/migrations/1_x.sql"]], "L"],
  ])("fails an S PR that changes %s (minimum %s)", (_name, files, min) => {
    const r = check(filled("S"), files);
    expect(r.ok).toBe(false);
    expect(r.out).toContain(`below the minimum ${min}`);
  });

  it("does not count tests or generated files toward the minimum", () => {
    const files: File[] = [
      ["artifacts/api-server/tests/unit/stock.test.ts", 400, 0],
      ["lib/api-zod/src/generated/api.ts", 900, 0],
    ];
    expect(check(filled("S"), files).ok).toBe(true);
  });

  it("accepts a lower tier with a written override", () => {
    const body = filled("S", "\nTier override: renames a price label only");
    expect(check(body, [["artifacts/store/src/price-label.tsx"]]).ok).toBe(true);
  });

  it("fails an unticked gate of the declared tier, but not of a higher one", () => {
    const body = TEMPLATE.replace("Tier: S", "Tier: M").replace(/### S[\s\S]*?### L/, (s) => s.replace(/- \[ \]/g, "- [x]"));
    expect(check(body, [["supabase/migrations/1_x.sql"]]).ok).toBe(true);
    const unticked = body.replace("- [x] Deploy note", "- [ ] Deploy note");
    const r = check(unticked, [["supabase/migrations/1_x.sql"]]);
    expect(r.ok).toBe(false);
    expect(r.out).toMatch(/Unticked M gate: .*Deploy note/);
  });

  it("lets a gate marked N/A stay unticked", () => {
    const body = filled("S").replace("- [x] UI:", "- [ ] N/A: no screen changes. UI:");
    expect(check(body, [["docs/x.md"]]).ok).toBe(true);
  });

  it("fails when the declared tier's gate list was deleted", () => {
    const body = filled("M").replace(/### M[\s\S]*?### L/, "### L");
    const r = check(body, [["supabase/migrations/1_x.sql"]]);
    expect(r.ok).toBe(false);
    expect(r.out).toMatch(/Gates for M are missing/);
  });

  it("checks only the tier line on a draft", () => {
    expect(check(TEMPLATE, [["docs/x.md"]], ["--draft"]).ok).toBe(true);
    expect(check(TEMPLATE, [["supabase/migrations/1_x.sql"]], ["--draft"]).ok).toBe(false);
  });

  it("starts with the template's own tier line, so a new PR is S until the author sizes it", () => {
    expect(TEMPLATE).toMatch(/^Tier: S$/m);
  });
});
