import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PERMISSIONS } from "@workspace/common";

/** #537 (rbac-v1.md §15.3 item 1): the TypeScript permission list equals the catalog seed, in the same order. */
const migrations = join(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations");
const seed = readFileSync(join(migrations, "20261221100000_rbac_catalog.sql"), "utf8")
  + readFileSync(join(migrations, "20270102120000_sales_attribute.sql"), "utf8");

describe("permission catalog", () => {
  it("lists the seeded keys in catalog order", () => {
    const keys = [...seed.matchAll(/^\s*\('([a-z_]+\.[a-z_]+)',/gm)].map((m) => m[1]);
    expect(keys).toHaveLength(25);
    expect([...PERMISSIONS]).toEqual(keys);
  });
});
