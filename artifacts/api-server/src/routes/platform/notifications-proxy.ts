/**
 * Notifications proxy route — called BY the store admin panel (admin-authed).
 *
 * The admin Notification Center calls `GET /platform/notifications` with the
 * admin's JWT. This proxy checks the caller is a store admin (a signed-in
 * shopper gets 403), then forwards to the Control_Plane store-feed
 * using the server-side STORE_PLATFORM_SECRET — the secret never reaches the
 * client bundle.
 *
 * Feature: security-hardening
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5
 */
import { Router, type IRouter } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { config } from "../../lib/config";

const router: IRouter = Router();

router.get(
  "/platform/notifications",
  requireAdmin,
  async (req, res): Promise<void> => {
    const secret = config.storePlatformSecret;
    if (!secret) {
      res.status(503).json({ error: "Service unavailable" });
      return;
    }

    const upstreamUrl = `${config.platformControlPlaneUrl}/api/store-feed`;

    const response = await fetch(upstreamUrl, {
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      res.status(response.status).json({ error: "Upstream error" });
      return;
    }

    const data = await response.json();
    res.json(data);
  },
);

export default router;
