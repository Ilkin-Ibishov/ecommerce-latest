import { describe, it, expect, vi } from "vitest";
import {
  canEditDeliveryWindow,
  deliveryTimeBody,
  formatDeliveryDay,
  formatDeliveryHours,
  formatDeliveryWindow,
  initialDeliveryWindow,
  orderTimeText,
  sameDeliveryWindow,
  validateDeliveryWindow,
} from "@/lib/delivery-time";
import { isOrderLate } from "@/lib/order-due";

// #506, #508: how an order's dates read. TZ of the device must not move a day (E-01).
const t = () => "Tez";

describe("delivery dates", () => {
  it("reads the same in every device time zone", () => {
    const before = process.env.TZ;
    try {
      for (const tz of ["America/Los_Angeles", "Asia/Baku", "Pacific/Auckland"]) {
        process.env.TZ = tz;
        expect(formatDeliveryDay("2026-12-24", "az")).toBe("24 dekabr, cümə axşamı");
      }
    } finally {
      if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
    }
  });

  it("shows a window, one day, or nothing", () => {
    expect(formatDeliveryWindow("2026-12-23", "2026-12-24", "az")).toBe("23–24 dekabr");
    expect(formatDeliveryWindow("2026-12-23", "2026-12-23", "ru")).toBe("23 декабря");
    expect(formatDeliveryWindow(null, null, "en")).toBe("");
  });

  it("writes Azerbaijani dates without the browser's help: Chrome has none and prints \"M12 24, Thu\"", () => {
    const intl = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => { throw new Error("Intl used for az"); });
    try {
      expect(formatDeliveryDay("2026-12-24", "az")).toBe("24 dekabr, cümə axşamı");
      expect(formatDeliveryDay("2027-01-03", "az")).toBe("3 yanvar, bazar");
      expect(formatDeliveryWindow("2026-12-23", "2026-12-24", "az")).toBe("23–24 dekabr");
      expect(formatDeliveryWindow("2026-12-24", null, "az")).toBe("24 dekabr");
      expect(formatDeliveryWindow("2026-12-31", "2027-01-02", "az")).toBe("31 dekabr – 2 yanvar");
    } finally {
      intl.mockRestore();
    }
  });

  it("says when on an order page, and nothing for an order without dates", () => {
    const window = { promised_from: "2026-12-23", promised_to: "2026-12-24" };
    expect(orderTimeText({ ...window, delivery_time_choice: "asap" }, "az", t)).toBe("Tez · 23–24 dekabr");
    expect(orderTimeText({ delivery_time_choice: "asap", promised_from: null, promised_to: "2026-12-25" }, "az", t)).toBe("Tez · 25 dekabr");
    expect(orderTimeText({ delivery_time_choice: "asap", promised_from: null }, "az", t)).toBe("Tez");
    expect(orderTimeText({ promised_from: "2026-12-24", promised_to: "2026-12-24", delivery_time_choice: "date" }, "az", t)).toBe("24 dekabr, cümə axşamı");
    expect(orderTimeText(window, "az", t)).toBe("23–24 dekabr");
    expect(orderTimeText({}, "az", t)).toBeNull();
  });

  it("sends only a complete answer", () => {
    expect(deliveryTimeBody({ choice: "", date: "2026-12-24" })).toBeUndefined();
    expect(deliveryTimeBody({ choice: "asap", date: "2026-12-24" })).toEqual({ choice: "asap" });
    expect(deliveryTimeBody({ choice: "date", date: "" })).toBeUndefined();
    expect(deliveryTimeBody({ choice: "date", date: "2026-12-24" })).toEqual({ choice: "date", date: "2026-12-24" });
  });

  it("includes agreed hours in orderTimeText (#614)", () => {
    expect(formatDeliveryHours("14:00:00", "18:00:00")).toBe("14:00–18:00");
    expect(formatDeliveryHours("14:00", null)).toBe("");
    expect(orderTimeText({
      promised_from: "2026-12-24",
      promised_to: "2026-12-24",
      delivery_time_choice: "date",
      delivery_slot_start: "14:00:00",
      delivery_slot_end: "18:00:00",
    }, "az", t)).toBe("24 dekabr, cümə axşamı · 14:00–18:00");
  });

  it("marks late orders by Asia/Baku wall clock, independent of device TZ (#614)", () => {
    const order = {
      status: "ready_for_dispatch",
      is_pickup: false,
      delivery_time_choice: "date",
      promised_from: "2026-12-24",
      promised_to: "2026-12-24",
      delivery_slot_start: "14:00",
    };
    // 2026-12-24 10:00 UTC === 14:00 Asia/Baku
    const atStart = new Date("2026-12-24T10:00:00Z");
    const beforeStart = new Date("2026-12-24T09:59:00Z");
    const before = process.env.TZ;
    try {
      for (const tz of ["America/Los_Angeles", "UTC", "Asia/Baku", "Pacific/Auckland"]) {
        process.env.TZ = tz;
        expect(isOrderLate(order, beforeStart)).toBe(false);
        expect(isOrderLate(order, atStart)).toBe(true);
      }
    } finally {
      if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
    }
    expect(isOrderLate({ ...order, status: "shipped" }, atStart)).toBe(false);
    expect(isOrderLate({ ...order, is_pickup: true, status: "ready_for_dispatch" }, atStart)).toBe(false);
    expect(isOrderLate({ ...order, is_pickup: true, status: "phone_verified" }, atStart)).toBe(true);
    expect(canEditDeliveryWindow({ status: "ready_for_dispatch", is_pickup: false })).toBe(true);
    expect(canEditDeliveryWindow({ status: "shipped", is_pickup: false })).toBe(false);
    expect(canEditDeliveryWindow({ status: "ready_for_dispatch", is_pickup: true })).toBe(true);
    expect(canEditDeliveryWindow({ status: "delivered", is_pickup: true })).toBe(false);
  });

  it("pre-fills only real customer date choices and marks day-only late after the day passes (#614)", () => {
    expect(initialDeliveryWindow({ delivery_time_choice: "asap", promised_from: "2026-12-23", promised_to: "2026-12-24" }))
      .toEqual({ date: "", start: "", end: "" });
    const real = { delivery_time_choice: "date", promised_from: "2026-12-24", delivery_slot_start: "14:00:00", delivery_slot_end: "18:00:00" };
    expect(initialDeliveryWindow(real)).toEqual({ date: "2026-12-24", start: "14:00", end: "18:00" });
    expect(sameDeliveryWindow(initialDeliveryWindow(real), { date: "2026-12-24", start: "14:00", end: "18:00" })).toBe(true);
    expect(validateDeliveryWindow({ date: "2026-12-23", start: "", end: "" }, new Date("2026-12-24T10:00:00Z"))).toBe("invalid");
    expect(validateDeliveryWindow({ date: "2026-12-24", start: "14:00", end: "" }, new Date("2026-12-24T10:00:00Z"))).toBe("invalid");
    expect(validateDeliveryWindow({ date: "2026-12-24", start: "18:00", end: "14:00" }, new Date("2026-12-24T10:00:00Z"))).toBe("invalid");
    expect(validateDeliveryWindow({ date: "2026-12-24", start: "14:00", end: "18:00" }, new Date("2026-12-24T10:00:00Z"))).toBeNull();
    // Day-only window is not late during the day, late the next day (Asia/Baku).
    const dayOnly = {
      status: "ready_for_dispatch", is_pickup: false, delivery_time_choice: "date", promised_from: "2026-12-24", promised_to: "2026-12-24",
    };
    expect(isOrderLate(dayOnly, new Date("2026-12-24T19:59:00Z"))).toBe(false); // 23:59 Baku
    expect(isOrderLate(dayOnly, new Date("2026-12-24T20:00:00Z"))).toBe(true); // 00:00 Dec 25 Baku
    // #507: an ASAP estimate is late once its last day has passed, never during it.
    expect(isOrderLate({ ...dayOnly, delivery_time_choice: "asap" }, new Date("2026-12-24T19:59:00Z"))).toBe(false);
    expect(isOrderLate({ ...dayOnly, delivery_time_choice: "asap" }, new Date("2026-12-25T10:00:00Z"))).toBe(true);
  });
});
