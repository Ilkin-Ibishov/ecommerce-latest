// @vitest-environment jsdom
/**
 * Round E (CAT-021, ORD-019, STK-019, CNT-017, SHL-015): strings that used to be hard-coded in
 * the admin UI now come from the locale dictionaries.
 *
 * Three kinds of check per task group:
 *  - source: the old literal is gone from the listed files and the new `t("...")` keys resolve
 *    in az, ru and en (and ru is really Russian, not a copy of en);
 *  - render: small components show the dictionary text of the active locale;
 *  - logic: validateSettings and getDateRange return keys the UI can translate.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, cleanup, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import messages from "@/lib/i18n/messages";
import { I18nProvider } from "@/lib/i18n/context";
import { validateSettings } from "@/pages/admin/settings/validate-settings";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";
import { getDateRange } from "@/lib/dashboard-date-range";
import { KpiCard } from "@/components/admin/dashboard/KpiCard";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Pagination } from "@/components/admin/Pagination";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { ImagePasteTab } from "@/components/admin/ImagePasteTab";
import { PickupPanel } from "@/components/admin/counter/PickupPanel";
import { StocktakeTypoModal } from "@/components/admin/StocktakeTypoModal";
import { StocktakeRecentLines } from "@/components/admin/StocktakeRecentLines";

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: vi.fn(), adminJson: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));

const read = (rel: string) => readFileSync(path.resolve(import.meta.dirname, "..", rel), "utf8");
const dict = (lang: "az" | "ru" | "en", key: string): string | undefined =>
  key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages[lang]) as string | undefined;

/** Literals each file used to hard-code; none may remain as source text. */
const GROUPS: Record<string, { files: string[]; gone: string[] }> = {
  "CAT-021": {
    files: [
      "components/admin/ProductImagePanel.tsx", "components/admin/ImageGrid.tsx", "components/admin/ImageSearchTab.tsx",
      "components/admin/ImagePasteTab.tsx", "components/admin/ImageUploadTab.tsx", "components/admin/ImageBarcodeTab.tsx",
      "components/admin/ProductVariantManager.tsx", "components/admin/VariantMovementHistoryModal.tsx",
      "components/admin/StockCell.tsx", "components/admin/PriceCell.tsx", "pages/admin/BundlesPage.tsx",
      "pages/admin/InventoryPage.tsx",
    ],
    gone: [
      "Product Images", "Loading images...", "Delete Image", "Search for product images", "Paste image URL", "Accepted formats",
      "Enter EAN/UPC barcode", "Product Variants & Stock", "Add Variant", "Create Variant", "Stock Movement Ledger",
      "Click to edit price", "Modifies physical on-hand", "Yeni dəst", "Yadda saxla", "Deaktiv et", "Deposits &amp; Holds",
      "Physical Stocktake", "Promises Exceed Stock",
    ],
  },
  "ORD-019": {
    files: [
      "pages/admin/ReservationsPage.tsx", "components/admin/AgedReservationsList.tsx", "components/admin/CreateDepositModal.tsx",
      "components/admin/counter/PickupPanel.tsx", "components/admin/counter/VariantPicker.tsx", "pages/admin/CounterReceiptPage.tsx",
      "pages/admin/OrderDetailPage.tsx",
    ],
    gone: [
      "Deposits & Customer Holds", "Owner's Aged", "New Counter Deposit", "Record Partial Payment", "Release Hold",
      "Depozitli malın təhvili", "Hansı variant?", "Nağd", "CƏMİ", "Çap et", '"az-AZ"', '"unknown"', '?? "Product"',
    ],
  },
  "STK-019": {
    files: [
      "pages/admin/StocktakeCountPage.tsx", "pages/admin/StocktakeVariancePage.tsx", "components/admin/NewStocktakeModal.tsx",
      "components/admin/StocktakeRecentLines.tsx", "components/admin/StocktakeTypoModal.tsx", "components/admin/StocktakeResolutionCard.tsx",
      "pages/admin/StocktakesPage.tsx", "pages/admin/ReceiptsPage.tsx", "components/admin/ReceiptLinesTable.tsx",
      "components/admin/ReceiptScannerBar.tsx", "components/admin/NewReceiptModal.tsx", "components/admin/SupplierModal.tsx",
      "pages/admin/MarginReportPage.tsx",
    ],
    gone: [
      "Loading counter", "Scan barcode or type SKU", "Save Count", "Your Recent Counts", "Shelf A", "Loading variance review",
      "Post Stocktake\"", "Multi-Counter Duplicate Scans", "Fix Mistyped Count", "Stocktake Title *", "Start Counting",
      "Start your first count", "Missing cost", "Please select a supplier", "Failed to create receipt", "Supplier name is required",
      "name: c.slug",
    ],
  },
  "CNT-017": {
    files: [
      "pages/admin/settings/IdentityContactTab.tsx", "pages/admin/settings/TypographyTab.tsx", "pages/admin/settings/validate-settings.ts",
      "components/admin/page-editor/EditorToolbar.tsx", "pages/admin/PagesPage.tsx", "pages/admin/CommentsPage.tsx",
      "components/admin/ConfirmDialog.tsx", "components/admin/LocaleSwitcher.tsx", "components/admin/Pagination.tsx",
    ],
    gone: [
      '"Contact Information"', '"Social Links"', '"Working Hours"', '"Heading Font"', '"Body Font"', "Must be at least", "Enter URL:",
      "Enter alt text:", "Toggle published for", '"Error"', '"az", "title"', 'confirmLabel = "Confirm"', 'cancelLabel = "Cancel"',
      "Language selection", "Switch to", "Next page", "Previous page",
    ],
  },
  "SHL-015": {
    files: [
      "lib/dashboard-date-range.ts", "components/admin/dashboard/KpiCard.tsx", "pages/admin/DashboardPage.tsx", "pages/admin/AdminSetupPage.tsx",
    ],
    gone: ['"Last 7 days"', '"Last 30 days"', '"This month"', "vs prior period", '"Revenue"]', 'replace(/_/g, " ")}</span>', "toLocaleDateString()"],
  },
};

describe("Round E: hard-coded admin strings are gone from the source", () => {
  for (const [task, { files, gone }] of Object.entries(GROUPS)) {
    it(`${task}: no old literal remains in its files`, () => {
      const text = files.map((f) => `\n/*${f}*/\n${read(f)}`).join("");
      for (const literal of gone) {
        // Doc comments may mention a literal; only code lines count.
        const code = text.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*")).join("\n");
        expect(code, `${task}: "${literal}" is still hard-coded`).not.toContain(literal);
      }
    });

    it(`${task}: every t("Admin.*") key those files use exists in az, ru and en`, () => {
      const keys = new Set<string>();
      for (const f of files) for (const m of read(f).matchAll(/\bt\(\s*"(Admin\.[A-Za-z0-9_.]+)"/g)) keys.add(m[1]);
      expect(keys.size).toBeGreaterThan(0);
      for (const key of keys) {
        for (const lang of ["az", "ru", "en"] as const) {
          expect(typeof dict(lang, key), `${lang}:${key}`).toBe("string");
        }
      }
    });
  }

  it("new Round E namespaces are really translated (ru differs from en unless it is an international token)", () => {
    const namespaces = ["ProductImages", "Variants", "StockReasons", "StockCell", "Bundles", "Reservations"];
    for (const ns of namespaces) {
      const en = (messages.en as unknown as { Admin: Record<string, Record<string, string>> }).Admin[ns];
      const ru = (messages.ru as unknown as { Admin: Record<string, Record<string, string>> }).Admin[ns];
      const az = (messages.az as unknown as { Admin: Record<string, Record<string, string>> }).Admin[ns];
      for (const k of Object.keys(en)) {
        if (en[k].length > 8 && !/^[A-Z0-9 /().{}-]+$/.test(en[k]) && k !== "historyLabel") {
          expect(ru[k], `ru ${ns}.${k}`).not.toBe(en[k]);
          expect(az[k], `az ${ns}.${k}`).not.toBe(en[k]);
        }
      }
    }
  });
});

afterEach(cleanup);
const inLocale = (locale: string, node: React.ReactElement) =>
  render(React.createElement(WouterRouter, { hook: memoryLocation({ path: "/" }).hook }, React.createElement(I18nProvider, { locale }, node)));

describe("Round E: components render the active locale's dictionary text", () => {
  it("SHL-015: KpiCard shows the translated 'vs prior period'", () => {
    inLocale("ru", React.createElement(KpiCard, { label: "x", value: 1, accent: "", pct: 5 }));
    expect(screen.getByText(dict("ru", "Admin.Dashboard.vsPrior")!)).toBeTruthy();
    expect(dict("ru", "Admin.Dashboard.vsPrior")).not.toBe("vs prior period");
  });

  it("SHL-015: getDateRange returns locale keys that exist in all locales", () => {
    for (const preset of ["7d", "30d", "90d", "thisMonth"] as const) {
      const { labelKey } = getDateRange(preset, new Date(2026, 5, 15));
      for (const lang of ["az", "ru", "en"] as const) expect(typeof dict(lang, labelKey)).toBe("string");
    }
    expect(dict("en", getDateRange("7d").labelKey)).toBe("Last 7 days"); // the E2E spec asserts this text
  });

  it("CNT-017: ConfirmDialog default buttons follow the locale", () => {
    inLocale("ru", React.createElement(ConfirmDialog, { open: true, title: "T", message: "M", onConfirm: () => {}, onCancel: () => {} }));
    expect(screen.getByRole("button", { name: dict("ru", "Admin.Common.cancel")! })).toBeTruthy();
    expect(screen.getByRole("button", { name: dict("ru", "Admin.Common.confirm")! })).toBeTruthy();
  });

  it("CNT-017: Pagination and LocaleSwitcher aria-labels follow the locale", () => {
    inLocale("az", React.createElement(Pagination, { page: 2, totalPages: 3, buildHref: (p: number) => `/?page=${p}` }));
    expect(screen.getByRole("navigation", { name: dict("az", "Admin.Common.paginationAria")! })).toBeTruthy();
    expect(screen.getByLabelText(dict("az", "Admin.Common.prevPageAria")!)).toBeTruthy();
    cleanup();
    inLocale("ru", React.createElement(LocaleSwitcher, { current: "ru", onChange: () => {} }));
    expect(screen.getByRole("group", { name: dict("ru", "Admin.Common.languageSelection")! })).toBeTruthy();
  });

  it("CNT-017: validateSettings returns keys, and translated sentences when given t", () => {
    const long = { ...DEFAULT_SETTINGS, store_name: { az: "x".repeat(101), ru: "", en: "" } };
    expect(validateSettings(long).store_name_az).toBe("Admin.Settings.v_storeName");
    const t = (key: string) => dict("az", key) ?? key;
    expect(validateSettings(long, undefined, { t }).store_name_az).toBe("Mağaza adı (AZ) 100 simvoldan çox olmamalıdır");
  });

  it("CAT-021: ImagePasteTab placeholder and button come from the dictionary (az)", () => {
    inLocale("az", React.createElement(ImagePasteTab, { productId: "p1", existingUrls: [], remainingSlots: 3, onImageAdded: () => {} }));
    expect(screen.getByPlaceholderText(dict("az", "Admin.ProductImages.pastePlaceholder")!)).toBeTruthy();
    expect(screen.getByRole("button", { name: dict("az", "Admin.ProductImages.addImage")! })).toBeTruthy();
  });

  it("ORD-019: PickupPanel (was hard-coded Azerbaijani) is Russian in ru", () => {
    inLocale("ru", React.createElement(PickupPanel));
    expect(screen.getByText(dict("ru", "Admin.Counter.pickupTitle")!)).toBeTruthy();
    expect(screen.getByPlaceholderText(dict("ru", "Admin.Counter.pickupPlaceholder")!)).toBeTruthy();
    expect(screen.queryByText("Depozitli malın təhvili")).toBeNull();
  });

  it("STK-019: typo modal and recent lines render Russian text in ru", () => {
    inLocale("ru", React.createElement(StocktakeTypoModal, { open: true, editQty: "1", onQtyChange: () => {}, onCancel: () => {}, onSave: () => {} }));
    expect(screen.getByText(dict("ru", "Admin.Stocktakes.typoTitle")!)).toBeTruthy();
    cleanup();
    inLocale("ru", React.createElement(StocktakeRecentLines, { lines: [], onFixTypo: () => {}, onRecount: () => {} }));
    expect(screen.getByText(dict("ru", "Admin.Stocktakes.noItemsCounted")!)).toBeTruthy();
  });

  it("STK-019: a stored neutral location code is shown through its translated label", () => {
    const line = { id: "l1", counter_id: "u", sku: "S1", product_title: "Mug", location_note: "store_room", counted_quantity: 2 };
    inLocale("ru", React.createElement(StocktakeRecentLines, { lines: [line], onFixTypo: () => {}, onRecount: () => {} }));
    expect(screen.getByText(dict("ru", "Admin.Stocktakes.loc_store_room")!)).toBeTruthy();
  });
});
