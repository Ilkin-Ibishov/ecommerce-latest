// @vitest-environment jsdom
// #505 (spec 12.2, FR-23, E-20): staff paste the customer's WhatsApp location on the phone-order form.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: (url: string, init?: RequestInit) => fetchMock(url, init) }));

import { LocationLinkField } from "@/components/admin/order-desk/LocationLinkField";

const h = React.createElement;
afterEach(() => { cleanup(); fetchMock.mockReset(); });

describe("LocationLinkField", () => {
  it("sends the pasted text and keeps the pin the server reads", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ lat: 40.4093, lng: 49.8671 }) });
    const onChange = vi.fn();
    render(h(LocationLinkField, { value: null, onChange, address: "Nizami 1" }));
    fireEvent.change(screen.getByPlaceholderText("https://maps.app.goo.gl/…"), { target: { value: " https://maps.app.goo.gl/x " } });
    fireEvent.click(screen.getByText("Admin.OrderDesk.locationCheck"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ lat: 40.4093, lng: 49.8671 }));
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/location-link", expect.objectContaining({
      method: "POST", body: JSON.stringify({ text: "https://maps.app.goo.gl/x" }),
    }));
  });

  it("shows why a link was refused and keeps no pin", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "not_google", code: "not_google" }) });
    const onChange = vi.fn();
    render(h(LocationLinkField, { value: null, onChange, address: "" }));
    fireEvent.change(screen.getByPlaceholderText("https://maps.app.goo.gl/…"), { target: { value: "https://evil.example/x" } });
    fireEvent.click(screen.getByText("Admin.OrderDesk.locationCheck"));
    expect(await screen.findByText("Admin.OrderDesk.locationNotGoogle")).toBeTruthy();
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("links a found pin to Google Maps and can remove it", () => {
    const onChange = vi.fn();
    render(h(LocationLinkField, { value: { lat: 40.4093, lng: 49.8671 }, onChange, address: "Nizami 1" }));
    expect(screen.getByRole("link", { name: "Admin.OrderDetail.openInGoogleMaps" }).getAttribute("href"))
      .toBe("https://www.google.com/maps/search/?api=1&query=40.4093,49.8671");
    fireEvent.click(screen.getByText("Admin.OrderDesk.locationClear"));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("drops an earlier pin when the link is edited or the check fails", async () => {
    const onChange = vi.fn();
    render(h(LocationLinkField, { value: { lat: 40.4, lng: 49.8 }, onChange, address: "" }));
    fireEvent.change(screen.getByPlaceholderText("https://maps.app.goo.gl/…"), { target: { value: "Nizami küçəsi" } });
    expect(onChange).toHaveBeenCalledWith(null);
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ code: "unknown_format" }) });
    fireEvent.click(screen.getByText("Admin.OrderDesk.locationCheck"));
    expect(await screen.findByText("Admin.OrderDesk.locationUnknown")).toBeTruthy();
  });
});
