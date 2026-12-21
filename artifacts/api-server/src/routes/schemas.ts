import { z } from "zod";

// SEC-008 / 2.8 — Profile self-update: whitelist of client-writable columns ONLY.
// role/email/phone are intentionally absent. `.strict()` rejects any unexpected
// key with a loud 400 (mirroring the DB-layer role lockdown at the API edge)
// rather than silently stripping it. The `.refine()` requires at least one
// field so an empty body is rejected with "Nothing to update".
export const UpdateProfileSchema = z
  .object({
    full_name: z.string().trim().min(1).max(200).nullable().optional(),
    default_address: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((b) => b.full_name !== undefined || b.default_address !== undefined, {
    message: "Nothing to update",
  });

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

// #501 — one entry of the customer's address book (POST /profile/addresses, PATCH /profile/addresses/:id).
// The database trims every value, stores an empty optional one as null and checks the city against the fixed list.
const detail = z.string().max(100).nullable().optional();
// #502: a saved address keeps its map pin, both coordinates or neither, inside Azerbaijan's box.
const latitude = z.number().min(38.3).max(41.95).nullable().optional();
const longitude = z.number().min(44.7).max(50.9).nullable().optional();
const pinPair = (b: { lat?: number | null; lng?: number | null }) =>
  (b.lat === undefined) === (b.lng === undefined) && (b.lat === null) === (b.lng === null);
const pinPairMessage = { message: "lat and lng go together", path: ["lat"] };

const customerAddressFields = z.object({
  label: z.string().max(40).nullable().optional(),
  city: z.string().max(60).nullable().optional(),
  address_line: z.string().trim().min(1).max(500),
  building: detail,
  entrance: detail,
  floor: detail,
  apartment: detail,
  landmark: detail,
  lat: latitude,
  lng: longitude,
  is_default: z.boolean().optional(),
});

export const CustomerAddressSchema = customerAddressFields.strict().refine(pinPair, pinPairMessage);

export type CustomerAddressInput = z.infer<typeof CustomerAddressSchema>;

// PATCH changes only the keys it names (at least one).
export const CustomerAddressPatchSchema = customerAddressFields
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "Nothing to update" })
  .refine(pinPair, pinPairMessage);
