import { describe, expect, it } from "vitest";
import { seenBody } from "../../src/routes/admin/inbox";

describe("POST /admin/inbox/seen body schema", () => {
  it("accepts empty body, Z datetimes, and RFC 3339 timestamps with timezone offsets from Postgres", () => {
    expect(seenBody.safeParse({}).success).toBe(true);
    expect(seenBody.safeParse({ seen_through: "2026-12-08T10:00:00Z" }).success).toBe(true);
    expect(seenBody.safeParse({ seen_through: "2026-12-16T10:00:00.123456+00:00" }).success).toBe(true);
    expect(seenBody.safeParse({ seen_through: "2026-12-16T10:00:00+04:00" }).success).toBe(true);
  });

  it("rejects non-datetime seen_through values", () => {
    expect(seenBody.safeParse({ seen_through: "yesterday" }).success).toBe(false);
    expect(seenBody.safeParse({ seen_through: "" }).success).toBe(false);
    expect(seenBody.safeParse({ seen_through: 12345 }).success).toBe(false);
  });
});
