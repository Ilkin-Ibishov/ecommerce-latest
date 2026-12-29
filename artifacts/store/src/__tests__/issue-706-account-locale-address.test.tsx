// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { publicUserEmail } from "@/lib/account-display";
import { formatSavedAddressCard } from "@/lib/address-details";
import { LocaleSwitcher } from "@/components/storefront/LocaleSwitcher";
import { AccountMenu } from "@/components/storefront/header/AccountMenu";
import { SavedAddressPicker } from "@/components/delivery/SavedAddressPicker";
import type { SavedAddress } from "@/lib/hooks/useAddressBook";
import { AddressBook } from "@/components/storefront/profile/AddressBook";
import ProfilePage from "@/pages/storefront/ProfilePage";

const mockAuth = vi.hoisted(() => ({
  user: null as { id: string; phone?: string | null; email?: string | null } | null,
  authKnown: true,
  signOut: vi.fn(),
}));
const mockProfile = vi.hoisted(() => ({
  profile: null as { full_name: string | null; phone: string | null; default_address: string | null } | null,
  loading: false,
  saving: false,
  updateProfile: vi.fn(),
  refetch: vi.fn(),
}));
const mockAddressBook = vi.hoisted(() => ({
  addresses: [] as SavedAddress[],
  loading: false,
  loadedOnce: true,
  loadFailed: false,
  refresh: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  makeDefault: vi.fn(),
}));

vi.mock("@/lib/auth/storefront-auth", () => ({ useStorefrontAuth: () => mockAuth }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => mockProfile }));
vi.mock("@/lib/hooks/useAddressBook", () => ({ useAddressBook: () => mockAddressBook }));
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => ({ cities: [] }) }));
vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn(async () => ({ ok: true, json: async () => [] })) }));
vi.mock("@/lib/usePageTitle", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/lib/hooks/useDelayedFlag", () => ({ useDelayedFlag: (v: boolean) => v }));

beforeEach(() => {
  mockAuth.user = null;
  mockAuth.authKnown = true;
  mockProfile.profile = null;
  mockProfile.loading = false;
  mockAddressBook.addresses = [];
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

afterEach(() => cleanup());

function wrap(locale: "az" | "ru" | "en", ui: React.ReactNode) {
  const { hook } = memoryLocation({ path: `/${locale}/profile` });
  return render(
    <WouterRouter hook={hook}>
      <I18nProvider locale={locale}>{ui}</I18nProvider>
    </WouterRouter>,
  );
}

const savedAddr = (over: Partial<SavedAddress>): SavedAddress => ({
  id: "a1",
  label: null,
  city: "Bakı",
  address_line: "Nizami 3",
  is_default: false,
  last_used_at: "2026-12-19T10:00:00Z",
  building: null,
  entrance: null,
  floor: null,
  apartment: null,
  landmark: null,
  ...over,
});

describe("gh-706: Never show @phoneauth.internal email", () => {
  it("filters out internal phone-auth addresses and preserves real emails", () => {
    expect(publicUserEmail("994501234567.store-1@phoneauth.internal")).toBeNull();
    expect(publicUserEmail("994501234567.store-1@PHONEAUTH.INTERNAL")).toBeNull();
    expect(publicUserEmail("  ")).toBeNull();
    expect(publicUserEmail("buyer@example.com")).toBe("buyer@example.com");
  });

  it("AccountMenu hides @phoneauth.internal and shows phone when available", () => {
    const view = wrap(
      "az",
      <AccountMenu
        locale="az"
        user={{ phone: null, email: "994501234567.s1@phoneauth.internal" }}
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hesab" }));
    expect(screen.queryByText(/phoneauth\.internal/i)).toBeNull();
    expect(screen.getByText("Hesab")).toBeTruthy();

    const { hook } = memoryLocation({ path: "/az/profile" });
    view.rerender(
      <WouterRouter hook={hook}>
        <I18nProvider locale="az">
          <AccountMenu
            locale="az"
            user={{ phone: "+994501234567", email: "994501234567.s1@phoneauth.internal" }}
            onSignIn={vi.fn()}
            onSignOut={vi.fn()}
          />
        </I18nProvider>
      </WouterRouter>,
    );
    expect(screen.getByText("+994501234567")).toBeTruthy();
  });

  it("ProfilePage shows skeleton instead of @phoneauth.internal while loading, then renders full name", async () => {
    mockAuth.user = { id: "u1", phone: null, email: "994501234567.s1@phoneauth.internal" };
    mockProfile.loading = true;
    mockProfile.profile = null;
    const view = wrap("az", <ProfilePage locale="az" />);
    await act(async () => {});
    expect(view.container.textContent).not.toContain("phoneauth.internal");
    expect(view.container.textContent).not.toContain("Salam,");

    mockProfile.loading = false;
    mockProfile.profile = { full_name: "Aysel", phone: "+994501234567", default_address: null };
    const { hook } = memoryLocation({ path: "/az/profile" });
    view.rerender(
      <WouterRouter hook={hook}>
        <I18nProvider locale="az">
          <ProfilePage locale="az" />
        </I18nProvider>
      </WouterRouter>,
    );
    await act(async () => {});
    expect(screen.getByText("Salam, Aysel")).toBeTruthy();
  });
});

describe("gh-706: Localized language switcher aria-labels", () => {
  it.each<[("az" | "en" | "ru"), string]>([
    ["az", "RU dilinə keç"],
    ["en", "Switch to RU"],
    ["ru", "Переключить на RU"],
  ])("localizes aria-labels in %s for both pills and compact variants", (locale, expectedRu) => {
    const view = wrap(locale, <LocaleSwitcher currentLocale={locale} variant="pills" />);
    expect(view.getByRole("button", { name: expectedRu })).toBeTruthy();
    cleanup();

    const compact = wrap(locale, <LocaleSwitcher currentLocale={locale} variant="compact" />);
    fireEvent.click(compact.container.querySelector("button[aria-expanded]")!);
    expect(compact.getByRole("button", { name: expectedRu })).toBeTruthy();
  });
});

describe("gh-706: Saved address card empty label avoids duplicate city", () => {
  it("formats labeled, unlabeled-with-city, and unlabeled-without-city addresses cleanly", () => {
    expect(formatSavedAddressCard({ label: "Ev", city: "Bakı", address_line: "Nizami 3" }, "Ünvan"))
      .toEqual({ title: "Ev", subtitle: "Bakı, Nizami 3" });
    expect(formatSavedAddressCard({ label: null, city: "Bakı", address_line: "Nizami 3" }, "Ünvan"))
      .toEqual({ title: "Bakı", subtitle: "Nizami 3" });
    expect(formatSavedAddressCard({ label: "   ", city: "Bakı", address_line: "Nizami 3" }, "Ünvan"))
      .toEqual({ title: "Bakı", subtitle: "Nizami 3" });
    expect(formatSavedAddressCard({ label: "", city: null, address_line: "Nizami 3" }, "Ünvan"))
      .toEqual({ title: "Ünvan", subtitle: "Nizami 3" });
  });

  it("renders city only once in AddressBook and SavedAddressPicker when label is empty", () => {
    const unlabeled = savedAddr({ id: "a1", label: "", city: "Bakı", address_line: "Nizami 3" });
    mockAddressBook.addresses = [unlabeled];
    wrap("az", <AddressBook />);
    expect(screen.getAllByText(/Bakı/)).toHaveLength(1);
    expect(screen.getByText("Nizami 3")).toBeTruthy();
    cleanup();

    wrap("az", <SavedAddressPicker addresses={[unlabeled]} value="a1" onChange={vi.fn()} />);
    expect(screen.getAllByText(/Bakı/)).toHaveLength(1);
    expect(screen.getByText("Nizami 3")).toBeTruthy();
  });
});
