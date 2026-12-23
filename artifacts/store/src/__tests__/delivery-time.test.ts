import { describe, it, expect, vi } from "vitest";
import { deliveryTimeBody, formatDeliveryDay, formatDeliveryWindow, orderTimeText } from "@/lib/delivery-time";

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
});
