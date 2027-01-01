// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createRef } from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { legacyAccess } from "@/lib/admin-access";

vi.mock("@/lib/i18n/context");

import { AdminSidebar } from "@/pages/admin/admin-layout/AdminSidebar";
import { AdminAccountMenu } from "@/pages/admin/admin-layout/AdminAccountMenu";

afterEach(() => {
  cleanup();
});

describe("AdminSidebar account menu and single role label", () => {
  it("shows the role label once in the header, keeps locale compact in the account menu, and signs out from the menu", () => {
    const onSignOut = vi.fn();
    const setAdminLocale = vi.fn();
    const loc = memoryLocation({ path: "/admin/banners", record: true });
    render(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminSidebar
          sidebarRef={createRef()}
          closeButtonRef={createRef()}
          isMobile={false}
          sidebarOpen={false}
          setSidebarOpen={vi.fn()}
          storeName="Golden Gifts"
          access={legacyAccess("admin")}
          userDisplayName="Aysel Əliyeva"
          location="/admin/banners"
          adminLocale="az"
          setAdminLocale={setAdminLocale}
          onSignOut={onSignOut}
        />
      </Router>,
    );

    expect(screen.getAllByText("Admin.Shell.roleOwner")).toHaveLength(1);
    expect(screen.queryByRole("menuitem", { name: "Admin.Layout.signOut" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Admin.Common.languageSelection" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Aysel Əliyeva/ }));
    expect(screen.getByRole("group", { name: "Admin.Common.languageSelection" })).toBeTruthy();
    fireEvent.click(screen.getByText("EN"));
    expect(setAdminLocale).toHaveBeenCalledWith("en");

    const signOutItem = screen.getByRole("menuitem", { name: "Admin.Layout.signOut" });
    fireEvent.click(signOutItem);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("supports keyboard open/escape and does not render '+' avatar initial for phone numbers", () => {
    render(
      <AdminAccountMenu
        displayName="+994501234567"
        roleLabel="Owner"
        adminLocale="az"
        onChangeLocale={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /\+994501234567/ });
    expect(trigger.textContent).not.toContain("+994501234567+");
    expect(trigger.querySelector("svg")).toBeTruthy();

    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    const menu = screen.getByRole("menu");
    expect(menu).toBeTruthy();

    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
