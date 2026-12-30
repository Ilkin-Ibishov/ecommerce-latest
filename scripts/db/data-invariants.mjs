// Data invariants on the local stack (#812): verify_stock_integrity per store, then the pgTAP rules in
// supabase/invariants. CI runs it after the integration and E2E suites, so the rules see every row the tests made;
// `pnpm db:rebuild` runs the same checks after its API tests. Read-only. Usage: node scripts/db/data-invariants.mjs
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { redactText } from "./redact.mjs";

const PROJECT_ID = "ecommerce-latest";

// S4 AC 25: verify_stock_integrity under each store's claims; psql exits non-zero when any store reports a row.
export function verifyIntegrity(projectId, when) {
  console.log(`Store: verify_stock_integrity after ${when}...`);
  const sql = fs.readFileSync("scripts/db/verify-integrity.sql");
  const r = spawnSync("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], { input: sql, shell: false, maxBuffer: 20 * 1024 * 1024 });
  const out = redactText(((r.stdout || "").toString() + (r.stderr || "").toString()).trim());
  if (r.status !== 0) throw new Error(`verify_stock_integrity failed after ${when} (${r.status}):\n${out}`);
  if (out) console.log(out);
}

// Runs every *.test.sql in `dir` with pgTAP and proves each one ran (Files=), so a path the CLI ignored cannot pass.
export function runPgTap(dir) {
  const r = spawnSync(`pnpm exec supabase test db --workdir . ${dir}`, { shell: true, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  const out = redactText((r.stdout || "") + (r.stderr || ""));
  if (r.status !== 0 || !out.includes("Result: PASS")) throw new Error(`pgTAP failed in ${dir} (${r.status}):\n${out}`);
  const count = fs.readdirSync(dir).filter((f) => f.endsWith(".test.sql")).length;
  const files = out.match(/Files=(\d+)/)?.[1];
  if (Number(files) !== count) throw new Error(`pgTAP in ${dir}: expected Files=${count}, got ${files ?? "none"}`);
  return out.split("\n").find((l) => l.includes("Files=") && l.includes("Tests="))?.trim() ?? "";
}

// The money, stock and access rules that span rows (supabase/invariants/*.test.sql).
export function runDataInvariants(when) {
  console.log(`Store: data invariants after ${when}...`);
  console.log(runPgTap("supabase/invariants"));
}

// Runs every check even if an earlier one throws, so one failure shows all reports.
export function runAllChecks(checks) {
  const failures = [];
  for (const check of checks) {
    try { check(); } catch (err) { failures.push(err.message || String(err)); }
  }
  if (failures.length) throw new Error(failures.join("\n\n"));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runAllChecks([
      () => verifyIntegrity(PROJECT_ID, "the test suites"),
      () => runDataInvariants("the test suites"),
    ]);
  } catch (err) {
    console.error(err.message || String(err));
    process.exitCode = 1;
  }
}
