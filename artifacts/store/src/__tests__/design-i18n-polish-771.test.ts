// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({
    locale: "az",
    t: (k: string) =>
      ({
        "Checkout.placeOrder": "Sifarişi rəsmiləşdir",
        "Checkout.stepCart": "Səbət",
        "Checkout.stepDetails": "Məlumatlar",
        "Checkout.stepDone": "Hazırdır",
      })[k] ?? k,
  }),
}));

vi.mock("@/components/ui/sticky-action-bar", () => ({
  StickyActionBar: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "sticky-action-bar" }, children),
}));

vi.mock("@/components/storefront/checkout/CheckoutSubmit", () => ({
  CheckoutSubmit: () => React.createElement("button", { type: "submit" }, "Sifarişi təsdiqlə"),
}));

import { applyFonts } from "@/lib/settings/theme-engine";
import { formatDeliveryEta } from "@/lib/delivery-eta";
import { formatReviewCount } from "@/components/storefront/product-detail/StarDisplay";
import { CheckoutPayBar } from "@/components/storefront/checkout/CheckoutPayBar";
import CheckoutSteps from "@/components/storefront/CheckoutSteps";
import az from "@/lib/i18n/messages/az";
import en from "@/lib/i18n/messages/en";
import ru from "@/lib/i18n/messages/ru";

function lookup(dict: object, key: string): string {
  let cur: unknown = dict;
  for (const p of key.split(".")) {
    if (!cur || typeof cur !== "object") return key;
    cur = Reflect.get(cur, p);
  }
  return typeof cur === "string" ? cur : key;
}

describe("#771 Design & i18n polish", () => {
  beforeEach(() => {
    document.documentElement.style.removeProperty("--app-font-sans");
    document.documentElement.style.removeProperty("--app-font-serif");
    document.body.className = "";
  });

  afterEach(() => {
    cleanup();
    document.body.className = "";
  });

  it("maps legacy Inter font to Geologica when theme-d is active", () => {
    document.body.classList.add("theme-d");
    applyFonts({ heading: "Inter", body: "Inter" });
    expect(document.documentElement.style.getPropertyValue("--app-font-sans")).toBe('"Geologica", sans-serif');
    expect(document.documentElement.style.getPropertyValue("--app-font-serif")).toBe('"Geologica", serif');
  });

  it("keeps explicit non-Inter font selections on theme-d and leaves Inter untouched off theme-d", () => {
    document.body.classList.add("theme-d");
    applyFonts({ heading: "Playfair Display", body: "Roboto" });
    expect(document.documentElement.style.getPropertyValue("--app-font-sans")).toBe('"Roboto", sans-serif');
    expect(document.documentElement.style.getPropertyValue("--app-font-serif")).toBe('"Playfair Display", serif');

    document.body.classList.remove("theme-d");
    applyFonts({ heading: "Playfair Display", body: "Inter" });
    expect(document.documentElement.style.getPropertyValue("--app-font-sans")).toBe('"Inter", sans-serif');
  });

  it("formats singular and plural delivery ETAs and review counts by locale", () => {
    const tEn = (k: string) => lookup(en, k);
    const tAz = (k: string) => lookup(az, k);
    const tRu = (k: string) => lookup(ru, k);

    expect(formatDeliveryEta(1, 1, "en", tEn)).toBe("1 day");
    expect(formatDeliveryEta(2, 2, "en", tEn)).toBe("2 days");
    expect(formatDeliveryEta(1, 3, "en", tEn)).toBe("1-3 days");
    expect(formatDeliveryEta(1, 1, "az", tAz)).toBe("1 gün");

    expect(formatReviewCount("en", 1, tEn)).toBe("1 review");
    expect(formatReviewCount("en", 2, tEn)).toBe("2 reviews");
    expect(formatReviewCount("ru", 1, tRu)).toBe("1 отзыв");
    expect(formatReviewCount("ru", 2, tRu)).toBe("2 отзыва");
    expect(formatReviewCount("ru", 5, tRu)).toBe("5 отзывов");
    expect(formatReviewCount("az", 1, tAz)).toBe("1 rəy");
  });

  it("does not truncate the mobile checkout sticky bar note or hide step 3 label", () => {
    const note = "Ödəniş çatdırılmada, nağd və ya kartla";
    render(
      React.createElement(CheckoutPayBar, {
        totalLabel: "Cəmi",
        totalAmount: 45,
        note,
        submitting: false,
        disabled: false,
        label: "Sifarişi təsdiqlə",
        submittingLabel: "Göndərilir...",
      }),
    );
    const noteEl = screen.getByText(note);
    expect(noteEl.className).not.toContain("truncate");
    expect(screen.getByText("Cəmi")).toBeTruthy();

    cleanup();
    render(React.createElement(CheckoutSteps, { current: 2 }));
    const step3 = screen.getByText("Hazırdır");
    expect(step3.className).not.toContain("sr-only");
  });
});
