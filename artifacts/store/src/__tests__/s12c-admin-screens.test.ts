// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), isAdmin: false }));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });

import CommentsPage from "@/pages/admin/CommentsPage";
import { CategoriesSection } from "@/pages/admin/product-form/FormSections";

const review = (id: string, approved: boolean, moderated: boolean) => ({
  id, content: `Review ${id}`, rating: 4, approved, moderated_at: moderated ? "2026-12-13T00:00:00Z" : null,
  created_at: "2026-12-13T00:00:00Z", users: { full_name: "Aysel" }, products: { slug: "lamp", product_translations: [{ lang_code: "az", title: "Lampa" }] },
});

beforeEach(() => { vi.clearAllMocks(); mocks.isAdmin = false; });
afterEach(() => cleanup());

describe("S12c review moderation tabs", () => {
  it("reads waiting reviews from the API, and a seller can approve or hide but not delete", async () => {
    mocks.adminJson.mockResolvedValue({ items: [review("r1", false, false)], total: 1 });
    render(React.createElement(CommentsPage));
    await screen.findByText("Review r1");
    expect(mocks.adminJson.mock.calls[0][0]).toBe("/api/admin/comments?status=pending&page=1");
    expect(screen.getByText("Lampa")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Comments.approve" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Comments.hide" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Admin.Comments.delete" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Comments.hide" }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/comments/r1", { method: "PATCH", body: JSON.stringify({ approved: false }) }));
  });

  it("the hidden tab asks for hidden reviews and offers approve; the owner can delete", async () => {
    mocks.isAdmin = true;
    mocks.adminJson.mockResolvedValueOnce({ items: [], total: 0 }).mockResolvedValue({ items: [review("r2", false, true)], total: 1 });
    render(React.createElement(CommentsPage));
    await screen.findByText("Admin.Comments.emptyPending");
    fireEvent.click(screen.getByRole("tab", { name: "Admin.Comments.tabHidden" }));
    await screen.findByText("Review r2");
    expect(mocks.adminJson.mock.calls.at(-1)?.[0]).toBe("/api/admin/comments?status=hidden&page=1");
    expect(screen.getByRole("button", { name: "Admin.Comments.approve" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Admin.Comments.hide" })).toBeNull();
    expect(screen.getByRole("button", { name: "Admin.Comments.delete" })).toBeTruthy();
  });
});

describe("S12c review tabs keep rows with their own tab", () => {
  it("a failed read of the new tab does not show the old tab's reviews under it", async () => {
    mocks.adminJson.mockResolvedValueOnce({ items: [review("r1", false, false)], total: 1 }).mockRejectedValue(new Error("Read failed"));
    render(React.createElement(CommentsPage));
    await screen.findByText("Review r1");
    fireEvent.click(screen.getByRole("tab", { name: "Admin.Comments.tabApproved" }));
    await screen.findByText("Read failed");
    expect(screen.queryByText("Review r1")).toBeNull();
  });
});

describe("S12c product form category labels", () => {
  it("shows a subcategory as Main > Sub", () => {
    const setCategoryIds = vi.fn();
    render(React.createElement(CategoriesSection, {
      allCategories: [
        { id: "m", slug: "geyim", category_translations: [{ lang_code: "az", title: "Geyim" }] },
        { id: "s", slug: "koynek", category_translations: [{ lang_code: "az", title: "Köynəklər" }], parent_translations: [{ lang_code: "az", title: "Geyim" }], parent_slug: "geyim" },
      ],
      categoryIds: [], setCategoryIds, formIdPrefix: "f",
    }));
    fireEvent.click(screen.getByLabelText("Geyim > Köynəklər"));
    expect(setCategoryIds).toHaveBeenCalled();
  });
});
