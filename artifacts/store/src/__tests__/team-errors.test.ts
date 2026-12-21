import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import messages, { getT } from "@/lib/i18n/messages";
import { userErrorKey } from "@/components/admin/user-error-key";
import { ACTION_LABEL_KEYS, ENTITY_LABEL_KEYS } from "@/components/admin/audit-action-labels";
import { refusalMessage } from "@/lib/team/team-labels";

/**
 * #542 (rbac-v1.md §13.4): every refusal the Team screens can get is a plain sentence in az, en and ru, never the
 * raw code and never the generic "something went wrong".
 */
const TEAM_CODES = [
  // §13.4
  "missing_permission", "owner_only", "forbidden", "role_limit_reached", "role_name_taken", "role_is_default", "role_in_use",
  "target_not_staff", "courier_has_open_work", "till_open", "unknown_permission", "invalid_permission_set", "invalid_role",
  "invalid_source", "cannot_change_own_role", "target_stronger_than_actor", "cannot_assign_stronger_role",
  "target_manages_employees", "invite_rate_limited", "feature_off",
  // the team routes' own (users.ts, team-members.ts) and the plan seat limit (ST152, S17)
  "plan_limit_reached", "already_staff", "invalid_phone", "phone_reserved", "messaging_unavailable", "not_found",
  "cannot_demote_admin", "cannot_demote_self", "invalid_input", "network",
];

describe("#542 §13.4 refusals as plain words", () => {
  it.each(TEAM_CODES)("%s has its own message in every locale", (code) => {
    const key = userErrorKey(code);
    expect(key).not.toBe("Admin.Common.error");
    for (const locale of ["az", "en", "ru"]) {
      const text = getT(locale)(key);
      expect(text).not.toBe(key);
      expect(text).not.toContain(code);
    }
  });

  it("an unknown code falls back to the generic message", () => {
    expect(refusalMessage(getT("az"), { status: 500, error: "boom" })).toBe(getT("az")("Admin.Common.error"));
  });

  it("role_in_use names the members (S15); invalid_permission_set names the keys (S45)", () => {
    const t = getT("az");
    const inUse = refusalMessage(t, {
      status: 409, error: "role_in_use", members: [{ id: "1", full_name: "Aysel Məmmədova" }, { id: "2", full_name: null }],
    }, { roleName: "Kassir" });
    expect(inUse).toContain("«Kassir» silinə bilməz");
    expect(inUse).toContain("Aysel Məmmədova");
    expect(inUse).toContain(t("Admin.Users.noName"));
    expect(inUse).toContain("2 işçi");
    const open = refusalMessage(t, { status: 422, error: "invalid_permission_set", missing: [{ key: "orders.cancel", requires: "orders.manage" }] });
    expect(open).toBe("«Sifarişi ləğv etmək» üçün «Sifarişlər: idarə edir» lazımdır.");
    // Without the detail the plain code message still reads well.
    expect(refusalMessage(t, { status: 409, error: "role_in_use" })).toBe(t("Admin.Users.error.role_in_use"));
  });
});

describe("#542 audit labels for the role functions", () => {
  it("names every action and object the RBAC database functions write to the audit log", () => {
    const dir = join(__dirname, "../../../../supabase/migrations");
    const sql = readdirSync(dir).filter((f) => f.startsWith("202612211")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const pairs = [...sql.matchAll(/'([a-z_]+)', '(store_role|user)'/g)].map((m) => [m[1], m[2]]);
    const actions = [...new Set(pairs.map(([a]) => a))];
    expect(actions).toEqual(expect.arrayContaining(["create_store_role", "update_store_role", "delete_store_role", "assign_store_role"]));
    for (const action of actions) expect(ACTION_LABEL_KEYS[action], action).toBeDefined();
    expect(ENTITY_LABEL_KEYS.store_role).toBeDefined();
    for (const locale of ["az", "en", "ru"] as const) {
      expect(messages[locale].Admin.Audit.actions.assign_store_role).toBeTruthy();
      expect(messages[locale].Admin.Audit.entities.store_role).toBeTruthy();
    }
  });
});
