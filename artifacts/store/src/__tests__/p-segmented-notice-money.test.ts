// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Notice } from "@/components/ui/notice";
import { Money } from "@/components/ui/money";

const h = React.createElement;

afterEach(() => cleanup());

type Pay = "cash" | "card" | "transfer" | "debt";
const options: SegmentedOption<Pay>[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "transfer", label: "Card to card", disabled: true },
  { value: "debt", label: "Debt" },
];

/** A controlled wrapper, as a page would use it. */
function Harness({ initial, disabled }: { initial: Pay | null; disabled?: boolean }) {
  const [value, setValue] = React.useState<Pay | null>(initial);
  return h(
    "div",
    null,
    h(SegmentedControl<Pay>, { options, value, onValueChange: setValue, "aria-label": "Payment", disabled }),
    h("output", { "data-testid": "value" }, value ?? "none"),
  );
}

const radio = (name: string) => screen.getByRole("radio", { name });
const current = () => screen.getByTestId("value").textContent;

// Slice P, AC4: the segmented control is a keyboard-usable radio group.
describe("SegmentedControl", () => {
  it("is a named radio group with one checked option and one tab stop", () => {
    render(h(Harness, { initial: "card" }));
    expect(screen.getByRole("radiogroup", { name: "Payment" })).toBeTruthy();
    expect(radio("Card").getAttribute("aria-checked")).toBe("true");
    expect(radio("Cash").getAttribute("aria-checked")).toBe("false");
    const stops = screen.getAllByRole("radio").filter((r) => r.tabIndex === 0);
    expect(stops).toEqual([radio("Card")]);
  });

  it("with nothing chosen, the first enabled option is the tab stop", () => {
    render(h(Harness, { initial: null }));
    expect(radio("Cash").tabIndex).toBe(0);
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
  });

  it("click selects, arrows move and skip disabled options, and wrap", () => {
    render(h(Harness, { initial: null }));
    fireEvent.click(radio("Card"));
    expect(current()).toBe("card");
    fireEvent.keyDown(radio("Card"), { key: "ArrowRight" });
    expect(current()).toBe("debt"); // skips the disabled "Card to card"
    expect(document.activeElement).toBe(radio("Debt"));
    fireEvent.keyDown(radio("Debt"), { key: "ArrowRight" });
    expect(current()).toBe("cash"); // wraps
    fireEvent.keyDown(radio("Cash"), { key: "ArrowLeft" });
    expect(current()).toBe("debt");
    fireEvent.keyDown(radio("Debt"), { key: "Home" });
    expect(current()).toBe("cash");
    fireEvent.keyDown(radio("Cash"), { key: "End" });
    expect(current()).toBe("debt");
  });

  it("the touch size gives 48 px options with 16 px text", () => {
    render(h(SegmentedControl<Pay>, { options, value: null, onValueChange: () => {}, "aria-label": "P", size: "touch" }));
    expect(radio("Cash").className).toContain("min-h-12");
    expect(radio("Cash").className).toContain("text-base");
  });

  it("a disabled option and a disabled group cannot be chosen", () => {
    const { unmount } = render(h(Harness, { initial: "cash" }));
    fireEvent.click(radio("Card to card"));
    expect(current()).toBe("cash");
    unmount();
    render(h(Harness, { initial: "cash", disabled: true }));
    fireEvent.click(radio("Card"));
    fireEvent.keyDown(radio("Cash"), { key: "ArrowRight" });
    expect(current()).toBe("cash");
    expect(screen.getAllByRole("radio").every((r) => (r as HTMLButtonElement).disabled)).toBe(true);
  });
});

// Slice P, AC5: notices announce by tone.
describe("Notice", () => {
  it("danger is an alert, the other tones are status messages", () => {
    render(h("div", null, h(Notice, { tone: "danger" }, "Sale failed"), h(Notice, { tone: "warning" }, "Low stock")));
    expect(screen.getByRole("alert").textContent).toContain("Sale failed");
    expect(screen.getByRole("status").textContent).toContain("Low stock");
  });

  it("an explicit role wins, also an empty one", () => {
    render(h(Notice, { tone: "danger", role: undefined, title: "Saved data is old" }, "Reload"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Saved data is old")).toBeTruthy();
  });
});

// Slice P, AC1: Money shows the one format with tabular figures.
describe("Money", () => {
  // Money passes other span attributes through; a spread keeps `data-testid`, which no props type names, typed.
  const testId = (id: string) => ({ "data-testid": id });
  it("formats, signs and colours amounts", () => {
    render(
      h(
        "div",
        null,
        h(Money, { value: "12.5", ...testId("a") }),
        h(Money, { value: 3, signed: true, tone: "auto", ...testId("b") }),
        h(Money, { value: -3, signed: true, tone: "auto", ...testId("c") }),
        h(Money, { value: 0.001, signed: true, tone: "auto", ...testId("d") }),
        h(Money, { value: null, ...testId("e") }),
      ),
    );
    const el = (id: string) => screen.getByTestId(id);
    expect(el("a").textContent).toBe("12.50 AZN");
    expect(el("a").className).toContain("tabular");
    expect(el("b").textContent).toBe("+3.00 AZN");
    expect(el("b").className).toContain("text-green-700");
    expect(el("c").textContent).toBe("-3.00 AZN");
    expect(el("c").className).toContain("text-destructive");
    expect(el("d").textContent).toBe("0.00 AZN");
    expect(el("d").className).not.toContain("text-green-700");
    expect(el("e").textContent).toBe("—");
  });
});
