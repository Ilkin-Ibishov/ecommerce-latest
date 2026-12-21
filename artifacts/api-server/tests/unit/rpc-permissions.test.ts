import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPermission } from "@workspace/common";
import { RPC_PERMISSIONS } from "../../src/lib/rpc-permissions";

/**
 * #539 F3 (rbac-v1.md §9.1, §15.1 T1): RPC_PERMISSIONS is the source of the 'perm:' comments on the database functions.
 * The pgTAP test rbac_rpc_comments.test.sql embeds a copy of the list (between its markers) and compares it with
 * pg_proc; this test keeps that copy equal to the TypeScript list. On a mismatch it prints the block to paste.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const pgtap = readFileSync(join(root, "supabase/tests/rbac_rpc_comments.test.sql"), "utf8");

function expectedBlock(): string {
  return Object.entries(RPC_PERMISSIONS)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([fn, expr]) => `  ('${fn}', '${expr}')`)
    .join(",\n");
}

describe("RPC_PERMISSIONS", () => {
  it("uses only catalog keys, OWNER, and one operator per expression", () => {
    for (const [fn, expr] of Object.entries(RPC_PERMISSIONS)) {
      expect(fn, fn).toMatch(/^[a-z_]+$/);
      if (expr === "OWNER") continue;
      expect(expr.includes("|") && expr.includes("+"), `${fn}: mixed operators`).toBe(false);
      for (const key of expr.split(/[|+]/)) expect(isPermission(key), `${fn}: ${key}`).toBe(true);
    }
  });

  it("equals the list embedded in rbac_rpc_comments.test.sql", () => {
    const start = pgtap.indexOf("-- BEGIN RPC_PERMISSIONS\n");
    const end = pgtap.indexOf("\n-- END RPC_PERMISSIONS");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const embedded = pgtap.slice(start + "-- BEGIN RPC_PERMISSIONS\n".length, end);
    expect(embedded, "paste this block between the markers of rbac_rpc_comments.test.sql").toBe(expectedBlock());
  });

  it("matches the last perm: comment the migrations give each function", () => {
    const dir = join(root, "supabase/migrations");
    const comments = new Map<string, string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(dir, file), "utf8");
      for (const m of sql.matchAll(/COMMENT ON FUNCTION public\.([a-z_]+)\([^)]*\) IS (?:'perm:([^']+)'|NULL)/g)) {
        if (m[2]) comments.set(m[1], m[2]);
        else comments.delete(m[1]);
      }
    }
    expect(Object.fromEntries([...comments].sort(([a], [b]) => (a < b ? -1 : 1)))).toEqual(
      Object.fromEntries(Object.entries(RPC_PERMISSIONS).sort(([a], [b]) => (a < b ? -1 : 1))),
    );
  });
});
