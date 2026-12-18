import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { UpdateProfileSchema } from "../../src/routes/schemas";

describe("UpdateProfileSchema contract", () => {
  it("rejects role, email, phone, and id via .strict()", () => {
    expect(UpdateProfileSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ full_name: "Aysel", role: "admin" }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ full_name: "Aysel", email: "a@b.c" }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ full_name: "Aysel", phone: "+994501234567" }).success).toBe(false);
    expect(
      UpdateProfileSchema.safeParse({
        full_name: "Aysel",
        id: "00000000-0000-0000-0000-000000000000",
      }).success,
    ).toBe(false);
  });

  it("accepts and trims whitelisted profile fields", () => {
    expect(UpdateProfileSchema.safeParse({ full_name: "Aysel Customer" })).toMatchObject({
      success: true,
      data: { full_name: "Aysel Customer" },
    });
    expect(UpdateProfileSchema.safeParse({ default_address: "Baku, Nizami küç. 10" })).toMatchObject({
      success: true,
      data: { default_address: "Baku, Nizami küç. 10" },
    });
    expect(UpdateProfileSchema.safeParse({ full_name: null }).success).toBe(true);
    expect(UpdateProfileSchema.safeParse({ full_name: "  Aysel  " })).toMatchObject({
      success: true,
      data: { full_name: "Aysel" },
    });
  });

  it("enforces bounds and non-empty update object", () => {
    expect(UpdateProfileSchema.safeParse({ full_name: "" }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ full_name: "   " }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ full_name: "a".repeat(201) }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ default_address: "a".repeat(501) }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({}).success).toBe(false);
  });

  const fullNameArb = fc
    .string({ minLength: 1, maxLength: 200 })
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 1 && s.length <= 200);

  const addressArb = fc
    .string({ minLength: 0, maxLength: 500 })
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length <= 500);

  const validBodyArb = fc.oneof(
    fc.record({ full_name: fullNameArb }),
    fc.record({ default_address: addressArb }),
    fc.record({ full_name: fullNameArb, default_address: addressArb }),
  );

  it("property: valid profile edits round-trip identically with only whitelisted keys", () => {
    fc.assert(
      fc.property(validBodyArb, (body) => {
        const parsed = UpdateProfileSchema.safeParse(body);
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;

        const data = parsed.data as Record<string, unknown>;
        if ("full_name" in body) expect(data.full_name).toBe(body.full_name);
        if ("default_address" in body) expect(data.default_address).toBe(body.default_address);

        const allowed = new Set(["full_name", "default_address"]);
        for (const key of Object.keys(data)) {
          expect(allowed.has(key)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
