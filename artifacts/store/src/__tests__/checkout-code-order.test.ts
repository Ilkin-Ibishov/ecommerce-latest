// @vitest-environment jsdom
// #588: a customer who is not signed in confirms the number with a WhatsApp code, and that places the order.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor, act } from "@testing-library/react";

const PHONE = "+994501234567";
const m = vi.hoisted(() => {
  const auth = {
    token: null as string | null,
    listeners: new Set<(event: string, session: unknown) => void>(),
  };
  return {
    auth,
    updateProfile: vi.fn(async () => true),
    cart: {
      items: [{ product_id: "prod-1", slug: "p", title: "Vase", price: 50, image: null, quantity: 1 }],
      subtotal: 50, sessionId: "sess_1", removeItem: vi.fn(), clearCart: vi.fn(), updateQty: vi.fn(), setPrice: vi.fn(),
    },
    settings: { settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null, contact: { phone: "+994 12 555 44 33" } }, refreshSettings: vi.fn() },
    delivery: { cities: [], hasMethods: false, methods: [] as unknown[], loading: false, failed: false },
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: auth.token ? { id: "u-1" } : null } }),
        getSession: async () => ({ data: { session: auth.token ? { access_token: auth.token } : null } }),
        setSession: async ({ access_token }: { access_token: string }) => {
          auth.token = access_token;
          auth.listeners.forEach((fn) => fn("SIGNED_IN", { access_token, user: { id: "u-1" } }));
          return { data: {}, error: null };
        },
        onAuthStateChange: (fn: (event: string, session: unknown) => void) => {
          auth.listeners.add(fn);
          return { data: { subscription: { unsubscribe: () => auth.listeners.delete(fn) } } };
        },
      },
    },
  };
});

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/cart/context", () => ({ useCart: () => m.cart }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => m.settings }));
vi.mock("@/lib/delivery", () => ({ useDeliveryOptions: () => m.delivery, feeOf: () => ({ fee: 5, remaining: null }) }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => ({ profile: null, updateProfile: m.updateProfile }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => m.supabase }));
vi.mock("@/hooks/use-toast", () => ({ toastCouponApplied: vi.fn(), toast: vi.fn() }));

import CheckoutPage from "@/pages/storefront/CheckoutPage";

type Answer = { status?: number; body: unknown };
let answers: Record<string, Answer | (() => Answer)>;
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const path = String(url).replace(/^.*\/api/, "");
  const found = answers[path];
  const { status = 200, body } = (typeof found === "function" ? found() : found) ?? { body: {} };
  return { ok: status < 400, status, json: async () => body };
});
const calls = (path: string) => fetchMock.mock.calls.filter(([u]) => String(u).endsWith(path));
const bodyOf = (path: string, n = 0) => JSON.parse(String(calls(path)[n]?.[1]?.body)) as Record<string, unknown>;

beforeEach(() => {
  m.auth.token = null;
  m.auth.listeners.clear();
  m.delivery.hasMethods = false;
  m.delivery.methods = [];
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockClear();
  m.updateProfile.mockClear();
  m.cart.clearCart.mockClear();
  answers = {
    "/products/prices": { body: { "prod-1": { price: 50, available: 10 } } },
    "/auth/otp/request": { body: { success: true } },
    "/auth/otp/verify": { body: { success: true, isNew: true, access_token: "tok", refresh_token: "ref" } },
    "/auth/password/login": { body: { success: true, isNew: false, access_token: "tok", refresh_token: "ref" } },
    "/profile/addresses": { body: [] },
    "/cart/merge": { body: { merged: 0 } },
    "/orders": { status: 201, body: { success: true, orderId: "11111111-1111-4111-8111-111111111111", total: 50, delivery_fee: null, customer_phone: PHONE } },
  };
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const type = (selector: string, value: string) => fireEvent.change(document.querySelector(selector)!, { target: { value } });
const pressOrder = () => fireEvent.submit(document.querySelector("#checkout-form")!);

async function openPage() {
  const view = render(React.createElement(CheckoutPage, { locale: "az" }));
  await screen.findByText("CheckoutCode.hint");
  return view;
}
async function openStep() {
  const view = await openPage();
  type("#checkout-name", " Aysel ");
  type("#checkout-phone", "050 123 45 67");
  type("#checkout-address", "Nizami 3");
  pressOrder();
  await screen.findByText("CheckoutCode.lead");
  return view;
}
const enterCode = (digits = "123456") => {
  fireEvent.change(screen.getByTestId("login-otp"), { target: { value: digits } });
  fireEvent.click(screen.getByText("CheckoutCode.submit"));
};

describe("checkout with a code (#588)", () => {
  it("sends the code to the number in the form and asks for no number or password", async () => {
    await openStep();
    expect(bodyOf("/auth/otp/request")).toEqual({ phone: PHONE });
    expect(screen.getByRole("dialog").querySelectorAll("input")).toHaveLength(1);
    expect(screen.queryByPlaceholderText("PasswordLogin.passwordPlaceholder")).toBeNull();
    expect(calls("/orders")).toHaveLength(0);
  });

  it("places exactly one order after the right code, with no second press", async () => {
    await openStep();
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect(bodyOf("/auth/otp/verify")).toEqual({ phone: PHONE, code: "123456" });
    expect(calls("/orders")).toHaveLength(1);
    const order = bodyOf("/orders");
    expect(order).toMatchObject({ customer_name: " Aysel ", delivery_address: "Nizami 3", save_address: true });
    expect("customer_phone" in order).toBe(false);
    expect(m.cart.clearCart).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("checkout_form_draft")).toBeNull();
    expect(sessionStorage.getItem("checkout_code_step")).toBeNull();
  });

  it("gives a new account the typed name and leaves the name of an existing one alone", async () => {
    await openStep();
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect(m.updateProfile).toHaveBeenCalledWith({ full_name: "Aysel" });
    cleanup();
    m.auth.token = null;
    m.updateProfile.mockClear();
    answers["/auth/otp/verify"] = { body: { success: true, isNew: false, access_token: "tok", refresh_token: "ref" } };
    await openStep();
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect(m.updateProfile).not.toHaveBeenCalled();
  });

  it("does not save the address when the customer unticks it before signing in", async () => {
    await openPage();
    fireEvent.click(screen.getByLabelText("AddressBook.saveThis"));
    type("#checkout-name", "Aysel");
    type("#checkout-phone", PHONE);
    type("#checkout-address", "Nizami 3");
    pressOrder();
    await screen.findByText("CheckoutCode.lead");
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect("save_address" in bodyOf("/orders")).toBe(false);
  });

  it("places the order with a password too", async () => {
    await openStep();
    fireEvent.click(screen.getByText("CheckoutCode.usePassword"));
    fireEvent.change(screen.getByPlaceholderText("PasswordLogin.passwordPlaceholder"), { target: { value: "gizli-soz-9" } });
    fireEvent.click(screen.getByText("CheckoutCode.submit"));
    await screen.findByText("Checkout.orderAccepted");
    expect(bodyOf("/auth/password/login")).toEqual({ phone: PHONE, password: "gizli-soz-9" });
    expect(calls("/orders")).toHaveLength(1);
  });

  it("asks a team member for the password when the code alone is refused", async () => {
    answers["/auth/otp/verify"] = { status: 400, body: { error: "password_required" } };
    await openStep();
    enterCode();
    expect((await screen.findByRole("alert")).textContent).toBe("CheckoutCode.passwordNeeded");
    expect(screen.getByPlaceholderText("PasswordLogin.passwordPlaceholder")).toBeTruthy();
    expect(calls("/orders")).toHaveLength(0);
  });

  it.each([
    ["invalid_code", "PasswordLogin.codeInvalid"],
    ["not_found_or_expired", "PasswordLogin.codeExpired"],
    ["max_attempts", "PasswordLogin.codeMaxAttempts"],
  ])("a refused code (%s) places no order and keeps the form", async (reason, key) => {
    answers["/auth/otp/verify"] = { status: 400, body: { error: "Verification failed", reason } };
    await openStep();
    enterCode();
    expect((await screen.findByRole("alert")).textContent).toBe(key);
    expect(calls("/orders")).toHaveLength(0);
    expect(m.cart.clearCart).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>("#checkout-address")!.value).toBe("Nizami 3");
  });

  it("goes back to the form to change the number and sends the next code there", async () => {
    await openStep();
    fireEvent.click(screen.getByText("LoginModal.changePhone"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    type("#checkout-phone", "0551112233");
    pressOrder();
    await waitFor(() => expect(calls("/auth/otp/request")).toHaveLength(2));
    expect(bodyOf("/auth/otp/request", 1)).toEqual({ phone: "+994551112233" });
    await screen.findByText("CheckoutCode.lead");
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect(bodyOf("/auth/otp/verify")).toMatchObject({ phone: "+994551112233" });
  });

  it("uses the code already sent when the step is closed and opened again", async () => {
    await openStep();
    fireEvent.click(screen.getByText("Aria.close"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    pressOrder();
    await screen.findByText("CheckoutCode.lead");
    expect(calls("/auth/otp/request")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the code field when the server says a code went out less than a minute ago", async () => {
    answers["/auth/otp/request"] = { status: 429, body: { error: "Rate limit exceeded", reason: "cooldown" } };
    await openStep();
    expect(screen.getByTestId("login-otp")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the customer signed in and the cart full when the order is refused after a right code", async () => {
    answers["/orders"] = { status: 429, body: { error: "too_many_pending_orders" } };
    await openStep();
    enterCode();
    expect((await screen.findByRole("alert")).textContent).toBe("Checkout.tooManyPendingOrders");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.auth.token).toBe("tok");
    expect(m.cart.clearCart).not.toHaveBeenCalled();
    answers["/orders"] = { status: 201, body: { orderId: "11111111-1111-4111-8111-111111111111", total: 50 } };
    pressOrder();
    await screen.findByText("Checkout.orderAccepted");
    expect(calls("/auth/otp/request")).toHaveLength(1);
  });

  it("comes back with the whole form and the open step after the phone reloads the page", async () => {
    m.delivery.hasMethods = true;
    m.delivery.methods = [{ id: "met-1", name: "Kuryer", price: 5, free_over: null, eta_min_days: 1, eta_max_days: 2, reach_all: true, is_pickup: false, cities: [] }];
    sessionStorage.setItem("checkout_form_draft", JSON.stringify({ city: "Bakı", methodId: "met-1", details: { floor: "5" }, time: { choice: "asap", date: "" } }));
    const first = await openStep();
    first.unmount();
    render(React.createElement(CheckoutPage, { locale: "az" }));
    await screen.findByText("CheckoutCode.lead");
    expect(calls("/auth/otp/request")).toHaveLength(1);
    enterCode();
    await screen.findByText("Checkout.orderAccepted");
    expect(bodyOf("/orders")).toMatchObject({
      customer_name: " Aysel ", delivery_address: "Nizami 3", city: "Bakı", delivery_method_id: "met-1", address_details: { floor: "5" },
      delivery_time: { choice: "asap" },
    });
  });

  it("offers a new code and the shop's phone only after 60 seconds", async () => {
    await openStep();
    expect(screen.queryByText("LoginModal.resendCode")).toBeNull();
    expect(screen.queryByText("+994 12 555 44 33")).toBeNull();
    const saved = JSON.parse(sessionStorage.getItem("checkout_code_step")!) as { sentAt: number };
    cleanup();
    sessionStorage.setItem("checkout_code_step", JSON.stringify({ ...saved, sentAt: saved.sentAt - 61_000 }));
    await openPage();
    expect(await screen.findByText("LoginModal.resendCode")).toBeTruthy();
    expect(screen.getByText("+994 12 555 44 33").getAttribute("href")).toBe("tel:+994125554433");
    await act(async () => { fireEvent.click(screen.getByText("LoginModal.resendCode")); });
    expect(calls("/auth/otp/request")).toHaveLength(2);
    expect(screen.queryByText("LoginModal.resendCode")).toBeNull();
  });

  it("says why no code was sent and still lets a customer with a password in", async () => {
    answers["/auth/otp/request"] = { status: 429, body: { error: "Rate limit exceeded", reason: "rate_limit_hour" } };
    await openPage();
    type("#checkout-name", "Aysel");
    type("#checkout-phone", PHONE);
    type("#checkout-address", "Nizami 3");
    pressOrder();
    expect((await screen.findByRole("alert")).textContent).toBe("PasswordLogin.rateLimit +994 12 555 44 33");
    expect(screen.queryByText("CheckoutCode.lead")).toBeNull();
    fireEvent.click(screen.getByText("CheckoutCode.usePassword"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByPlaceholderText("PasswordLogin.passwordPlaceholder")).toBeTruthy();
  });

  it("marks the number in the form when it cannot get a code", async () => {
    answers["/auth/otp/request"] = { status: 400, body: { error: "Invalid Azerbaijan phone number format", reason: "not_mobile" } };
    await openPage();
    type("#checkout-name", "Aysel");
    type("#checkout-phone", "+994121234567");
    type("#checkout-address", "Nizami 3");
    pressOrder();
    await waitFor(() => expect(document.querySelector("#checkout-phone-error")?.textContent).toBe("PasswordLogin.invalidPhone"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not show the step to a signed-in customer", async () => {
    m.auth.token = "tok";
    render(React.createElement(CheckoutPage, { locale: "az" }));
    await waitFor(() => expect(document.querySelector("#checkout-address-label")).toBeTruthy());
    type("#checkout-name", "Aysel");
    type("#checkout-phone", PHONE);
    type("#checkout-address", "Nizami 3");
    pressOrder();
    await screen.findByText("Checkout.orderAccepted");
    expect(calls("/auth/otp/request")).toHaveLength(0);
    expect(bodyOf("/orders")).toMatchObject({ customer_phone: PHONE });
  });
});
