import { CreateStaffUserBody, UpdateUserRoleBody } from "@workspace/api-zod";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { findAuthUserIdByEmail, phoneAuthEmail } from "../../lib/phone-auth";
import { storeIdOf } from "../../lib/store-scope";
import { normalizePhone, validateAzPhone, isBypassPhone } from "../../lib/otp";
import { sendDbError } from "../../lib/db-error";
import { fetchAllPaged } from "../../lib/pagination";
import { param } from "../../lib/param";
import { checkQuota } from "../../middlewares/enforceQuota";
import { revokeSessions } from "../../lib/auth-security";
import { reportRequestError } from "../../lib/observability";
import { assertTeamAction, changeTeamMember, findTeamMember, memberStoreRole, storeRolesById, userListPermissions } from "../../lib/team-members";
import { sendStaffInvite, type InviteOutcome } from "../../lib/staff-invite";
import { loadTeamActivation } from "../../lib/team-activation";
import { writeAudit } from "../../lib/audit";

const router = Router();

const SEARCH_PATTERN = /^[\p{L}\p{N} +\-.']*$/u;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GetUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  role: z.enum(["customer", "staff", "courier", "admin", "team"]).optional(),
  q: z.string().optional(),
});

// Roles that already work in the store; "add by phone" never re-roles them.
const STAFF_ROLES: ReadonlySet<string> = new Set(["staff", "courier", "admin"]);

// Request bodies come from the OpenAPI spec (generated into @workspace/api-zod).
const CreateUserBodySchema = CreateStaffUserBody;
const PatchRoleBodySchema = UpdateUserRoleBody;

/** S15 plan limit: a new seller or courier takes a staff seat. Sends the refusal and returns false when none is free. */
async function staffSeatFree(req: Request, res: Response): Promise<boolean> {
  const seat = await checkQuota(storeIdOf(req), "staff_seats");
  if (seat.allowed) return true;
  const { error, reason, resource, limit, usage, plan } = seat;
  res.status(seat.httpStatus).json({ error, reason, resource, limit, usage, plan });
  return false;
}

/**
 * #536 (rbac-v1 §12.2 A2, U6): the first invite of a member just added. The add has already succeeded, so a failed
 * send or a failed record only shows as the invite status; it never turns the add into an error.
 */
async function inviteNewMember(req: Request, member: { id: string; phone: string }): Promise<"sent" | "failed"> {
  try {
    const outcome = await sendStaffInvite(req, req.admin!, member, { enforceLimits: false });
    return outcome.status === "sent" ? "sent" : "failed";
  } catch (err) {
    req.log.error({ err, user_id: member.id }, "staff invite could not be recorded");
    reportRequestError(req, err, "staff invite could not be recorded");
    return "failed";
  }
}

router.get("/admin/users", requireTeam, guard("GET /admin/users"), async (req: Request, res: Response): Promise<void> => {
  const parsed = GetUsersQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_search" });
    return;
  }

  const { page, role, q } = parsed.data;
  // #538 §13.3: customers need customers.view, team rows employees.view, the unfiltered list both.
  if (!userListPermissions(role).every((p) => can(req, p))) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }
  const rawQ = q?.trim() ?? "";
  if (rawQ) {
    if (rawQ.length > 50 || !SEARCH_PATTERN.test(rawQ)) {
      res.status(400).json({ error: "invalid_search" });
      return;
    }
  }

  const ctx = { admin: req.admin!, user: req.user! };
  const pageSize = 30;
  const offset = (page - 1) * pageSize;

  let query = ctx.admin
    .from("users")
    .select("id, phone, full_name, role, created_at, store_role_id", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (role === "team") {
    query = query.in("role", ["admin", "staff", "courier"]);
  } else if (role) {
    query = query.eq("role", role);
  }

  if (rawQ) {
    const term = `%${rawQ}%`;
    query = query.or(`full_name.ilike.${term},phone.ilike.${term}`);
  }

  const { data: users, count, error } = await query;
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to query users" });
    return;
  }

  const userList = users ?? [];
  const userIds = userList.map((u) => u.id);
  const orderCounts: Record<string, number> = {};
  if (userIds.length > 0) {
    const { data: orders } = await fetchAllPaged<{ user_id: string | null }>(async (from, to) =>
      await ctx.admin
        .from("orders")
        .select("user_id")
        .in("user_id", userIds)
        .order("id", { ascending: true })
        .range(from, to),
    );
    orders.forEach((o) => {
      if (o.user_id) {
        orderCounts[o.user_id] = (orderCounts[o.user_id] ?? 0) + 1;
      }
    });
  }

  const { roles, error: rolesErr } = await storeRolesById(ctx.admin, userList.map((u) => u.store_role_id));
  if (rolesErr) {
    sendDbError(req, res, rolesErr, { logMessage: "Failed to read store roles" });
    return;
  }

  // #536 (rbac-v1 §13.3, S37): team rows say whether the member has signed in and what became of the invite.
  const teamIds = userList.filter((u) => STAFF_ROLES.has(u.role)).map((u) => u.id);
  const activation = await loadTeamActivation(ctx.admin, teamIds);
  if (activation.error) {
    sendDbError(req, res, activation.error, { logMessage: "Failed to read team activation" });
    return;
  }

  res.status(200).json({
    users: userList.map(({ store_role_id, ...u }) => ({
      ...u,
      order_count: orderCounts[u.id] ?? 0,
      store_role: (store_role_id && roles.get(store_role_id)) || null,
      ...(activation.byUser.get(u.id) ?? {}),
    })),
    total: count ?? 0,
    page,
    pageSize,
  });
  return;
});

router.post("/admin/users", requireTeam, guard("POST /admin/users"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateUserBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }

  const { phone, full_name, role: targetRole, store_role_id: storeRoleId } = parsed.data;
  const trimmedPhone = phone.trim();

  if (/[^\d+\s\-()]/.test(trimmedPhone)) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }

  const canonicalPhone = normalizePhone(trimmedPhone);
  if (!validateAzPhone(canonicalPhone)) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }

  if (isBypassPhone(canonicalPhone)) {
    res.status(400).json({ error: "phone_reserved" });
    return;
  }

  // Every add makes a seller or courier, so it takes a staff seat (S15 plan limit).
  if (!(await staffSeatFree(req, res))) return;

  const digitsPhone = canonicalPhone.replace(/^\+/, "");
  const ctx = { admin: req.admin!, user: req.user! };

  const { data: existingRows, error: findErr } = await ctx.admin
    .from("users")
    .select("id, phone, full_name, role")
    .in("phone", [canonicalPhone, digitsPhone]);

  if (findErr) {
    sendDbError(req, res, findErr, { logMessage: "Failed to find existing user by phone" });
    return;
  }

  const rows = existingRows ?? [];
  if (rows.length > 1) {
    res.status(409).json({ error: "phone_ambiguous" });
    return;
  }

  if (rows.length === 1) {
    const existingUser = rows[0];
    if (STAFF_ROLES.has(existingUser.role)) {
      res.status(409).json({ error: "already_staff" });
      return;
    }

    const trimmedName = full_name?.trim();
    if (trimmedName) {
      const { error: updateErr } = await ctx.admin
        .from("users")
        .update({ full_name: trimmedName, phone: canonicalPhone })
        .eq("id", existingUser.id);
      if (updateErr) {
        sendDbError(req, res, updateErr, { logMessage: "Failed to update existing user profile" });
        return;
      }
    } else if (existingUser.phone !== canonicalPhone) {
      const { error: phoneUpdateErr } = await ctx.admin
        .from("users")
        .update({ phone: canonicalPhone })
        .eq("id", existingUser.id);
      if (phoneUpdateErr) {
        sendDbError(req, res, phoneUpdateErr, { logMessage: "Failed to normalize existing user phone" });
        return;
      }
    }

    // #538 §13.3: change_team_member checks §11, then calls set_user_role.
    const { error: rpcErr } = await changeTeamMember(ctx.admin, { actorId: ctx.user.id, userId: existingUser.id, role: targetRole, storeRoleId });
    if (rpcErr) {
      sendDbError(req, res, rpcErr, { logMessage: "Failed to promote customer via change_team_member" });
      return;
    }
    const promotedRole = await memberStoreRole(ctx.admin, existingUser.id);
    if (promotedRole.error) {
      sendDbError(req, res, promotedRole.error, { logMessage: "Failed to read the new store role" });
      return;
    }

    const finalName = trimmedName || existingUser.full_name;
    const invite = await inviteNewMember(req, { id: existingUser.id, phone: canonicalPhone });
    res.status(200).json({
      success: true,
      user: {
        id: existingUser.id,
        phone: canonicalPhone,
        full_name: finalName,
        role: targetRole,
        store_role: promotedRole.storeRole,
      },
      promoted: true,
      invite_status: invite,
    });
    return;
  }

  let userId: string;
  const { data: createdAuth, error: createErr } = await ctx.admin.raw.auth.admin.createUser({
    email: phoneAuthEmail(digitsPhone, storeIdOf(req)),
    email_confirm: true,
    app_metadata: { store_id: storeIdOf(req) },
  });

  if (createErr) {
    req.log.warn({ err: createErr }, "auth.admin.createUser failed; searching auth.users by internal email");
    const { id: authUserId, error: findAuthErr } = await findAuthUserIdByEmail(
      ctx.admin,
      phoneAuthEmail(digitsPhone, storeIdOf(req)),
    );
    if (findAuthErr || !authUserId) {
      req.log.error({ err: findAuthErr || createErr }, "Auth user creation and fallback search failed");
      res.status(502).json({ error: "auth_create_failed" });
      return;
    }
    userId = authUserId;
  } else {
    userId = createdAuth.user.id;
  }

  // The auth user may already have a profile: the auth trigger (handle_new_user) creates one with
  // the digits-only phone, and a found auth user can own a row whose phone is in a format the lookup
  // above missed. Re-check its role (never re-role a staff member or admin through "add"), then
  // store the canonical phone so sign-in finds the account by it.
  const trimmedName = full_name?.trim() || null;
  const { data: profile, error: profileErr } = await ctx.admin
    .from("users")
    .select("id, role")
    .eq("id", userId)
    .maybeSingle();
  if (profileErr) {
    req.log.error({ err: profileErr }, "Failed to read user profile");
    reportRequestError(req, profileErr, "Failed to read user profile");
    res.status(500).json({ error: "profile_read_failed" });
    return;
  }
  if (profile && STAFF_ROLES.has(profile.role)) {
    res.status(409).json({ error: "already_staff" });
    return;
  }
  const { error: writeErr } = profile
    ? await ctx.admin
        .from("users")
        .update(trimmedName ? { phone: canonicalPhone, full_name: trimmedName, email: null } : { phone: canonicalPhone, email: null })
        .eq("id", userId)
    : await ctx.admin.from("users").insert({ id: userId, store_id: storeIdOf(req), phone: canonicalPhone, full_name: trimmedName, email: null });
  if (writeErr) {
    req.log.error({ err: writeErr }, "Failed to write user profile");
    reportRequestError(req, writeErr, "Failed to write user profile");
    res.status(500).json({ error: "profile_write_failed" });
    return;
  }

  const { error: rpcErr } = await changeTeamMember(ctx.admin, { actorId: ctx.user.id, userId, role: targetRole, storeRoleId });

  if (rpcErr) {
    sendDbError(req, res, rpcErr, { logMessage: "Failed to set initial user role via change_team_member" });
    return;
  }
  const createdRole = await memberStoreRole(ctx.admin, userId);
  if (createdRole.error) {
    sendDbError(req, res, createdRole.error, { logMessage: "Failed to read the new store role" });
    return;
  }

  const invite = await inviteNewMember(req, { id: userId, phone: canonicalPhone });
  res.status(201).json({
    success: true,
    user: {
      id: userId,
      phone: canonicalPhone,
      full_name: trimmedName,
      role: targetRole,
      store_role: createdRole.storeRole,
    },
    invite_status: invite,
  });
  return;
});

router.patch("/admin/users/:id/role", requireTeam, guard("PATCH /admin/users/:id/role"), async (req: Request, res: Response): Promise<void> => {
  const rawId = param(req, "id");
  if (!rawId || !UUID_REGEX.test(rawId)) {
    res.status(400).json({ error: "not_found" });
    return;
  }

  const parsed = PatchRoleBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "not_found" });
    return;
  }

  const { role: newRole, store_role_id: storeRoleId } = parsed.data;
  const ctx = { admin: req.admin!, user: req.user! };

  // uuids compare case-insensitively in Postgres; compare them the same way here.
  // The body never carries "admin", so any change to the owner's own role is a demotion.
  if (rawId.toLowerCase() === ctx.user.id.toLowerCase()) {
    res.status(400).json({ error: "cannot_demote_self" });
    return;
  }

  const { data: targetUser, error: targetErr } = await ctx.admin
    .from("users")
    .select("id, phone, role")
    .eq("id", rawId)
    .maybeSingle();

  if (targetErr) {
    sendDbError(req, res, targetErr, { logMessage: "Failed to find target user for role update" });
    return;
  }

  if (!targetUser) {
    res.status(404).json({ error: "not_found" });
    return;
  }

  if (targetUser.phone && isBypassPhone(targetUser.phone) && newRole !== "customer") {
    res.status(400).json({ error: "phone_reserved" });
    return;
  }

  // A seller's store role changes only when store_role_id is sent (#538 §13.3).
  if (targetUser.role === newRole && !(newRole === "staff" && storeRoleId)) {
    res.status(200).json({ success: true, old_role: targetUser.role, new_role: newRole });
    return;
  }

  // The body never carries "admin", so any change to the owner's role is a demotion.
  if (targetUser.role === "admin") {
    res.status(403).json({ error: "cannot_demote_admin" });
    return;
  }

  // A customer made a seller or courier takes a staff seat (S15 plan limit); staff <-> courier does not.
  if (targetUser.role === "customer" && newRole !== "customer" && !(await staffSeatFree(req, res))) return;

  const { data: oldRole, error: rpcErr } = await changeTeamMember(ctx.admin, { actorId: ctx.user.id, userId: rawId, role: newRole, storeRoleId });

  if (rpcErr) {
    if (rpcErr.code === "ST040" || rpcErr.message?.includes("ST040")) {
      res.status(409).json({ error: "last_admin" });
      return;
    }
    if (rpcErr.code === "ST043" || rpcErr.message?.includes("ST043")) {
      res.status(403).json({ error: "cannot_demote_admin" });
      return;
    }
    if (rpcErr.code === "ST044" || rpcErr.message?.includes("ST044")) {
      res.status(409).json({ error: "store_has_owner" });
      return;
    }
    if (rpcErr.code === "ST041" || rpcErr.message?.includes("ST041")) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, rpcErr, { logMessage: "change_team_member failed" });
    return;
  }

  // Rule 01 §1: removing a seller or courier ends their sessions at once, on every device. A change to or from
  // courier ends them too: the courier app is a different screen (#538 §9.6, S18).
  const previousRole = oldRole ?? targetUser.role;
  const endsSessions = newRole === "customer" || (newRole !== previousRole && (newRole === "courier" || previousRole === "courier"));
  if (endsSessions && !(await revokeSessions(req.log, rawId))) {
    req.log.error({ user_id: rawId }, "role changed but sessions were not ended");
  }

  res.status(200).json({
    success: true,
    old_role: previousRole,
    new_role: newRole,
  });
  return;
});

// #536 (rbac-v1 §13.3, S14): send the invite again. #542: employees.manage, within the subset rule of §11.2.
router.post("/admin/users/:id/resend-invite", requireTeam, guard("POST /admin/users/:id/resend-invite"), async (req: Request, res: Response): Promise<void> => {
  const rawId = param(req, "id");
  if (!rawId || !UUID_REGEX.test(rawId)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const ctx = { admin: req.admin!, user: req.user! };
  const found = await findTeamMember(ctx.admin, rawId);
  if (found.error) {
    sendDbError(req, res, found.error, { logMessage: "Failed to find invite target" });
    return;
  }
  const target = found.member;
  if (!target || !target.phone) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  // #542 §11.2: a holder of employees.manage who is not the owner may not invite themselves, someone stronger or a peer.
  const check = await assertTeamAction(ctx.admin, ctx.user.id, target);
  if (check.error) {
    sendDbError(req, res, check.error, { logMessage: "rbac_assert_team_change failed for an invite" });
    return;
  }

  let outcome: InviteOutcome;
  try {
    outcome = await sendStaffInvite(req, ctx.admin, { id: target.id, phone: target.phone }, { enforceLimits: true });
  } catch (err) {
    sendDbError(req, res, err, { logMessage: "Failed to record staff invite" });
    return;
  }
  if (outcome.status === "rate_limited") {
    res.status(429).json({ error: "invite_rate_limited", retry_after_s: outcome.retryAfterS });
    return;
  }
  writeAudit({
    admin: ctx.admin, req, actorId: ctx.user.id, action: "resend_invite", entityType: "user", entityId: target.id,
    details: { invite_status: outcome.status },
  });
  if (outcome.status === "failed") {
    res.status(503).json({ error: "messaging_unavailable" });
    return;
  }
  res.status(200).json({ invite_status: "sent" });
  return;
});

export default router;
