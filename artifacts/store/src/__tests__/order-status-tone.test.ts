import { describe, expect, it } from "vitest";
import { orderStatusTone, TONE_FILL, TONE_TEXT } from "@/lib/design/tones";

// #943 A5: five meanings for order statuses, so a phone list reads at a glance.
describe("orderStatusTone", () => {
  it("waiting on the seller is amber", () => {
    expect(orderStatusTone("pending")).toBe("warning");
  });

  it("work on its way is blue", () => {
    for (const s of ["phone_verified", "preparing", "ready_for_dispatch", "shipped"]) {
      expect(orderStatusTone(s)).toBe("progress");
    }
  });

  it("done is green, a problem is red, closed is grey", () => {
    expect(orderStatusTone("delivered")).toBe("success");
    expect(orderStatusTone("delivery_failed")).toBe("danger");
    expect(orderStatusTone("refused_at_delivery")).toBe("danger");
    expect(orderStatusTone("cancelled")).toBe("info");
    expect(orderStatusTone("something_new")).toBe("info");
  });

  it("the progress tone has a text and a fill class", () => {
    expect(TONE_TEXT.progress).toBe("text-progress");
    expect(TONE_FILL.progress).toBe("bg-progress");
  });
});
