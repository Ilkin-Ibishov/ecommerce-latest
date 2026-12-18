// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/context";
import { ImageCandidateGrid } from "@/components/admin/ImageCandidateGrid";

afterEach(cleanup);

const CANDIDATES = [
  "https://example.com/img1.jpg",
  "https://example.com/img2.jpg",
  "https://example.com/img3.jpg",
];

function renderGrid(overrides: Partial<React.ComponentProps<typeof ImageCandidateGrid>> = {}) {
  const onSelectionChange = overrides.onSelectionChange ?? vi.fn();
  render(
    React.createElement(
      I18nProvider,
      { locale: "en", includeAdmin: true },
      React.createElement(ImageCandidateGrid, {
        candidates: CANDIDATES,
        selectedUrls: [],
        existingUrls: [],
        remainingSlots: 2,
        onSelectionChange,
        ...overrides,
      }),
    ),
  );
  return { onSelectionChange };
}

describe("ImageCandidateGrid", () => {
  it("selects an unselected candidate and deselects an already selected one", () => {
    const onSelect = vi.fn();
    renderGrid({ onSelectionChange: onSelect });
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[0]);
    expect(onSelect).toHaveBeenCalledWith([CANDIDATES[0]]);

    cleanup();
    const onDeselect = vi.fn();
    renderGrid({ selectedUrls: [CANDIDATES[0], CANDIDATES[1]], onSelectionChange: onDeselect });
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(onDeselect).toHaveBeenCalledWith([CANDIDATES[1]]);
  });

  it("blocks selecting existingUrls or exceeding remainingSlots", () => {
    const onSelectionChange = vi.fn();
    renderGrid({
      existingUrls: [CANDIDATES[0]],
      selectedUrls: [CANDIDATES[1]],
      remainingSlots: 1,
      onSelectionChange,
    });
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[2].disabled).toBe(true);
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[2]);
    expect(onSelectionChange).not.toHaveBeenCalled();

    // Still allows deselecting when at slot limit
    fireEvent.click(buttons[1]);
    expect(onSelectionChange).toHaveBeenCalledWith([]);
  });
});
