import type { MessageSchema } from "../schema";
import enStorefront from "./storefront";
import enAdmin from "./admin";

// Typed against the az schema so a key missing from this locale is a typecheck error,
// not a raw key rendered in the UI.
const en: MessageSchema = {
  ...enStorefront,
  Admin: enAdmin,
};

export default en;
