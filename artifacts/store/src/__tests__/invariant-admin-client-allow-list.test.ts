import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// #367 / #904: every getAdminSupabase call names its scope, PLATFORM_SCOPE (no store) only in the listed files,
// never under another name, and no service-role client is built by hand.
const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");
const ID = "admin-client-allow-list";
const API = "artifacts/api-server/src";
const ALLOWED = `${API}/lib/otp.ts`; // on the getAdminSupabase list, not on the platform list
const PLATFORM = `${API}/lib/request-store.ts`; // on both lists
const NEW_PLATFORM = `${API}/lib/platform/new-fixture.ts`;
const ROUTE = `${API}/routes/admin/fixture.ts`;

let dir = "";
function run(files: Record<string, string>) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-admin-client-"));
  for (const [rel, code] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, code);
  }
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}

afterEach(() => {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
});

function expectFail(r: ReturnType<typeof run>, count: number, ...where: string[]) {
  expect(r.status).toBe(1);
  expect(r.stdout).toMatch(new RegExp(`FAIL\\s+${ID}\\s+${count} total, ${count} new`));
  for (const w of where) expect(r.stdout).toContain(w);
}
function expectOk(r: ReturnType<typeof run>) {
  expect(r.stdout).toMatch(new RegExp(`ok\\s+${ID}\\s+0 total`));
}

describe("admin-client-allow-list", () => {
  it("fails on a call with no scope, even in an allowed file", () => {
    expectFail(run({ [ALLOWED]: "const db = getAdminSupabase();\n" }), 1, "otp.ts:1");
  });

  it("fails on a service-role client built outside lib/supabase.ts", () => {
    expectFail(run({ [ALLOWED]: "const c = createClient(config.supabase.url, config.supabase.serviceKey);\n" }), 1, "otp.ts:1");
  });

  it("fails on PLATFORM_SCOPE outside the platform list, a new platform file included", () => {
    expectFail(run({
      [ALLOWED]: 'import { PLATFORM_SCOPE } from "./service-scope";\nconst db = getAdminSupabase(PLATFORM_SCOPE);\n',
      [NEW_PLATFORM]: 'import { PLATFORM_SCOPE } from "../service-scope";\nconst db = getAdminSupabase(PLATFORM_SCOPE);\n',
    }), 2, "otp.ts:2", "new-fixture.ts:2");
  });

  it.each([
    ["an aliased import", 'import { PLATFORM_SCOPE as P } from "../../lib/service-scope";\n'],
    ["a re-export", 'export { PLATFORM_SCOPE } from "../../lib/service-scope";\n'],
    ["a star re-export", 'export * from "../../lib/service-scope";\n'],
    ["a named star re-export with an extension", 'export * as S from "../../lib/service-scope.js";\n'],
  ])("fails on %s of the platform scope", (_name, code) => {
    expectFail(run({ [ROUTE]: code }), 1, "fixture.ts:1");
  });

  it.each([
    ["a platform scope kept under another name", "const NO_STORE = PLATFORM_SCOPE;\nexport { NO_STORE };\n", "plan-io.ts:1"],
    ["an exported wrapper over several lines", "export function platformDb() {\n  return getAdminSupabase(PLATFORM_SCOPE);\n}\n", "plan-io.ts:2"],
    ["an exported arrow wrapper", "export const platformDb = () => getAdminSupabase(PLATFORM_SCOPE) as any;\n", "plan-io.ts:1"],
    ["a local wrapper exported later", "const db = () => getAdminSupabase(PLATFORM_SCOPE);\nexport { db as platformDb };\n", "plan-io.ts:2"],
    ["a wrapper exported as default", "function db() {\n  return getAdminSupabase(PLATFORM_SCOPE);\n}\nexport default db;\n", "plan-io.ts:4"],
    ["a local that the export returns", "export function db() {\n  const c = getAdminSupabase(PLATFORM_SCOPE);\n  return c;\n}\n", "plan-io.ts:2"],
    ["an awaited return", "export async function db() {\n  return await getAdminSupabase(PLATFORM_SCOPE);\n}\n", "plan-io.ts:2"],
    ["a return inside a branch", "export function db(x) {\n  if (x) {\n    return getAdminSupabase(PLATFORM_SCOPE);\n  }\n  return null;\n}\n", "plan-io.ts:3"],
    ["a memo", "let cached;\nexport function db() {\n  return (cached ??= getAdminSupabase(PLATFORM_SCOPE));\n}\n", "plan-io.ts:3"],
    ["an exported object field", "export const api = { db: () => getAdminSupabase(PLATFORM_SCOPE) };\n", "plan-io.ts:1"],
    ["a schema() chained on it, which is still a whole client (#918)", 'export function db() {\n  return getAdminSupabase(PLATFORM_SCOPE).schema("public");\n}\n', "plan-io.ts:2"],
  ])("fails on %s in a platform file (#910)", (_name, code, where) => {
    expectFail(run({ [`${API}/lib/platform/plan-io.ts`]: code }), 1, where);
  });

  it("passes a file-local wrapper, queries on the client and a multi-line import (#910)", () => {
    expectOk(run({
      [`${API}/lib/platform/plan-io.ts`]: [
        'import {\n  PLATFORM_SCOPE,\n} from "../service-scope";',
        "const db = () => getAdminSupabase(PLATFORM_SCOPE);",
        'export async function a() {\n  const admin = getAdminSupabase(PLATFORM_SCOPE);\n  return admin.from("x");\n}',
        'export async function b() {\n  return getAdminSupabase(PLATFORM_SCOPE)\n    .from("y");\n}',
        'export async function c() {\n  return (getAdminSupabase(PLATFORM_SCOPE) as unknown as Rpc).rpc("z");\n}',
        'export async function d() {\n  return getAdminSupabase(PLATFORM_SCOPE)?.from("x");\n}',
        'export async function e() {\n  return getAdminSupabase(PLATFORM_SCOPE) // all stores\n    .from("x");\n}',
        "export const LIMIT = 50;\n// const z = getAdminSupabase(PLATFORM_SCOPE);",
        'const w = getAdminSupabase(\n  PLATFORM_SCOPE,\n).from("q");',
        'export async function f() {\n  return getAdminSupabase(PLATFORM_SCOPE).schema("public").from("x");\n}',
      ].join("\n") + "\n",
      [ALLOWED]: 'import {\n  PLATFORM_SCOPE,\n} from "./service-scope";\nconst u = "https://example.test"; // getAdminSupabase()\n',
    }));
  });

  it.each([
    ["a quoted alias", 'import { "PLATFORM_SCOPE" as P } from "./service-scope";\nconst db = getAdminSupabase(P);\n', "otp.ts:1"],
    ["code after a block comment", "/* x */ const db = getAdminSupabase(PLATFORM_SCOPE);\n", "otp.ts:1"],
    ["code after a dynamic import", "import(mod).then(() => 1)\nconst db = getAdminSupabase(PLATFORM_SCOPE)\n", "otp.ts:2"],
  ])("fails on %s in a file off the platform list (#910 review)", (_name, code, where) => {
    expectFail(run({ [ALLOWED]: code }), 1, where);
  });

  it("fails on a getAdminSupabase call in a file that is on no list", () => {
    expectFail(run({ [ROUTE]: "const db = getAdminSupabase(storeId);\n" }), 1, "fixture.ts:1");
  });

  it("passes scoped calls in listed files, PLATFORM_SCOPE in a platform file, and comments", () => {
    expectOk(run({
      [ALLOWED]: "const db = getAdminSupabase(storeId);\n// getAdminSupabase() in a comment\n",
      [PLATFORM]: 'import { PLATFORM_SCOPE } from "./service-scope";\nconst db = getAdminSupabase(PLATFORM_SCOPE);\n',
      [`${API}/lib/platform/plan-io.ts`]: "const q = getAdminSupabase(PLATFORM_SCOPE);\nconst s = getAdminSupabase(storeId);\n",
      [ROUTE]: "const db = storeDb(req);\n",
    }));
  });
});
