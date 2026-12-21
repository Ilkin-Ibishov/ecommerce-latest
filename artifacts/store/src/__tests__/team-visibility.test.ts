import { describe, it, expect } from "vitest";
import { PERMISSIONS, type Permission } from "@workspace/common";
import type { StoreRole } from "@workspace/api-client-react";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState } from "@/lib/admin-role-state";
import { normalizeKeys } from "@/lib/team/permission-catalog";
import {
  assignmentFor, canGiveRole, memberLock, pickerValue, roleLimitReached, teamAbilities, type Actor,
} from "@/lib/team/team-rules";
import { canOpen, visibleModules } from "@/pages/admin/admin-layout/modules";
import { pickerOptions } from "@/pages/admin/team/MemberRolePicker";
import { TEMPLATES, role } from "./helpers/rbac-templates";

/** #542 (rbac-v1.md §9.5, §11, §14.3; S3): who sees the Team module and which controls. */
const owner = (roleEditor: boolean): AdminAccess => ({ ...legacyAccess("admin"), legacy: false, features: { role_editor: roleEditor } });
const staff = (keys: readonly Permission[], roleEditor = true): AdminAccess => ({ ...role(keys), features: { role_editor: roleEditor } });
const abilities = (a: AdminAccess) => teamAbilities(roleState(a, "me", false));
const HR: Permission[] = normalizeKeys([...TEMPLATES.cashier, "employees.view", "employees.manage"]);
const t = (k: string) => k;
const storeRole = (id: string, permissions: readonly Permission[], extra: Partial<StoreRole> = {}): StoreRole => ({
  id, name: id, description: null, source_template_key: null, is_default: false, permissions: [...permissions], member_count: 0, members: [], ...extra,
});

describe("#542 Team abilities", () => {
  it("owner with the role editor on: everything", () => {
    expect(abilities(owner(true))).toEqual({ seeTeam: true, manageMembers: true, editRoles: true, roleEditorOn: true });
  });
  it("flag off: the owner still manages members but the editor is hidden (§14.3)", () => {
    expect(abilities(owner(false))).toEqual({ seeTeam: true, manageMembers: true, editRoles: false, roleEditorOn: false });
  });
  it("a holder of employees.manage manages members but never edits roles, even with the flag on (S3)", () => {
    expect(abilities(staff(HR))).toEqual({ seeTeam: true, manageMembers: true, editRoles: false, roleEditorOn: true });
  });
  it("the Manager template only reads the team; a Seller does not see it", () => {
    expect(abilities(staff(TEMPLATES.manager))).toMatchObject({ seeTeam: true, manageMembers: false, editRoles: false });
    expect(abilities(staff(TEMPLATES.seller))).toMatchObject({ seeTeam: false, manageMembers: false, editRoles: false });
  });
});

describe("#542 Team module in the menu", () => {
  const teamTabs = (a: AdminAccess) => visibleModules(a).find((m) => m.key === "team")?.tabs.map((x) => x.href);
  it("shows İşçilər and Rollar with employees.view, nothing without it", () => {
    expect(teamTabs(owner(true))).toEqual(["/admin/team", "/admin/team/roles"]);
    expect(teamTabs(staff(TEMPLATES.manager))).toEqual(["/admin/team", "/admin/team/roles"]);
    expect(teamTabs(staff(TEMPLATES.seller))).toBeUndefined();
    expect(canOpen(staff(TEMPLATES.seller), "/admin/team")).toBe(false);
  });
  it("a role's page opens with employees.view; the new-role screens are the owner's", () => {
    expect(canOpen(staff(HR), "/admin/team/roles/abc")).toBe(true);
    expect(canOpen(staff(HR), "/admin/team/roles/new")).toBe(false);
    expect(canOpen(staff(PERMISSIONS), "/admin/team/roles/new")).toBe(false);
    expect(canOpen(owner(true), "/admin/team/roles/new")).toBe(true);
  });
});

describe("#542 §11.2 member rules for a holder of employees.manage", () => {
  const actor: Actor = { isOwner: false, userId: "me", permissions: HR };
  const roles = [storeRole("cashier", TEMPLATES.cashier), storeRole("seller", TEMPLATES.seller), storeRole("hr", HR)];
  const member = (id: string, r: string, storeRoleId?: string) => ({ id, role: r, store_role: storeRoleId ? { id: storeRoleId, name: storeRoleId } : null });

  it("rules 1, 2, 3, 5, 6: self, owner, stronger, peer and couriers are locked", () => {
    expect(memberLock(actor, member("me", "staff", "hr"), roles, true)).toBe("self");
    expect(memberLock(actor, member("o", "admin"), roles, true)).toBe("owner");
    expect(memberLock(actor, member("s", "staff", "seller"), roles, true)).toBe("stronger");
    expect(memberLock(actor, member("p", "staff", "hr"), roles, true)).toBe("peer");
    expect(memberLock(actor, member("c", "courier"), roles, true)).toBe("stronger");
    expect(memberLock(actor, member("k", "staff", "cashier"), roles, true)).toBeNull();
    expect(memberLock(actor, member("k", "staff", "cashier"), roles, false)).toBe("view_only");
  });

  it("rule 4: stronger roles and the courier are offered but disabled and marked", () => {
    const options = pickerOptions(t, actor, roles, { value: "cashier" });
    expect(options.map((o) => [o.value, o.disabled])).toEqual([
      ["cashier", false], ["seller", true], ["hr", false], ["courier", true],
    ]);
    expect(options[1].label).toBe("Admin.Team.strongerOption");
    expect(canGiveRole(actor, TEMPLATES.seller)).toBe(false);
  });

  it("the owner is never locked out of a member and may give any role", () => {
    const ownerActor: Actor = { isOwner: true, userId: "o", permissions: PERMISSIONS };
    expect(memberLock(ownerActor, member("s", "staff", "seller"), roles, true)).toBeNull();
    expect(memberLock(ownerActor, member("c", "courier"), roles, true)).toBeNull();
    expect(pickerOptions(t, ownerActor, roles, { value: "" }).map((o) => o.disabled)).toEqual([true, false, false, false, false]);
  });

  it("flag off: the picker lists the default role and keeps a member's current role", () => {
    const onlyDefault = [storeRole("def", TEMPLATES.seller, { is_default: true })];
    const options = pickerOptions(t, { isOwner: true, userId: "o", permissions: PERMISSIONS }, onlyDefault, { value: "custom", name: "Marketoloq" });
    expect(options.map((o) => o.value)).toEqual(["custom", "def", "courier"]);
  });

  it("a choice becomes the right call (§13.3)", () => {
    expect(pickerValue(member("c", "courier"))).toBe("courier");
    expect(assignmentFor(member("k", "staff", "cashier"), "cashier")).toBeNull();
    expect(assignmentFor(member("k", "staff", "cashier"), "seller")).toEqual({ kind: "store_role", storeRoleId: "seller", message: "same" });
    expect(assignmentFor(member("k", "staff", "cashier"), "courier")).toEqual({ kind: "role", body: { role: "courier" }, message: "to_courier" });
    expect(assignmentFor(member("c", "courier"), "seller")).toEqual({ kind: "role", body: { role: "staff", store_role_id: "seller" }, message: "from_courier" });
    expect(assignmentFor(member("n", "staff"), "seller")).toEqual({ kind: "role", body: { role: "staff", store_role_id: "seller" }, message: "same" });
  });

  it("S27: twenty roles is the limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => storeRole(`r${i}`, []));
    expect(roleLimitReached(many.slice(0, 19))).toBe(false);
    expect(roleLimitReached(many)).toBe(true);
  });
});
