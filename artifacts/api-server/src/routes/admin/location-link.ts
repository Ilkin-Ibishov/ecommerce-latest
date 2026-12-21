import { Router, type Request, type Response } from "express";
import { ResolveLocationLinkBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { resolveLocationLink } from "../../lib/location-link";

// #505 (spec 12.2, FR-23, E-20): staff paste a customer's WhatsApp location on the phone-order form and get the pin.
// An unreadable or foreign link answers 422 with a code; the order still goes through with the text address.
const router = Router();

router.post("/admin/location-link", requireTeam, guard("POST /admin/location-link"), async (req: Request, res: Response): Promise<void> => {
  const parsed = ResolveLocationLinkBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const result = await resolveLocationLink(parsed.data.text);
  if (!result.ok) {
    res.status(422).json({ error: result.error, code: result.error });
    return;
  }
  res.json(result.point);
});

export default router;
