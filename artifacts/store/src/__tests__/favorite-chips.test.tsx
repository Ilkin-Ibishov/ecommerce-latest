// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FavoriteChips } from "@/components/admin/counter/FavoriteChips";
import type { CounterFavorite } from "@workspace/api-client-react";

// #943 A4: on a phone each favourite is one "+" button above the receipt; a tap adds that product.
afterEach(() => cleanup());

const items = [{ product_id: "p1", title: "Gift box", price_min: 12, price_max: 12 }] as unknown as CounterFavorite[];

describe("FavoriteChips", () => {
  it("adds the product on a tap and offers edit to who may", () => {
    const onPick = vi.fn();
    const onEdit = vi.fn();
    render(<FavoriteChips items={items} canEdit disabled={false} onPick={onPick} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: /Gift box/ }));
    expect(onPick).toHaveBeenCalledWith("p1");
    fireEvent.click(screen.getByRole("button", { name: "Admin.Counter.favoritesEditLabel" }));
    expect(onEdit).toHaveBeenCalled();
  });

  it("draws nothing without favourites", () => {
    const { container } = render(<FavoriteChips items={[]} canEdit disabled={false} onPick={() => {}} onEdit={() => {}} />);
    expect(container.textContent).toBe("");
  });
});
