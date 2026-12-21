-- #537 F1 (docs/design-notes/rbac-v1.md §6.1, §6.3; D1, D4, S12, S15, S16, S27, S33, O8): a store's own roles. A store
-- role is an editable copy of a template's (or another role's) permission keys. Roles are hard-deleted (S33): the
-- name and keys at deletion go into audit_log, and a role with members cannot be deleted (users → store_roles is
-- ON DELETE RESTRICT, 20261221100200). created_by has no foreign key on purpose: users.store_role_id points here, and a
-- cycle would block purge_store_data (O8). Writes go only through the definer functions of 20261221100500/100600; the
-- browser's read policies are added with the permission functions (20261221100300).
-- Isolation: store_isolation and store_api_scope as every tenant table (add_store_isolation) and the store_id guards.
-- Applies to an empty database and to one with data: the tables start empty; 20261221100400 creates each store's
-- default role when its first seller needs one.
-- Rollback: supabase/rollbacks/20261221100100_rbac_store_roles.down.sql
CREATE TABLE public.store_roles (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  name text NOT NULL,
  description text,
  source_template_key text REFERENCES public.role_templates(key) ON DELETE SET NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_roles_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT chk_store_roles_name_len CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT chk_store_roles_description_len CHECK (description IS NULL OR char_length(description) <= 300)
);
CREATE UNIQUE INDEX store_roles_name_key ON public.store_roles (store_id, lower(btrim(name)));
CREATE UNIQUE INDEX store_roles_one_default ON public.store_roles (store_id) WHERE is_default;

CREATE TABLE public.store_role_permissions (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  role_id uuid NOT NULL,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_key),
  CONSTRAINT store_role_permissions_role_fkey FOREIGN KEY (store_id, role_id)
    REFERENCES public.store_roles(store_id, id) ON DELETE CASCADE
);
CREATE INDEX store_role_permissions_store_role_idx ON public.store_role_permissions (store_id, role_id);

ALTER TABLE public.store_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_role_permissions ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.store_roles');
SELECT public.add_store_isolation('public.store_role_permissions');
-- Writes only through the definer functions (they keep the 20-role limit, the closed permission set and the audit).
REVOKE ALL ON TABLE public.store_roles, public.store_role_permissions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.store_roles, public.store_role_permissions FROM store_api;

CREATE TRIGGER trg_store_roles_guard_store_id BEFORE UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_store_roles_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_store_roles_updated_at BEFORE UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_store_role_permissions_guard_store_id BEFORE UPDATE ON public.store_role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_store_role_permissions_store_api_guard BEFORE INSERT OR DELETE OR UPDATE
  ON public.store_role_permissions FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
