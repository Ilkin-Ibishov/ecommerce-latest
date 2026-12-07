import { Router } from "express";
import { requireStaffOrAdmin } from "../middlewares/requireStaffOrAdmin";

export const router = Router();

// One shared implementation: the inventory routes use the same auth as every other staff route.
export { requireStaffOrAdmin };
