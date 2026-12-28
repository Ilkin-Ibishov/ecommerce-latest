import { Router, type Request, type Response } from "express";
import type { Json } from "@workspace/supabase-types";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { validate } from "../middlewares/validate";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";
import { CustomerAddressPatchSchema, CustomerAddressSchema, type CustomerAddressInput } from "./schemas";

// #501 (docs/archive/design-notes/delivery-v2-phase-2.md §2, spec FR-20): the signed-in customer's address book. The user id
// always comes from the token. Writes go through the database functions, which keep the 10-address limit (CA001),
// one default, and the default moving to the most recently used address when the default is deleted (E-19).
const router = Router();

const COLUMNS =
  "id, label, city, address_line, building, entrance, floor, apartment, landmark, lat, lng, is_default, last_used_at";

async function list(req: Request, res: Response): Promise<void> {
  const { data, error } = await storeDb(req)
    .from("customer_addresses")
    .select(COLUMNS)
    .eq("user_id", req.authUser!.id)
    .order("is_default", { ascending: false })
    .order("last_used_at", { ascending: false })
    .order("id", { ascending: true });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list addresses" });
    return;
  }
  res.json(data ?? []);
}

router.get("/profile/addresses", requireUser, list);

async function save(req: Request, res: Response, id: string | null): Promise<void> {
  const body = req.validatedBody as CustomerAddressInput;
  const { error } = await storeDb(req).rpc("save_customer_address", {
    p_user: req.authUser!.id,
    p_data: body as unknown as Json,
    p_id: id ?? undefined,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to save an address" });
    return;
  }
  if (!id) res.status(201);
  await list(req, res);
}

router.post("/profile/addresses", requireUser, validate(CustomerAddressSchema), async (req, res): Promise<void> => {
  await save(req, res, null);
});

router.patch("/profile/addresses/:id", requireUser, validate(CustomerAddressPatchSchema), async (req, res): Promise<void> => {
  await save(req, res, param(req, "id"));
});

router.post("/profile/addresses/:id/default", requireUser, async (req, res): Promise<void> => {
  const { error } = await storeDb(req).rpc("set_default_customer_address", { p_user: req.authUser!.id, p_id: param(req, "id") });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to set the default address" });
    return;
  }
  await list(req, res);
});

router.delete("/profile/addresses/:id", requireUser, async (req, res): Promise<void> => {
  const { error } = await storeDb(req).rpc("delete_customer_address", { p_user: req.authUser!.id, p_id: param(req, "id") });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to delete an address" });
    return;
  }
  await list(req, res);
});

export default router;
