// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { StocktakeTypoModal } from "@/components/admin/StocktakeTypoModal";
import { ImageGrid } from "@/components/admin/ImageGrid";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  adminFetch: vi.fn(),
  setLocation: vi.fn(),
}));

vi.mock("@/lib/i18n/context");

vi.mock("@/lib/admin-fetch", () => ({
  adminJson: mocks.adminJson,
  adminFetch: mocks.adminFetch,
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/settings", mocks.setLocation],
  useSearch: () => "",
  Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href, ...props }, children),
}));

const h = React.createElement;

function DirtyHarness({ dirty, onProceed }: { dirty: boolean; onProceed: () => void }) {
  const { confirmDiscard, dialogProps } = useUnsavedChanges(dirty);
  return h(
    "div",
    null,
    h("button", { type: "button", onClick: () => confirmDiscard(onProceed) }, "Leave"),
    h(ConfirmDialog, dialogProps),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Round D a11y & UX fixes", () => {
  it("ConfirmDialog exposes dialog semantics and closes on Escape (CNT-018)", () => {
    const onCancel = vi.fn();
    render(
      h(ConfirmDialog, {
        open: true,
        title: "Delete item",
        message: "Are you sure?",
        destructive: true,
        onConfirm: vi.fn(),
        onCancel,
      }),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Delete item")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  }, 15000);

  it("useUnsavedChanges registers beforeunload and confirms discard only when dirty (CNT-019, CAT-029)", () => {
    const onProceed = vi.fn();
    const { rerender } = render(h(DirtyHarness, { dirty: false, onProceed }));
    fireEvent.click(screen.getByText("Leave"));
    expect(onProceed).toHaveBeenCalledTimes(1);

    rerender(h(DirtyHarness, { dirty: true, onProceed }));
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByText("Leave"));
    expect(onProceed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByText("Admin.Common.discard"));
    expect(onProceed).toHaveBeenCalledTimes(2);
  });

  it("StocktakeTypoModal exposes dialog role and labelled quantity input (STK-020)", () => {
    render(
      h(StocktakeTypoModal, {
        open: true,
        editQty: "5",
        onQtyChange: vi.fn(),
        onCancel: vi.fn(),
        onSave: vi.fn(),
      }),
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    const input = screen.getByLabelText("Admin.Stocktakes.countedQuantity") as HTMLInputElement;
    expect(input.value).toBe("5");
  });

  it("ImageGrid supports keyboard move-right reordering (CAT-022)", async () => {
    mocks.adminFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
    const onReorder = vi.fn();
    render(
      h(ImageGrid, {
        productId: "p-1",
        images: [
          { id: "img-1", url: "https://example.com/1.jpg", sort_order: 0, source: "upload" },
          { id: "img-2", url: "https://example.com/2.jpg", sort_order: 1, source: "upload" },
        ],
        onReorder,
        onDelete: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByLabelText("Admin.ProductImages.moveRight"));
    await waitFor(() => {
      expect(mocks.adminFetch).toHaveBeenCalledWith(
        expect.stringContaining("/admin/products/p-1/images/reorder"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ image_ids: ["img-2", "img-1"] }),
        }),
      );
    });
    expect(onReorder).toHaveBeenCalledTimes(1);
  });
});
