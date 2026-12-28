// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

import { VariantLifecycleButtons } from "@/components/admin/product-variants/VariantLifecycleButtons";

afterEach(() => cleanup());

describe("VariantLifecycleButtons (#754 Phase 4)", () => {
  it("shows Set default and Archive for active non-default variant", () => {
    const onSetDefault = vi.fn();
    const onArchive = vi.fn();
    render(
      <VariantLifecycleButtons
        isDefault={false}
        isArchived={false}
        busy={false}
        onSetDefault={onSetDefault}
        onArchive={onArchive}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Admin.Variants.setDefault" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Variants.archive" }));
    expect(onSetDefault).toHaveBeenCalledOnce();
    expect(onArchive).toHaveBeenCalledOnce();
  });

  it("hides Set default and Archive for the default variant", () => {
    render(
      <VariantLifecycleButtons
        isDefault={true}
        isArchived={false}
        busy={false}
        onSetDefault={vi.fn()}
        onArchive={vi.fn()}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows Restore only for an archived variant", () => {
    const onRestore = vi.fn();
    render(
      <VariantLifecycleButtons
        isDefault={false}
        isArchived={true}
        busy={false}
        onSetDefault={vi.fn()}
        onArchive={vi.fn()}
        onRestore={onRestore}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Admin.Variants.restore" }));
    expect(onRestore).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Admin.Variants.archive" })).toBeNull();
  });
});
