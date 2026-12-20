import { Router } from "express";
import { requireTeam, guard } from "../middlewares/requireTeam";

export const router = Router();

// One shared implementation: the inventory routes use the same team guard as every other admin route (#538).
export { requireTeam, guard };
