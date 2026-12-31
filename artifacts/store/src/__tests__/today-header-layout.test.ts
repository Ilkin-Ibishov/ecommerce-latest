// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { render, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { TodayHeader } from "@/pages/admin/dashboard/TodayHeader";

// No JSX: this glob only picks up .test.ts files.
afterEach(() => cleanup());

describe("TodayHeader on a phone", () => {
  it("hides the whole actions box below 768 px, so no empty box adds a gap under the date line", () => {
    const { hook } = memoryLocation({ path: "/admin" });
    const { container } = render(
      createElement(I18nProvider, {
        locale: "en",
        includeAdmin: true,
        children: createElement(Router, { hook, children: createElement(TodayHeader, { waiting: 2, loading: false }) }),
      }),
    );
    const header = container.querySelector("header")!;
    const actionsBox = header.lastElementChild!;
    expect(actionsBox.querySelector('a[href="/admin/counter"]')).not.toBeNull();
    expect(actionsBox.className).toContain("max-md:hidden");
  });
});
