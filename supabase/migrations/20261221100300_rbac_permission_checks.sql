-- #537 F1 (docs/design-notes/rbac-v1.md §7, §6.3; S43, O9, O10, Y1): the permission checks. The owner (role 'admin')
-- has every permission and can never be locked out (D3); a seller ('staff') has the keys of their store role;
-- couriers and customers have none. Only the request's own store counts (default_store_id(), as money_role does).
-- has_permission takes a user id, so only the server may call it (Y1); the browser and RLS use has_my_permission,
-- which can only ask about the caller. Both are definer functions that read store_role_permissions as their owner,
-- so a policy on store_roles that calls them does not recurse (O9; RLS is not forced on these tables).
-- In a policy always write (SELECT public.has_my_permission('…')), so Postgres evaluates it once per statement.
-- Applies to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221100300_rbac_permission_checks.down.sql
CREATE FUNCTION public.has_permission(p_user uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user
      AND u.store_id = public.default_store_id()
      AND (u.role = 'admin'
           OR (u.role = 'staff' AND EXISTS (
                 SELECT 1 FROM public.store_role_permissions rp
                 WHERE rp.store_id = u.store_id
                   AND rp.role_id = u.store_role_id
                   AND rp.permission_key = p_permission))))
$$;

CREATE FUNCTION public.has_my_permission(p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT public.has_permission((SELECT auth.uid()), p_permission)
$$;

-- One round trip for the API middleware: the caller's role, store role and keys.
CREATE FUNCTION public.get_team_access(p_user uuid)
RETURNS TABLE (role text, store_role_id uuid, store_role_name text, permissions text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT u.role, u.store_role_id, r.name,
         CASE WHEN u.role = 'admin' THEN (SELECT array_agg(p.key ORDER BY p.sort_order) FROM public.permissions p)
              WHEN u.role = 'staff' THEN COALESCE((SELECT array_agg(rp.permission_key ORDER BY rp.permission_key)
                                                   FROM public.store_role_permissions rp
                                                   WHERE rp.store_id = u.store_id AND rp.role_id = u.store_role_id),
                                                  '{}'::text[])
              ELSE '{}'::text[] END
  FROM public.users u
  LEFT JOIN public.store_roles r ON r.store_id = u.store_id AND r.id = u.store_role_id
  WHERE u.id = p_user AND u.store_id = public.default_store_id()
$$;

-- For functions that take the actor as a parameter: raises RB001 unless the actor holds any of the keys.
-- Returns the actor's users.role.
CREATE FUNCTION public.require_permission(p_actor uuid, p_permissions text[])
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u
  WHERE u.id = p_actor AND u.store_id = public.default_store_id();
  IF v_role IS NULL OR NOT EXISTS (
       SELECT 1 FROM unnest(p_permissions) AS k(key) WHERE public.has_permission(p_actor, k.key)) THEN
    RAISE EXCEPTION 'Missing permission: %', array_to_string(p_permissions, ' | ') USING ERRCODE = 'RB001';
  END IF;
  RETURN v_role;
END;
$$;

REVOKE ALL ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_team_access(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.require_permission(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.get_team_access(uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.require_permission(uuid, text[]) TO service_role, store_api;
REVOKE ALL ON FUNCTION public.has_my_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_my_permission(text) TO authenticated, store_api, service_role;
COMMENT ON FUNCTION public.has_permission(uuid, text) IS 'rbac:core';
COMMENT ON FUNCTION public.has_my_permission(text) IS 'rbac:core';
COMMENT ON FUNCTION public.get_team_access(uuid) IS 'rbac:core';
COMMENT ON FUNCTION public.require_permission(uuid, text[]) IS 'rbac:core';

-- Browser reads of the role tables (the UI uses the API; these are defence in depth, §6.3): a member reads their
-- own role, and a holder of employees.view (the owner included) reads them all.
CREATE POLICY "StoreRoles: team read" ON public.store_roles FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('employees.view'))
         OR id = (SELECT u.store_role_id FROM public.users u WHERE u.id = (SELECT auth.uid())));
CREATE POLICY "StoreRolePermissions: team read" ON public.store_role_permissions FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('employees.view'))
         OR role_id = (SELECT u.store_role_id FROM public.users u WHERE u.id = (SELECT auth.uid())));
GRANT SELECT ON TABLE public.store_roles, public.store_role_permissions TO authenticated;
