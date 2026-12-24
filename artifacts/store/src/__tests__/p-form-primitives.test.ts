// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Field } from "@/components/ui/field";
import { Input, Textarea, NativeSelect } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";

const h = React.createElement;

afterEach(() => cleanup());

// Slice P, AC2: a Field names its control, reads out hint and error, and marks the control invalid.
describe("Field with Input, Textarea and NativeSelect", () => {
  it("labels the input and links the hint", () => {
    render(h(Field, { label: "Price", hint: "In AZN", children: h(Input, { name: "price" }) }));
    const input = screen.getByLabelText("Price");
    expect(input.tagName).toBe("INPUT");
    const hint = screen.getByText("In AZN");
    expect(input.getAttribute("aria-describedby")).toBe(hint.id);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });

  it("marks the control invalid and reads out hint and error together", () => {
    render(h(Field, { label: "Cost", hint: "Required", error: "Enter a cost", children: h(Input, {}) }));
    const input = screen.getByLabelText(/Cost/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toEqual([screen.getByText("Required").id, screen.getByText("Enter a cost").id]);
  });

  it("an empty error is no error", () => {
    render(h(Field, { label: "Name", error: "", children: h(Input, {}) }));
    expect(screen.getByLabelText("Name").hasAttribute("aria-invalid")).toBe(false);
  });

  it("keeps the caller's own aria-describedby and id", () => {
    render(
      h(Field, { label: "Qty", hint: "Whole units", id: "qty", children: h(Input, { "aria-describedby": "extra" }) }),
    );
    const input = screen.getByLabelText("Qty");
    expect(input.id).toBe("qty");
    expect(input.getAttribute("aria-describedby")).toBe("qty-hint extra");
  });

  it("a control's own id inside a Field still gets the label", () => {
    render(h(Field, { label: "Units", hint: "Whole", children: h(Input, { id: "units-input" }) }));
    const input = screen.getByLabelText("Units");
    expect(input.id).toBe("units-input");
    expect(input.getAttribute("aria-describedby")).toBe(screen.getByText("Whole").id);
  });

  it("passes required to the control and shows a hidden star", () => {
    render(h(Field, { label: "Phone", required: true, children: h(Input, { type: "tel" }) }));
    const input = screen.getByLabelText(/Phone/) as HTMLInputElement;
    expect(input.required).toBe(true);
    expect(screen.getByText("*").getAttribute("aria-hidden")).toBe("true");
  });

  it("works for a textarea and a native select", () => {
    render(
      h(
        "div",
        null,
        h(Field, { label: "Note", error: "Too long", children: h(Textarea, {}) }),
        h(Field, { label: "City", children: h(NativeSelect, { defaultValue: "b" }, h("option", { value: "a" }, "A"), h("option", { value: "b" }, "B")) }),
      ),
    );
    expect(screen.getByLabelText("Note").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Note").getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByLabelText("City") as HTMLSelectElement).value).toBe("b");
  });

  it("two fields get different ids", () => {
    render(h("div", null, h(Field, { label: "A", children: h(Input, {}) }), h(Field, { label: "B", children: h(Input, {}) })));
    expect(screen.getByLabelText("A").id).not.toBe(screen.getByLabelText("B").id);
  });

  it("an input outside a Field still works and keeps its size class", () => {
    render(h(Input, { "aria-label": "Search", size: "touch" }));
    const input = screen.getByLabelText("Search");
    expect(input.className).toContain("min-h-12");
    expect(input.className).toContain("text-base");
  });

  it("the default size keeps the admin text size", () => {
    render(h(Input, { "aria-label": "Dense" }));
    expect(screen.getByLabelText("Dense").className).toContain("text-sm");
  });
});

// Slice P, AC3: checkbox and switch toggle by click and keyboard and report their state.
describe("Checkbox and Switch", () => {
  it("checkbox toggles through its label and shows the indeterminate state", () => {
    const onChange = vi.fn();
    const { rerender } = render(h(Checkbox, { label: "Select all", onChange, indeterminate: true }));
    const box = screen.getByLabelText("Select all") as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    fireEvent.click(screen.getByText("Select all"));
    expect(onChange).toHaveBeenCalledTimes(1);
    rerender(h(Checkbox, { label: "Select all", onChange, indeterminate: false }));
    expect(box.indeterminate).toBe(false);
  });

  it("keeps the dash when the parent ignores a click", () => {
    const onChange = vi.fn();
    render(h(Checkbox, { label: "Some", checked: false, indeterminate: true, onChange }));
    const box = screen.getByLabelText("Some") as HTMLInputElement;
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(box.indeterminate).toBe(true);
    expect(box.checked).toBe(false);
  });

  it("switch reports its state and toggles once per click, also through its label", () => {
    const onCheckedChange = vi.fn();
    render(h(Switch, { label: "Allow debt", checked: false, onCheckedChange }));
    const sw = screen.getByRole("switch", { name: "Allow debt" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByText("Allow debt"));
    expect(onCheckedChange).toHaveBeenCalledTimes(2);
  });

  it("a disabled switch does not toggle", () => {
    const onCheckedChange = vi.fn();
    render(h(Switch, { "aria-label": "Off", checked: true, onCheckedChange, disabled: true }));
    fireEvent.click(screen.getByRole("switch", { name: "Off" }));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
