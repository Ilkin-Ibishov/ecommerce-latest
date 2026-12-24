// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { createRef } from "react";
import { I18nProvider } from "@/lib/i18n/context";
import { legacyAccess } from "@/lib/admin-access";
import { AdminSidebar } from "@/pages/admin/admin-layout/AdminSidebar";

vi.mock("@/pages/admin/admin-layout/useNeedsYouCounts", () => ({
  useNeedsYouCounts: () => ({}),
}));

describe("AdminSidebar mobile drawer", () => {
  it("closes the mobile sheet when tapping the already-active navigation item", () => {
    const setSidebarOpen = vi.fn();
    const { container } = render(
      <I18nProvider locale="az" includeAdmin>
        <AdminSidebar
          sidebarRef={createRef()}
          closeButtonRef={createRef()}
          isMobile
          sidebarOpen
          setSidebarOpen={setSidebarOpen}
          storeName="Golden Gifts"
          access={legacyAccess("admin")}
          location="/admin/settings"
          adminLocale="az"
          setAdminLocale={vi.fn()}
          onSignOut={vi.fn()}
        />
      </I18nProvider>,
    );

    const activeSettingsLink = container.querySelector('a[href="/admin/settings"][aria-current="page"]');
    expect(activeSettingsLink).not.toBeNull();

    fireEvent.click(activeSettingsLink!);
    expect(setSidebarOpen).toHaveBeenCalledWith(false);
  });
});
