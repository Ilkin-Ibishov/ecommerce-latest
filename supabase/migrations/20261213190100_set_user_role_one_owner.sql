-- S2 (docs/tasks/s2-roles.md): one owner per store, enforced where every role change goes.
-- Source: 20261208160000_audit_log_store_from_row.sql. Signature, invoker rights and grants unchanged.
-- ST043: an owner's role is never changed here (the platform owner changes an owner by hand, §1).
-- ST044: a store that has an owner gets no second one. The first owner (bootstrap, provisioning) is accepted.
-- ST045: unknown role. No row changes, so this applies to an empty database and to one with rows; a store that
-- already holds two admins keeps them.
CREATE OR REPLACE FUNCTION public.set_user_role(p_actor uuid, p_user uuid, p_role text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_role text;
  v_store uuid;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('customer', 'staff', 'courier', 'admin') THEN
    RAISE EXCEPTION 'Unknown role' USING ERRCODE = 'ST045';
  END IF;

  SELECT role, store_id INTO v_old_role, v_store
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF v_old_role = p_role THEN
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
  SET role = p_role
  WHERE id = p_user;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role)
  );

  RETURN v_old_role;
END;
$function$;
