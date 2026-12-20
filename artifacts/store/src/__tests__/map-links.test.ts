// #503 (spec 9.2, FR-19): map links use the customer's pin when there is one, the text address otherwise.
import { describe, it, expect } from "vitest";
import { buildMapTargets, directionsUrl, googleMapsUrl, orderPoint } from "@/lib/maps/map-links";

const pin = { lat: 40.4093, lng: 49.8671 };
const href = (id: string, targets: ReturnType<typeof buildMapTargets>) => targets.find((t) => t.id === id)!.href;

describe("map links", () => {
  it("open the exact pin in every app", () => {
    const targets = buildMapTargets("Bakı, Nizami 3", pin, "Other");
    expect(href("google", targets)).toBe("https://www.google.com/maps/search/?api=1&query=40.4093,49.8671");
    expect(href("waze", targets)).toBe("https://waze.com/ul?ll=40.4093,49.8671&navigate=yes");
    expect(href("yandex", targets)).toBe("https://yandex.com/maps/?pt=49.8671,40.4093&z=17&l=map");
    expect(href("apple", targets)).toBe(`https://maps.apple.com/?ll=40.4093,49.8671&q=${encodeURIComponent("Bakı, Nizami 3")}`);
    expect(href("geo", targets)).toBe(`geo:40.4093,49.8671?q=40.4093,49.8671(${encodeURIComponent("Bakı, Nizami 3")})`);
  });

  it("escape parentheses in the label so a geo: link keeps the whole address", () => {
    expect(href("geo", buildMapTargets("Nizami 1 (2)", pin, "Other"))).toBe("geo:40.4093,49.8671?q=40.4093,49.8671(Nizami%201%20%282%29)");
  });

  it("search the text address without a pin, as before", () => {
    const targets = buildMapTargets("Bakı, Nizami 3", null, "Other");
    const q = encodeURIComponent("Bakı, Nizami 3");
    expect(href("google", targets)).toBe(`https://www.google.com/maps/search/?api=1&query=${q}`);
    expect(href("waze", targets)).toBe(`https://waze.com/ul?q=${q}&navigate=yes`);
    expect(href("geo", targets)).toBe(`geo:0,0?q=${q}`);
  });

  it("give Google directions and an admin link to the pin or the text", () => {
    expect(directionsUrl("Nizami 3", pin)).toBe("https://www.google.com/maps/dir/?api=1&destination=40.4093,49.8671&travelmode=driving");
    expect(directionsUrl("Nizami 3", null)).toBe("https://www.google.com/maps/dir/?api=1&destination=Nizami%203&travelmode=driving");
    expect(googleMapsUrl("Nizami 3", pin)).toBe("https://www.google.com/maps/search/?api=1&query=40.4093,49.8671");
  });

  it("read an order's pin, numeric strings included, and nothing when it has none", () => {
    expect(orderPoint({ delivery_lat: "40.409300", delivery_lng: "49.867100" })).toEqual(pin);
    expect(orderPoint({ delivery_lat: null, delivery_lng: null })).toBeNull();
    expect(orderPoint({})).toBeNull();
  });
});
