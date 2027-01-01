// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { MobileRows } from "@/components/admin/MobileRows";

// #943 A1: a phone row opens its page with one tap anywhere, and its rarer steps sit behind "⋯" as labelled lines.
afterEach(() => cleanup());

describe("MobileRows href and actions", () => {
  it("makes the title the row's link and puts delete last in the sheet", async () => {
    const edit = vi.fn();
    const del = vi.fn();
    render(
      <MobileRows
        rows={[{ id: "c1", code: "SUMMER20" }]}
        getRowKey={(r) => r.id}
        render={(r) => ({
          title: r.code,
          href: `/admin/coupons/${r.id}`,
          actionsTitle: r.code,
          actions: [
            { label: "Delete", onSelect: del, danger: true },
            { label: "Edit", onSelect: edit },
          ],
        })}
      />,
    );
    expect(screen.getByRole("link", { name: "SUMMER20" }).getAttribute("href")).toBe("/admin/coupons/c1");

    // The sheet is lazy-loaded, so its button appears after a tick.
    fireEvent.click(await screen.findByRole("button", { name: /SUMMER20/ }));
    const sheet = screen.getByRole("dialog");
    const labels = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((x) => x === "Edit" || x === "Delete");
    expect(labels).toEqual(["Edit", "Delete"]);

    fireEvent.click(within(sheet).getByRole("button", { name: "Edit" }));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(del).not.toHaveBeenCalled();
  });

  it("lets a row that opens a dialog run its handler from the title", () => {
    const open = vi.fn();
    render(<MobileRows rows={[{ id: "b" }]} getRowKey={(r) => r.id} render={() => ({ title: "Nike", onOpen: open })} />);
    fireEvent.click(screen.getByRole("button", { name: "Nike" }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("shows no menu button when a row has no actions", () => {
    render(<MobileRows rows={[{ id: "a" }]} getRowKey={(r) => r.id} render={() => ({ title: "Plain" })} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
