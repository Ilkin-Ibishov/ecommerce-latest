-- #537 F1 (docs/design-notes/rbac-v1.md §8.3; S32, B3): set_user_role also takes the seller's store role. Postgres treats
-- a new parameter list as a new function, so the 3-argument version is dropped and the 4-argument one created in the
-- same transaction; callers that pass named arguments (the users route, bootstrap, store provisioning) keep working
-- because p_store_role_id defaults to NULL. When the new role is 'staff', role and store_role_id are written in one
-- UPDATE; NULL lets trg_users_store_role_sync pick the store's default role. A role id from another store, or a role
-- id given for any role but 'staff', is refused with RB021. It stays the low-level primitive and checks no team
-- permission: team routes call change_team_member (20261221100700), which does.
-- Source: 20261217100100_s16_rpc_store_asserts.sql (latest definition); signature, SECURITY INVOKER and grants kept.
-- Applies to an empty database and to one with data (function only).
-- Rollback: supabase/rollbacks/20261221100500_set_user_role_store_role.down.sql
DROP FUNCTION public.set_user_role(uuid, uuid, text);

CREATE FUNCTION public.set_user_role(p_actor uuid, p_user uuid, p_role text, p_store_role_id uuid DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_role text;
  v_old_store_role uuid;
  v_new_store_role uuid;
  v_store uuid;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  PERFORM public.assert_row_in_store('users', p_actor);
  IF p_role IS NULL OR p_role NOT IN ('customer', 'staff', 'courier', 'admin') THEN
    RAISE EXCEPTION 'Unknown role' USING ERRCODE = 'ST045';
  END IF;

  SELECT role, store_id, store_role_id INTO v_old_role, v_store, v_old_store_role
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF p_store_role_id IS NOT NULL AND (p_role <> 'staff' OR NOT EXISTS (
       SELECT 1 FROM public.store_roles r WHERE r.id = p_store_role_id AND r.store_id = v_store)) THEN
    RAISE EXCEPTION 'Invalid store role' USING ERRCODE = 'RB021';
  END IF;

  IF v_old_role = p_role AND (p_store_role_id IS NULL OR p_store_role_id IS NOT DISTINCT FROM v_old_store_role) THEN
    RETURN v_old_role;
  END IF;

  IF v_old_role = 'admin' THEN
    RAISE EXCEPTION 'The owner role cannot be changed here' USING ERRCODE = 'ST043';
  END IF;

  IF p_role = 'admin' THEN
    PERFORM pg_advisory_xact_lock(hashtext('users.owner:' || coalesce(v_store::text, '')));
    IF EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.role = 'admin' AND u.id <> p_user AND u.store_id IS NOT DISTINCT FROM v_store
    ) THEN
      RAISE EXCEPTION 'This store already has an owner' USING ERRCODE = 'ST044';
    END IF;
  END IF;

  UPDATE public.users
  SET role = p_role,
      store_role_id = CASE WHEN p_role = 'staff' THEN p_store_role_id END
  WHERE id = p_user
  RETURNING store_role_id INTO v_new_store_role;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role,
                       'old_store_role_id', v_old_store_role, 'new_store_role_id', v_new_store_role)
  );

  RETURN v_old_role;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_user_role(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_role(uuid, uuid, text, uuid) TO service_role, store_api;
