import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPORT_EXCLUDED, EXPORT_TABLES } from "../../src/lib/platform/store-export-tables";

// Rebuilds the table list from the schema snapshot, so a new tenant table cannot be left out of an export.
function fromSnapshot() {
  const lines = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/schema.snapshot.txt"), "utf8").split("\n");
  const tables = new Set(lines.filter((l) => l.startsWith("table | ")).map((l) => l.split(" | ")[1]));
  const cols = new Map<string, Set<string>>();
  const pks = new Map<string, string[]>();
  for (const l of lines) {
    const c = l.match(/^column \| (\w+)\.(\w+) \|/);
    if (c) cols.set(c[1], (cols.get(c[1]) ?? new Set()).add(c[2]));
    const p = l.match(/^constraint \| (\w+)\.\w+ \| PRIMARY KEY \(([^)]*)\)/);
    if (p) pks.set(p[1], p[2].split(",").map((s) => s.trim()));
  }
  return [...tables]
    .filter((t) => cols.get(t)?.has("store_id") && !(EXPORT_EXCLUDED as readonly string[]).includes(t))
    .sort()
    .map((t) => [t, pks.get(t)] as const);
}

describe("per-store export table list", () => {
  it("matches every tenant table and primary key in the schema snapshot", () => {
    expect(EXPORT_TABLES.map(([t, pk]) => [t, [...pk]])).toEqual(fromSnapshot().map(([t, pk]) => [t, pk]));
  });
});
