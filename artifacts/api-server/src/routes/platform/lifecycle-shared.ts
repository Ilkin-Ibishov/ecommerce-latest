/**
 * Store lifecycle routes — create, activate, suspend, reactivate, disable,
 * subscription-status update, and plan assignment.
 *
 * Feature: super-admin-platform
 * Requirements: 3.1, 3.2, 3.6, 3.8, 3.9, 3.10, 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 5.9, 5.10, 6.2, 6.3, 6.4, 6.6, 6.7, 6.9, 13.8, 13.14
 *
 * All routes require `requireSuperAdmin`. Bodies are validated with Zod via
 * the house `validate(schema)` middleware. Every status change is audited via
 * `writePlatformAudit`. Store creation is registry-only — no infrastructure
 * provisioning is triggered.
 */
import { Router, type IRouter } from "express";
import { z } from "zod";


// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

export const SubscriptionStatusUpdateSchema = z.object({
  subscription_status: z.enum(["trialing", "active", "past_due", "cancelled"], {
    required_error: "subscription_status is required",
    invalid_type_error:
      "Subscription status must be one of: trialing, active, past_due, cancelled",
  }),
});

export const AssignPlanSchema = z.object({
  plan_id: z
    .string({ required_error: "plan_id is required" })
    .uuid("plan_id must be a valid UUID"),
});

export const CreateStoreSchema = z.object({
  name: z
    .string({ required_error: "name is required" })
    .min(1, "name must be 1 to 120 characters")
    .max(120, "name must be 1 to 120 characters"),
  owner_email: z
    .string({ required_error: "owner_email is required" })
    .email("owner_email must be a valid email"),
  instance_url: z
    .string({ required_error: "instance_url is required" })
    .url("instance_url must be a valid URL"),
  metrics_endpoint_url: z
    .string({ required_error: "metrics_endpoint_url is required" })
    .url("metrics_endpoint_url must be a valid URL"),
  per_store_credential_hash: z
    .string({ required_error: "per_store_credential_hash is required" })
    .min(1, "per_store_credential_hash must not be empty"),
});

export const router: IRouter = Router();
