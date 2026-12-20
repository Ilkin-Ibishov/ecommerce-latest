// Typed Express Request augmentation (declared once for the whole api-server).
//
// These optional fields are attached by the auth/validation middleware:
//   - `user` / `admin`     → set by requireTeam / requireAdmin (admin = service-role client)
//   - `authUser`           → set by requireUser
//   - `validatedBody`      → set by validate(schema)
//   - `superAdmin`         → set by requireSuperAdmin (control-plane auth)
//   - `serviceActor`       → set by requireServiceCredential (scheduler/system auth)
//
// Shared across middlewares (requireAdmin, requireUser, validate) so the
// augmentation lives in exactly one place. Picked up via tsconfig `include: ["src"]`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoreDb } from "../lib/store-db";
import type { Database } from "@workspace/supabase-types";
import type { Permission } from "@workspace/common";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; [k: string]: unknown };
      admin?: StoreDb; // store-scoped service-role handle attached by requireAdmin / requireStaffOrAdmin
      storeId?: string; // attached by requireAdmin: the admin's own store
      userRole?: "admin" | "staff" | "courier"; // attached by requireTeam / requireStaffOrAdmin (or requireCourier, S10)
      permissions?: Set<Permission>; // attached by requireTeam: the store role's keys (#538; the owner passes every check)
      storeRole?: { id: string; name: string } | null; // attached by requireTeam: the seller's store role (#538)
      store?: { id: string; slug: string; status: string }; // attached by storeContext
      authUser?: { id: string }; // attached by requireUser
      validatedBody?: unknown; // attached by validate()
      superAdmin?: { userId: string; sessionId: string }; // attached by requireSuperAdmin
      serviceActor?: { type: "system" }; // attached by requireServiceCredential
    }
  }
}

export {};
