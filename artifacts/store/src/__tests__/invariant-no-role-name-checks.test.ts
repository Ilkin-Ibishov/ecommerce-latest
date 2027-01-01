import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// #543 (RBAC spec §9.1, S44): no new role-name check in API routes or new migrations, except the allowlist.
const checker = path.resolve(import.meta.dirname, "../../../../scripts/audit/check-invariants.mjs");
const ID = "no-role-name-checks";
const ROUTE = "artifacts/api-server/src/routes/admin/fixture.ts";
const INBOX = "artifacts/api-server/src/routes/admin/inbox.ts";
const NEW_MIGRATION = "supabase/migrations/20261230090000_fixture.sql";

let dir = "";
function run(files: Record<string, string>) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-role-names-"));
  for (const [rel, code] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, code);
  }
  return spawnSync(process.execPath, [checker, "--root", dir], { encoding: "utf8" });
}
const fn = (name: string, body: string) =>
  `CREATE OR REPLACE FUNCTION public.${name}(p_actor uuid)\n RETURNS void\n LANGUAGE plpgsql\n SET search_path TO ''\nAS $function$\nDECLARE v_role text;\nBEGIN\n${body}\nEND;\n$function$;\n`;

afterEach(() => {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
});

function expectFail(r: ReturnType<typeof run>, where: string) {
  expect(r.status).toBe(1);
  expect(r.stdout).toMatch(new RegExp(`FAIL\\s+${ID}\\s+1 total, 1 new`));
  expect(r.stdout).toContain(where);
}
function expectOk(r: ReturnType<typeof run>) {
  expect(r.stdout).toMatch(new RegExp(`ok\\s+${ID}\\s+0 total`));
}

describe("no-role-name-checks: API routes", () => {
  it.each([
    ['req.userRole === "staff"', 'if (req.userRole === "staff") return;'],
    ['req.userRole !== "admin" outside the allowlist', 'if (req.userRole !== "admin") { res.status(403).end(); return; }'],
    ['"staff" === req.userRole', 'const seller = "staff" === req.userRole;'],
    ["loose userRole == 'courier'", "const c = req.userRole == 'courier';"],
  ])("fails on %s", (_name, code) => {
    expectFail(run({ [ROUTE]: `export function h(req: any, res: any) {\n  ${code}\n}\n` }), "fixture.ts:2");
  });

  it("fails on a seller check even in an allowlisted file", () => {
    expectFail(run({ [INBOX]: `const owner = req.userRole === "admin";\nconst seller = req.userRole === "staff";\n` }), "inbox.ts:2");
  });

  it("passes the allowlisted owner-only check, permission checks and plain reads of the role", () => {
    expectOk(run({
      [INBOX]: `const owner = req.userRole === "admin";\n`,
      [ROUTE]: `// req.userRole === "staff" in a comment\nif (!can(req, "orders.view")) return;\nres.json({ role: req.userRole });\n`,
    }));
  });

  it("holds isOwner(req) to the owner-check allowlist (#891)", () => {
    expectFail(run({ [ROUTE]: `export function h(req: any) {\n  if (!isOwner(req)) return;\n}\n` }), "fixture.ts:2");
    expectOk(run({ [INBOX]: `const owner = isOwner(req);\n` }));
  });

  it.each([
    ["an aliased import", 'import { requireTeam, isOwner as owner } from "../../middlewares/requireTeam";\nif (!owner(req)) return;\n', ROUTE, "fixture.ts:1"],
    ["a bare reference", "const f = isOwner;\n", ROUTE, "fixture.ts:1"],
    ["an alias in an allowlisted file", 'import {\n  isOwner as o,\n} from "../../middlewares/requireTeam";\nconst owner = o(req);\n', INBOX, "inbox.ts:2"],
    ["an alias split over lines", 'import {\n  isOwner\n  as o,\n} from "../../middlewares/requireTeam";\nconst owner = o(req);\n', INBOX, "inbox.ts:2"],
    ["a quoted alias", 'import { "isOwner" as o } from "../../middlewares/requireTeam";\n', ROUTE, "fixture.ts:1"],
  ])("holds %s of isOwner to the allowlist too (#910)", (_name, code, file, where) => {
    expectFail(run({ [file]: code }), where);
  });

  it("passes an import of isOwner that is only called in an allowlisted file, and isOwner as a field or a word (#910)", () => {
    expectOk(run({
      [INBOX]: 'import {\n  can,\n  isOwner,\n} from "../../middlewares/requireTeam";\nconst owner = isOwner(req);\nconst o2 = isOwner?.(req);\n',
      [ROUTE]: [
        'import { can, isOwner } from "../../middlewares/requireTeam";',
        "res.json({ isOwner: true });",
        "const a = row.isOwner;",
        "type T = { isOwner: boolean };",
        'log.info("isOwner is gone");',
        "// const f = isOwner;",
      ].join("\n") + "\n",
    }));
  });

  it("ignores role names outside artifacts/api-server/src/routes", () => {
    expectOk(run({ "artifacts/api-server/src/middlewares/x.ts": 'return req.userRole === "admin";\n' }));
  });

  it.each([
    ["a wrapper in lib", "artifacts/api-server/src/lib/owner.ts", "export const ownerOnly = (req: any) => isOwner(req);\n", "owner.ts:1"],
    ["a re-export in a middleware", "artifacts/api-server/src/middlewares/x.ts", "export const owner = isOwner;\n", "x.ts:1"],
  ])("holds isOwner in %s to the check too (#918)", (_name, file, code, where) => {
    expectFail(run({ [file]: code }), where);
  });

  it("lets requireTeam.ts, which defines isOwner, use it, and passes isOwner as a field in lib (#918)", () => {
    expectOk(run({
      "artifacts/api-server/src/middlewares/requireTeam.ts": "export function isOwner(req: any) { return true; }\nconst a = isOwner(req);\n",
      "artifacts/api-server/src/lib/x.ts": "const a = row.isOwner;\nres.json({ isOwner: true });\n",
    }));
  });
});

describe("no-role-name-checks: new migrations", () => {
  it.each([
    ["an actor role check in a function", fn("cancel_fixture", "  IF v_role <> 'admin' THEN RAISE EXCEPTION 'no'; END IF;")],
    ["role IN ('admin', 'staff') in a function", fn("list_fixture", "  PERFORM 1 FROM public.users u WHERE u.role IN ('admin', 'staff');")],
    ["ARRAY['admin','staff'] in a policy", "CREATE POLICY p ON public.orders FOR SELECT TO authenticated\n  USING ((SELECT role FROM public.users WHERE id = auth.uid()) = ANY (ARRAY['admin','staff']));\n"],
    ["u.role = 'staff' outside a function", "UPDATE public.users u SET full_name = 'x'\n WHERE u.role = 'staff';\n"],
  ])("fails on %s", (_name, sql) => {
    const r = run({ [NEW_MIGRATION]: sql });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(new RegExp(`FAIL\\s+${ID}\\s+1 total, 1 new`));
    expect(r.stdout).toContain("20261230090000_fixture.sql");
  });

  it("passes the allowlist: eligibility, set_user_role, owner-only functions", () => {
    expectOk(run({
      [NEW_MIGRATION]:
        fn("plan_assembly_batch", "  PERFORM 1 FROM public.users u WHERE u.id = p_actor AND u.role IN ('admin', 'staff');") +
        fn("set_user_role", "  IF v_role = 'admin' THEN RAISE EXCEPTION 'owner'; END IF;") +
        fn("rbac_require_owner", "  IF v_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'owner only'; END IF;"),
    }));
  });

  it("passes permission checks, comments, courier eligibility and migrations before the cutoff", () => {
    expectOk(run({
      [NEW_MIGRATION]:
        "-- before: u.role = 'admin'\n" +
        fn("cancel_fixture", "  PERFORM public.require_permission(p_actor, ARRAY['orders.cancel']);\n  IF v_role = 'courier' THEN RETURN; END IF;"),
      "supabase/migrations/20261221110500_old.sql": fn("cancel_fixture", "  IF v_role <> 'admin' THEN RETURN; END IF;"),
    }));
  });
});
