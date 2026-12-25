import { describe, expect, it } from "vitest";
import { whatsAppHintKind } from "./whatsapp-hint";

// #709: after #615 the customer gets one WhatsApp message, when the order goes on the way.
describe("whatsAppHintKind", () => {
  const base = { currentStatus: "phone_verified", hasPhone: true, sender: "own" as const };

  it("states the rule when the status is not being changed", () => {
    expect(whatsAppHintKind({ ...base, newStatus: "phone_verified" })).toBe("rule");
  });

  it("says no message goes at steps other than shipped", () => {
    for (const s of ["ready_for_dispatch", "delivered", "cancelled"]) {
      expect(whatsAppHintKind({ ...base, newStatus: s })).toBe("noMessageStep");
    }
  });

  it("says the message will go when moving to shipped, with the own or platform sender, or when unknown (staff)", () => {
    expect(whatsAppHintKind({ ...base, newStatus: "shipped" })).toBe("willSend");
    expect(whatsAppHintKind({ ...base, newStatus: "shipped", sender: "platform" })).toBe("willSend");
    expect(whatsAppHintKind({ ...base, newStatus: "shipped", sender: null })).toBe("willSend");
  });

  it("warns when no sender is connected or the customer has no phone", () => {
    expect(whatsAppHintKind({ ...base, newStatus: "shipped", sender: "none" })).toBe("notConnected");
    expect(whatsAppHintKind({ ...base, newStatus: "shipped", hasPhone: false })).toBe("noPhone");
  });

  it("does not repeat the message on an order already shipped", () => {
    expect(whatsAppHintKind({ ...base, currentStatus: "shipped", newStatus: "shipped" })).toBe("rule");
  });
});
