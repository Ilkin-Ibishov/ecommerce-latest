// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { ReactElement } from "react";
import type { Permission } from "@workspace/common";
import type { StoreRole } from "@workspace/api-client-react";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState } from "@/lib/admin-role-state";
import { normalizeKeys } from "@/lib/team/permission-catalog";
import TeamRolesPage from "@/pages/admin/TeamRolesPage";
import TeamRoleEditorPage from "@/pages/admin/TeamRoleEditorPage";
import TeamPage from "@/pages/admin/TeamPage";
import { AddStaffModal } from "@/components/admin/AddStaffModal";
import { jsonResponse } from "./helpers/http";
import { TEMPLATES, role } from "./helpers/rbac-templates";

/** #542: the Team screens per viewer (owner, flag off, employees.manage holder) and the S20 / S15 dialogs. */
const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), access: null as unknown as AdminAccess, toast: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => roleState(mocks.access, "me", false) }));
vi.mock("@/lib/admin-plan", () => ({ loadPlan: () => Promise.resolve({ usage: { staff_seats: 3 }, limits: { staff: 7 } }) }));
vi.mock("@/hooks/use-toast", () => ({ toastAdminSuccess: mocks.toast }));

const OWNER = (roleEditor = true): AdminAccess => ({ ...legacyAccess("admin"), legacy: false, features: { role_editor: roleEditor } });
const HR: Permission[] = normalizeKeys([...TEMPLATES.cashier, "employees.view", "employees.manage"]);
const holder = (): AdminAccess => ({ ...role(HR), features: { role_editor: true } });
const mk = (id: string, permissions: readonly Permission[], extra: Partial<StoreRole> = {}): StoreRole => ({
  id, name: id, description: null, source_template_key: "seller", is_default: false, permissions: [...permissions],
  member_count: 0, members: [], ...extra,
});
const ROLES: StoreRole[] = [
  mk("Satıcı", TEMPLATES.seller, { id: "def", is_default: true, member_count: 2, members: [{ id: "u1", full_name: "Aysel" }, { id: "u2", full_name: "Nigar" }] }),
  mk("Boş", TEMPLATES.cashier, { id: "empty" }),
];

function serve(handlers: { put?: () => Response; del?: () => Response } = {}) {
  mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "PUT") return handlers.put?.() ?? jsonResponse({ added: [], removed: [], member_count: 0 });
    if (method === "DELETE") return handlers.del?.() ?? new Response(null, { status: 204 });
    if (String(url).includes("/admin/roles")) return jsonResponse(ROLES);
    return jsonResponse({
      users: [
        { id: "o", phone: "+994500000001", full_name: "Owner", role: "admin", has_password: true },
        { id: "me", phone: "+994500000002", full_name: "HR", role: "staff", store_role: { id: "hr", name: "HR" }, has_password: true },
        { id: "u1", phone: "+994500000003", full_name: "Aysel", role: "staff", store_role: { id: "def", name: "Satıcı" }, has_password: true },
      ],
      total: 3,
    });
  });
}

function show(ui: ReactElement, path: string) {
  const loc = memoryLocation({ path, record: true });
  render(<Router hook={loc.hook} searchHook={loc.searchHook}>{ui}</Router>);
  return loc;
}

beforeEach(() => { vi.clearAllMocks(); serve(); });
afterEach(() => cleanup());

describe("#542 Rollar list", () => {
  it("owner with the editor on: new role, copy and delete (not for the default role)", async () => {
    mocks.access = OWNER();
    show(<TeamRolesPage />, "/admin/team/roles");
    await screen.findByText("Boş");
    expect(screen.getByText("Admin.Team.newRole")).toBeTruthy();
    expect(screen.getAllByText("Admin.Team.copy")).toHaveLength(2);
    expect(screen.getAllByText("Admin.Team.delete")).toHaveLength(1);
    expect(screen.getByText("Admin.Team.defaultRole")).toBeTruthy();
  });

  it("flag off: the owner reads only, with a notice; a holder of employees.manage never sees role controls", async () => {
    mocks.access = OWNER(false);
    show(<TeamRolesPage />, "/admin/team/roles");
    await screen.findByText("Boş");
    expect(screen.getByText("Admin.Team.editorOff")).toBeTruthy();
    expect(screen.queryByText("Admin.Team.newRole")).toBeNull();
    expect(screen.queryByText("Admin.Team.delete")).toBeNull();
    cleanup();
    mocks.access = holder();
    show(<TeamRolesPage />, "/admin/team/roles");
    await screen.findByText("Boş");
    expect(screen.queryByText("Admin.Team.newRole")).toBeNull();
    expect(screen.queryByText("Admin.Team.copy")).toBeNull();
    expect(screen.getAllByText("Admin.Team.open")).toHaveLength(2);
  });

  it("deleting an empty role confirms, then calls DELETE; the API's refusal is shown in words", async () => {
    mocks.access = OWNER();
    serve({ del: () => jsonResponse({ error: "role_in_use", members: [{ id: "x", full_name: "Leyla" }] }, 409) });
    show(<TeamRolesPage />, "/admin/team/roles");
    fireEvent.click(await screen.findByText("Admin.Team.delete"));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("Admin.Team.delete"));
    await waitFor(() => expect(mocks.adminFetch).toHaveBeenCalledWith(expect.stringContaining("/admin/roles/empty"), expect.objectContaining({ method: "DELETE" })));
    // The names are filled in by refusalMessage (team-errors.test.ts checks the words with the real dictionary).
    expect((await screen.findByText(/Admin\.Team\.inUseTitle/)).textContent).toContain("Admin.Team.inUseText");
  });
});

describe("#542 limits and the add form", () => {
  it("S27: with 20 roles the 21st is refused before the editor opens", async () => {
    mocks.access = OWNER();
    const twenty = Array.from({ length: 20 }, (_, i) => mk(`R${i}`, [], { id: `r${i}` }));
    mocks.adminFetch.mockImplementation(async () => jsonResponse(twenty));
    const loc = show(<TeamRolesPage />, "/admin/team/roles");
    fireEvent.click(await screen.findByText("Admin.Team.newRole"));
    expect((await screen.findByText(/Admin\.Team\.limitTitle/)).textContent).toContain("Admin.Team.limitText");
    expect(loc.history).toEqual(["/admin/team/roles"]);
  });

  it("adding a seller sends the chosen store role; the default role is chosen first", async () => {
    mocks.access = OWNER();
    mocks.adminFetch.mockImplementation(async () => jsonResponse({ success: true, user: {}, invite_status: "sent" }, 201));
    const onCreated = vi.fn();
    render(<AddStaffModal open roles={ROLES} actor={{ isOwner: true, userId: "o", permissions: [] }} onClose={() => {}} onCreated={onCreated} />);
    const select = screen.getByLabelText("Admin.Users.role", { selector: "select" }) as HTMLSelectElement;
    expect(select.value).toBe("def");
    expect(screen.getByTestId("role-brief")).toBeTruthy();
    fireEvent.change(select, { target: { value: "empty" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Admin\.Users\.phone/ }), { target: { value: "050 123 45 67" } });
    fireEvent.click(screen.getAllByText("Admin.Users.addStaff").at(-1)!);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("sent"));
    expect(JSON.parse(String(mocks.adminFetch.mock.calls[0][1].body))).toEqual({
      full_name: null, phone: "+994501234567", role: "staff", store_role_id: "empty",
    });
  });
});

describe("#542 role editor", () => {
  it("S20: saving a role with members confirms with their names and the changes, then sends a closed set", async () => {
    mocks.access = OWNER();
    show(<TeamRoleEditorPage id="def" />, "/admin/team/roles/def");
    const stock = await screen.findByRole("radiogroup", { name: "Admin.Team.module.stock" });
    fireEvent.click(within(stock).getByRole("radio", { name: "Admin.Team.level0" }));
    fireEvent.click(screen.getAllByText("Admin.Team.save")[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Admin.Team.saveTitle")).toBeTruthy();
    expect(within(dialog).getByTestId("role-change-list").textContent).toContain("Admin.Team.changeLevel");
    expect(mocks.adminFetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: "PUT" }));
    fireEvent.click(within(dialog).getByText("Admin.Team.save"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    const put = mocks.adminFetch.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(String(put?.[0])).toContain("/admin/roles/def");
    expect(JSON.parse(String(put?.[1]?.body)).permissions).toEqual(["counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate"]);
  });

  it("a role without members saves at once; a sensitive switch turns on its section", async () => {
    mocks.access = OWNER();
    show(<TeamRoleEditorPage id="empty" />, "/admin/team/roles/empty");
    fireEvent.click(await screen.findByRole("switch", { name: "Admin.Team.perm.orders_cancel" }));
    expect(screen.getByText("Admin.Team.hintAdded")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Admin.Team.save")[0]);
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
    const put = mocks.adminFetch.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body)).permissions).toEqual(normalizeKeys([...TEMPLATES.cashier, "orders.view", "orders.manage", "orders.cancel"]));
  });

  it("a holder of employees.manage reads the role: no save, controls disabled", async () => {
    mocks.access = holder();
    show(<TeamRoleEditorPage id="empty" />, "/admin/team/roles/empty");
    expect((await screen.findByRole("switch", { name: "Admin.Team.perm.orders_cancel" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Admin.Team.readOnly")).toBeTruthy();
    expect(screen.queryByText("Admin.Team.save")).toBeNull();
  });

  it("the S45 refusal names the missing keys", async () => {
    mocks.access = OWNER();
    serve({ put: () => jsonResponse({ error: "invalid_permission_set", missing: [{ key: "orders.cancel", requires: "orders.manage" }] }, 422) });
    show(<TeamRoleEditorPage id="empty" />, "/admin/team/roles/empty");
    fireEvent.click(await screen.findByRole("switch", { name: "Admin.Team.perm.reviews_moderate" }));
    fireEvent.click(screen.getAllByText("Admin.Team.save")[0]);
    expect((await screen.findByText("Admin.Team.missingRequires")).textContent).toBe("Admin.Team.missingRequires");
  });
});

describe("#542 İşçilər for a holder of employees.manage", () => {
  it("explains the limits; the owner, self and stronger rows show the role as text", async () => {
    mocks.access = holder();
    show(<TeamPage />, "/admin/team");
    await screen.findByText("Aysel");
    expect(screen.getByText("Admin.Team.managerNote")).toBeTruthy();
    expect(screen.getByText("Admin.Team.lock.self")).toBeTruthy();
    expect(screen.getByText("Admin.Team.lock.stronger")).toBeTruthy();
    expect(screen.queryAllByLabelText("Admin.Team.roleOf")).toHaveLength(0);
    expect(screen.getByText("Admin.Users.addStaff")).toBeTruthy();
  });
});
