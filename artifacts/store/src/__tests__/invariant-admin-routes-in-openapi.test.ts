import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");

let tmpDir = "";
function runFixture(route: string, spec: string | null, rel = "artifacts/api-server/src/routes/admin/fixture.ts") {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-openapi-"));
  const file = path.join(tmpDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, route);
  if (spec !== null) {
    const specFile = path.join(tmpDir, "lib/api-spec/openapi.yaml");
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.writeFileSync(specFile, spec);
  }
  return spawnSync(process.execPath, [checker, "--root", tmpDir], { encoding: "utf8" });
}
afterEach(() => {
  if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
});

const spec = `paths:
  /admin/things/{thingId}:
    patch:
      operationId: updateThing
  /admin/things:
    get:
      operationId: listThings
`;

describe("admin-routes-in-openapi invariant", () => {
  it("fails on an /admin route with no operation in the spec", () => {
    const r = runFixture('router.delete("/admin/things/:id", requireAdmin, h);', spec);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("admin-routes-in-openapi");
    expect(r.stdout).toContain("DELETE /admin/things/:id");
  });

  it("fails on an undocumented alias in a path array", () => {
    const r = runFixture('router.get(["/admin/things", "/admin/stuff"], requireAdmin, h);', spec);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("GET /admin/stuff");
  });

  it("fails on a route registered across lines", () => {
    const r = runFixture('router.post(\n  "/admin/things",\n  requireAdmin,\n  h,\n);', spec);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("POST /admin/things");
  });

  it("fails when the spec file is missing", () => {
    const r = runFixture('router.get("/admin/things", h);', null);
    expect(r.status).toBe(1);
  });

  it("passes when every admin route is documented, whatever the parameter is called", () => {
    const r = runFixture('router.patch("/admin/things/:id", h);\nrouter.get("/admin/things", h);', spec);
    expect(r.stdout).toMatch(/ok\s+admin-routes-in-openapi\s+0 total/);
  });

  it("ignores routes outside /admin and files outside the routes folder", () => {
    const a = runFixture('router.get("/products", h);', spec);
    expect(a.stdout).toMatch(/ok\s+admin-routes-in-openapi\s+0 total/);
    const b = runFixture('router.get("/admin/nope", h);', spec, "artifacts/api-server/src/lib/x.ts");
    expect(b.stdout).toMatch(/ok\s+admin-routes-in-openapi\s+0 total/);
  });
});
