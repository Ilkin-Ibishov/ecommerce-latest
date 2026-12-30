import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

let dir = "";
function run(name: string, code: string) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-"));
  const lib = path.join(dir, "artifacts", "store", "src", "lib");
  fs.mkdirSync(lib, { recursive: true });
  fs.writeFileSync(path.join(lib, name), code);
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const parse = 'const raw = localStorage.getItem("k");\nexport const v = JSON.parse(raw ?? "null");\n';

describe("stored-json-goes-through-safe-storage", () => {
  it("fails on a direct parse of a stored value", () => {
    const r = run("thing.ts", parse);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("[stored-json-goes-through-safe-storage]");
  });

  it("passes in the helper itself", () => {
    expect(run("safe-storage.ts", parse).status).toBe(0);
  });
});
