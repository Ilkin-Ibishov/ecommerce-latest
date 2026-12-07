/**
 * Subscription plan CRUD routes — list, create, edit, archive, delete.
 *
 * Feature: super-admin-platform
 * Requirements: 6.3, 6.4, 6.6, 6.7, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.12, 13.13, 13.14
 *
 * All routes require `requireSuperAdmin`. Bodies are validated with Zod via
 * the house `validate(schema)` middleware. Every mutation is audited via
 * `writePlatformAudit`. Uses `getControlPlaneSupabase()` only.
 */
import { Router, type IRouter } from "express";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

export const CreatePlanSchema = z.object({
  name: z
    .string({ required_error: "name is required" })
    .min(1, "name must be 1 to 120 characters")
    .max(120, "name must be 1 to 120 characters"),
  price: z
    .number({ required_error: "price is required" })
    .min(0, "price must be between 0 and 999999999.99")
    .max(999999999.99, "price must be between 0 and 999999999.99"),
  billing_interval: z.enum(["monthly", "yearly"], {
    required_error: "billing_interval is required",
    invalid_type_error: "billing_interval must be monthly or yearly",
  }),
  feature_flags: z.record(z.boolean()).optional().default({}),
  quota_limits: z.record(z.number()).optional().default({}),
});

export const EditPlanSchema = z.object({
  name: z
    .string()
    .min(1, "name must be 1 to 120 characters")
    .max(120, "name must be 1 to 120 characters")
    .optional(),
  price: z
    .number()
    .min(0, "price must be between 0 and 999999999.99")
    .max(999999999.99, "price must be between 0 and 999999999.99")
    .optional(),
  billing_interval: z.enum(["monthly", "yearly"]).optional(),
  feature_flags: z.record(z.boolean()).optional(),
  quota_limits: z.record(z.number()).optional(),
});

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------


export const router: IRouter = Router();
