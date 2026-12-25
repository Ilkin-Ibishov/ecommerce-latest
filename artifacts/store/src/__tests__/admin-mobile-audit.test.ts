// @vitest-environment jsdom
// Phone audit of the admin (22 Dec 2026): the behaviour behind the fixes. Widths and clipping need a real browser;
// jsdom has no layout, so these tests hold what the layout rests on (labels, focus, scroll calls, class contracts).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LookupBox } from "@/components/admin/counter/LookupBox";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { SettingsShell } from "@/pages/admin/settings/SettingsShell";
import TillSettingsSection from "@/pages/admin/settings/TillSettingsSection";
import { TodayQueue } from "@/pages/admin/dashboard/TodayQueue";
import { buildQueue } from "@/pages/admin/dashboard/queue-items";
import { useRevealOnOpen } from "@/lib/hooks/useRevealOnOpen";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), adminJson: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch, adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => {
  const t = (k: string) => k;
  return { useI18n: () => ({ t, locale: "az" }) };
});
vi.mock("wouter", () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => React.createElement("a", { href, ...rest }, children),
  useLocation: () => ["/admin", vi.fn()],
  useSearch: () => "",
}));

const h = React.createElement;
const pointer = (coarse: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: coarse && query === "(pointer: coarse)", addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 5)); });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("till: the scan box does not pull the page back to the top", () => {
  const open = () => {
    render(h("div", null, h(LookupBox, { onResults: vi.fn() }), h("button", { type: "button" }, "Borc")));
    return { box: screen.getByRole("textbox") as HTMLInputElement, button: screen.getByRole("button", { name: "Borc" }) };
  };

  it("phone: a tap on a payment button leaves the focus there", async () => {
    pointer(true);
    const { box, button } = open();
    box.focus();
    button.focus();
    await settle();
    expect(document.activeElement).toBe(button);
  });

  it("phone: the first key of a scanner puts the box in focus, but not from another field", async () => {
    pointer(true);
    const { box, button } = open();
    button.focus();
    fireEvent.keyDown(button, { key: "Enter" });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: "4" });
    expect(document.activeElement).toBe(box);

    const phone = document.body.appendChild(document.createElement("input"));
    phone.focus();
    fireEvent.keyDown(phone, { key: "4" });
    expect(document.activeElement).toBe(phone);
    phone.remove();
  });

  it("mouse: the box takes the focus back without scrolling", async () => {
    const { box, button } = open();
    box.focus();
    const focus = vi.spyOn(box, "focus");
    button.focus();
    await settle();
    expect(document.activeElement).toBe(box);
    expect(focus.mock.calls.every(([options]) => options?.preventScroll === true)).toBe(true);
    expect(focus).toHaveBeenCalled();
  });
});

describe("tables that become cards on a phone", () => {
  it("old reservations: every value has its label and the release button is in the card", async () => {
    mocks.adminFetch.mockResolvedValue(new Response(JSON.stringify([{
      id: "r1", reservation_number: "R-1", customer_name: "Aynur", customer_phone: "+994500000000", agreed_price: 10, paid_amount: 5,
      quantity: 1, status: "active", effective_status: "active", created_at: "2026-01-01T00:00:00Z", days_old: 40,
    }])));
    render(h(AgedReservationsList, { canRelease: true }));
    const release = await screen.findByRole("button", { name: "Admin.Reservations.release" });
    const cells = [...release.closest("tr")!.querySelectorAll("td")];
    expect(release.closest("table")!.classList.contains("admin-cards")).toBe(true);
    expect(cells.slice(0, -1).map((c) => c.getAttribute("data-label"))).toEqual(
      ["colHold", "colCustomer", "colItem", "colAgreed", "colPaid", "colEffective", "colAge"].map((k) => `Admin.Reservations.${k}`));
  });

  it("a switch keeps its shape: the 40 px button rule leaves it out", () => {
    const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");
    expect(css).toContain('#admin-main :is(button:not([role="switch"]), select');
    expect(css).toContain('.admin-cards td :is(button:not([role="switch"]), select)');
  });
});

describe("today: the amount is never cut by a long name", () => {
  it("shows the amount apart from the title that may be shortened", () => {
    const order = { id: "48b0dc0f-aaaa", status: "pending", customer_name: "MR.IBRAHIM SHALİKOV", customer_phone: "+99450", total_azn: 225 };
    const items = buildQueue((k) => k, { pendingCurrent: 1 } as never, [order as never], null, []);
    expect(items[0]).toMatchObject({ title: "#48B0DC0F · MR.IBRAHIM SHALİKOV", amount: "225.00 AZN" });
    render(h(TodayQueue, { items, loading: false, signalsFailed: false }));
    expect(screen.getByText("225.00 AZN").className).toContain("shrink-0");
    expect(screen.getByText(items[0].title).className).toContain("truncate");
  });
});

describe("settings: the till form says when it is not saved", () => {
  const stored = {
    discount_limit_pct: 10, allow_above_list: false, above_list_max_pct: null, debt_default_limit: 100, debt_overdue_days: 30,
    debt_cap_enabled: false, debt_cap_amount: 1000, card_to_card_label: null, courier_debt_limit: 200, allow_zero_price_sale: false,
  };

  it("reports an edit, shows it as unsaved, and is clean again after saving", async () => {
    mocks.adminJson.mockResolvedValueOnce(stored).mockResolvedValueOnce({ ...stored, debt_overdue_days: 45 });
    const onDirtyChange = vi.fn();
    render(h(TillSettingsSection, { onDirtyChange }));
    const days = await screen.findByLabelText("Admin.Counter.setOverdueDays");
    expect(screen.queryByText("Admin.StockUi.common.unsaved")).toBeNull();

    fireEvent.change(days, { target: { value: "45" } });
    expect(screen.getByText("Admin.StockUi.common.unsaved")).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Admin.Counter.tillSettingsSave" }));
    await waitFor(() => expect(screen.getByText("Admin.Counter.tillSettingsSaved")).toBeTruthy());
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("a section that saves itself has no page bar claiming that all is saved", () => {
    const shell = (selfSaving: boolean, dirty: boolean) => h(SettingsShell<"till">, {
      sections: [{ value: "till", label: "Kassa", hint: "Kassa" }], active: "till", onSelect: vi.fn(), dirty, saving: false, onSave: vi.fn(),
      successMsg: "", errorMsg: "", selfSaving, children: null, containerRef: { current: null },
    });
    const { rerender } = render(shell(true, false));
    expect(screen.queryByText("Admin.StockUi.common.allSaved")).toBeNull();
    rerender(shell(true, true));
    expect(screen.getByText("Admin.StockUi.common.unsaved")).toBeTruthy();
    rerender(shell(false, false));
    expect(screen.getByText("Admin.StockUi.common.allSaved")).toBeTruthy();
  });
});

describe("a form that opens above a long list", () => {
  it("is scrolled into view", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    function Probe() {
      const [open, setOpen] = React.useState(false);
      const { ref, reveal } = useRevealOnOpen<HTMLDivElement>();
      return h("div", null, open && h("div", { ref }, "form"), h("button", { type: "button", onClick: () => { setOpen(true); reveal(); } }, "edit"));
    }
    render(h(Probe));
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" }));
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });
});
