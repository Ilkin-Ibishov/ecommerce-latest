// #538 (docs/design-notes/rbac-v1.md Appendix A): Session, inbox, employees and the owner-only store settings (§4.4).
// "METHOD /path" → permission expression ("a|b" any of, "a+b" all of, "OWNER", "TEAM"). Re-exported by
// ../route-permissions.ts; one entry per route.
export const TEAM_AND_OWNER_ROUTES: Record<string, string> = {
  // admin/domain.ts
  "GET /admin/domain": "OWNER",
  "POST /admin/domain": "OWNER",
  "POST /admin/domain/check": "OWNER",
  "DELETE /admin/domain": "OWNER",
  // admin/inbox.ts
  "GET /admin/inbox/count": "TEAM",
  "GET /admin/inbox": "TEAM",
  "POST /admin/inbox/seen": "TEAM",
  // admin/onboarding.ts
  "GET /admin/onboarding": "OWNER",
  // admin/plan.ts
  "GET /admin/plan": "OWNER",
  "POST /admin/plan/choose": "OWNER",
  "POST /admin/plan/invoices/:id/paid": "OWNER",
  // admin/settings.ts
  "GET /admin/settings": "OWNER",
  "PATCH /admin/settings": "OWNER",
  // admin/trial.ts
  "GET /admin/trial": "OWNER",
  // admin/usage.ts
  "GET /admin/usage": "OWNER",
  // admin/user-passwords.ts
  "POST /admin/users/:id/reset-password": "OWNER",
  // admin/users.ts
  "GET /admin/users": "employees.view|customers.view", // role=customer needs customers.view, team roles employees.view, no role both (§13.3)
  "POST /admin/users": "employees.manage",
  "PATCH /admin/users/:id/role": "employees.manage",
  "POST /admin/users/:id/resend-invite": "employees.manage", // #536 invite, rbac-v1 §13.3; §11.2 in the database (#542)
  // admin/team-members.ts (#542, §13.3; §11.2 checked in the database)
  "PUT /admin/users/:id/store-role": "employees.manage",
  "PATCH /admin/users/:id": "employees.manage", // S24 rename
  // admin/roles.ts (#542, §13.2): reads employees.view; writes owner only (S3)
  "GET /admin/permissions": "employees.view",
  "GET /admin/role-templates": "employees.view",
  "GET /admin/roles": "employees.view",
  "POST /admin/roles": "OWNER",
  "PUT /admin/roles/:id": "OWNER",
  "DELETE /admin/roles/:id": "OWNER",
  // admin/whatsapp-settings.ts
  "GET /admin/settings/whatsapp": "OWNER",
  "GET /admin/settings/whatsapp/usage": "OWNER",
  "POST /admin/settings/whatsapp/connect": "OWNER",
  "PUT /admin/settings/whatsapp": "OWNER",
  "DELETE /admin/settings/whatsapp": "OWNER",
  "POST /admin/settings/whatsapp/test": "OWNER",
  // admin/whatsapp.ts
  "GET /admin/whatsapp/status": "OWNER",
  "POST /admin/whatsapp/test": "OWNER",
  "POST /admin/notifications/:id/retry": "OWNER",
  // platform/notifications-proxy.ts
  "GET /platform/notifications": "OWNER",
  // site-settings.ts
  "PATCH /site-settings": "OWNER",
  "POST /site-settings/upload/logo": "OWNER",
  "POST /site-settings/upload/favicon": "OWNER",
  // admin/me.ts
  "GET /admin/me": "TEAM", // §13.1
  // admin/staff-earnings.ts (#958). Bodies land in later EARN slices.
  "GET /admin/team/results": "money.view",
  "GET /admin/team/bonuses": "money.view",
  "GET /admin/team/bonus-rules": "OWNER",
  "GET /admin/me/results": "TEAM",
};
