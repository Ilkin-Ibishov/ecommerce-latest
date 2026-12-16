import type { MessageSchema } from "../schema";
import ruStorefront from "./storefront";
import ruAdmin from "./admin";

// Typed against the az schema so a key missing from this locale is a typecheck error,
// not a raw key rendered in the UI.
const ru: MessageSchema = {
  ...ruStorefront,
  Admin: ruAdmin,
};

export default ru;
