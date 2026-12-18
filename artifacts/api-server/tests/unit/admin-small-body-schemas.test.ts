// Pins the small admin body rules after they moved onto the generated zod bodies (#139).
import { it, expect } from "vitest";
import { CategoryWriteSchema } from "../../src/routes/admin/categories";
import { PutSchema as WhatsappPutSchema } from "../../src/routes/admin/whatsapp-settings";
import { seenBody } from "../../src/routes/admin/inbox";

it("category write trims the slug and rejects duplicate languages", () => {
  expect(CategoryWriteSchema.parse({ slug: "  shoes " }).slug).toBe("shoes");
  expect(CategoryWriteSchema.safeParse({ slug: "Bad Slug" }).success).toBe(false);
  expect(
    CategoryWriteSchema.safeParse({
      slug: "shoes",
      translations: [
        { lang_code: "en", title: "A" },
        { lang_code: "en", title: "B" },
      ],
    }).success,
  ).toBe(false);
});

it("whatsapp settings keep the instance and token limits", () => {
  expect(WhatsappPutSchema.safeParse({ instance_id: "ab", token: "12345678" }).success).toBe(false);
  expect(WhatsappPutSchema.safeParse({ instance_id: "abc", token: "12345678" }).success).toBe(true);
});

it("inbox seen_through must be an ISO datetime string", () => {
  expect(seenBody.safeParse({ seen_through: "yesterday" }).success).toBe(false);
  expect(seenBody.safeParse({ seen_through: 12345 }).success).toBe(false);
  expect(seenBody.safeParse({}).success).toBe(true);
  expect(seenBody.safeParse({ seen_through: "2026-12-08T10:00:00Z" }).success).toBe(true);
  expect(seenBody.safeParse({ seen_through: "2026-12-16T10:00:00.123456+00:00" }).success).toBe(true);
  expect(seenBody.safeParse({ seen_through: "2026-12-16T10:00:00+04:00" }).success).toBe(true);
});
