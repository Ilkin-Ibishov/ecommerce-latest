import type { Request, Response, NextFunction } from "express";

/**
 * #543: the stand-in session for unit tests of team routes. A test mocks this module with vi.mock("./helpers/session-stub")
 * to attach its fake user, role and DB handle; teamMock (helpers/team-mock) runs it inside requireTeam. It replaces the
 * removed requireStaffOrAdmin middleware, which these tests used to mock for the same purpose. Unmocked, it passes.
 */
export function session(_req: Request, _res: Response, next: NextFunction): void {
  next();
}
