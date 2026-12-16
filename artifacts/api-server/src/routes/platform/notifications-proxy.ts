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
import { storeCredentialFor } from "../../lib/platform/store-credential";
import { storeIdOf } from "../../lib/store-scope";

const router: IRouter = Router();

router.get(
  "/platform/notifications",
  requireAdmin,
  async (req, res): Promise<void> => {
    const storeId = req.storeId ?? storeIdOf(req);
    const controlPlaneUrl = config.platformControlPlaneUrl?.trim().replace(/\/+$/, "");
    const secret = storeCredentialFor(storeId);
    if (!controlPlaneUrl || !secret) {
      req.log?.warn?.(
        { storeId, hasControlPlaneUrl: Boolean(controlPlaneUrl), hasSecret: Boolean(secret) },
        "notifications proxy missing control-plane configuration",
      );
      res.status(503).json({ error: "Service unavailable" });
      return;
    }

    const upstreamUrl = `${controlPlaneUrl}/api/platform/store-feed/notifications`;

    let response: globalThis.Response;
    try {
      response = await fetch(upstreamUrl, {
        headers: {
          Authorization: `Bearer ${secret}`,
          "x-store-id": storeId,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      req.log?.warn?.({ err, storeId }, "notifications proxy upstream request failed");
      res.status(502).json({ error: "Upstream unavailable" });
      return;
    }

    if (!response.ok) {
      res.status(response.status).json({ error: "Upstream error" });
      return;
    }

    const data = await response.json();
    res.json(data);
  },
);

export default router;
