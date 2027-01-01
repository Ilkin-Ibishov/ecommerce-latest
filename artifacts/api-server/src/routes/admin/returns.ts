import { Router } from "express";
import { registerReturnRecordRoutes } from "./returns-record";
import { registerReturnListRoutes } from "./returns-list";
import { registerReturnDecisionRoutes } from "./returns-decide";

// S11 (rules §5, §4 and §11, design note s11-returns §4): customer returns. Staff and owner look up a sale or order,
// preview and record a return; the owner's posts at once, a seller's waits. Only the owner approves or rejects. The
// database checks every rule (quantity left, 14 days, payment split, box parts) and writes stock and money together.
// One router, split by flow (#909); /admin/returns/source is registered before /admin/returns/:id.
const router = Router();
registerReturnRecordRoutes(router);
registerReturnListRoutes(router);
registerReturnDecisionRoutes(router);

export default router;
