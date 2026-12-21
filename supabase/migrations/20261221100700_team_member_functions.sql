-- #537 F1 (docs/design-notes/rbac-v1.md §8.1, §11; S3, S18, S19, S35, Y4): change an employee's role or store role.
-- The owner may; a holder of employees.manage may within the subset rule of §11.2:
--   1. not themselves (RB022); 2. not the owner (ST043);
--   3. the target's current keys ⊆ the actor's (RB023); 4. the new keys ⊆ the actor's (RB024);
--   5. not someone who also holds employees.manage (RB025);
--   6. for rules 3 and 4 a courier counts as {orders.manage, money.manage}.
-- For everybody, the owner included: a person carrying orders or owing courier cash keeps their role until that work
-- is settled (S18, RB030), and a seller whose sales are in the till that is not closed yet stays until the till is
-- counted and closed (S19, RB031). The till is the store's one cash box; "open" means the seller rang up a posted sale
-- since its last close (cash_box_expected 'since').
-- The target row is locked FOR UPDATE and the roles involved FOR SHARE, so an edit of a role waits (§11.2).
-- Applies to an empty database and to one with data (functions only).
-- Rollback: supabase/rollbacks/20261221100700_team_member_functions.down.sql
CREATE FUNCTION public.rbac_member_permissions(p_role text, p_store_role_id uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE
    WHEN p_role = 'admin' THEN ARRAY(SELECT p.key FROM public.permissions p ORDER BY p.key)
    WHEN p_role = 'courier' THEN ARRAY['money.manage', 'orders.manage']
    WHEN p_role = 'staff' THEN ARRAY(SELECT rp.permission_key FROM public.store_role_permissions rp
                                     WHERE rp.store_id = public.default_store_id() AND rp.role_id = p_store_role_id
                                     ORDER BY rp.permission_key)
    ELSE '{}'::text[] END
$$;

CREATE FUNCTION public.rbac_assert_team_change(p_actor uuid, p_user uuid, p_old_role text, p_old_store_role uuid,
                                               p_new_role text, p_new_store_role uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.default_store_id();
  v_actor_role text := public.require_permission(p_actor, ARRAY['employees.manage']);
  v_mine text[];
BEGIN
  IF p_old_role = 'admin' THEN
    RAISE EXCEPTION 'The owner role cannot be changed here' USING ERRCODE = 'ST043';
  END IF;
  IF v_actor_role <> 'admin' THEN
    IF p_user = p_actor THEN
      RAISE EXCEPTION 'Nobody changes their own role' USING ERRCODE = 'RB022';
    END IF;
    v_mine := public.rbac_member_permissions(v_actor_role, (SELECT u.store_role_id FROM public.users u
                                                            WHERE u.id = p_actor AND u.store_id = v_store));
    IF NOT public.rbac_member_permissions(p_old_role, p_old_store_role) <@ v_mine THEN
      RAISE EXCEPTION 'The employee has permissions you do not' USING ERRCODE = 'RB023';
    END IF;
    IF NOT public.rbac_member_permissions(p_new_role, p_new_store_role) <@ v_mine THEN
      RAISE EXCEPTION 'The new role has permissions you do not' USING ERRCODE = 'RB024';
    END IF;
    IF 'employees.manage' = ANY (public.rbac_member_permissions(p_old_role, p_old_store_role)) THEN
      RAISE EXCEPTION 'The employee also manages employees' USING ERRCODE = 'RB025';
    END IF;
  END IF;
  -- S18 / S19 apply to every actor, only when the person's role actually changes.
  IF p_new_role IS DISTINCT FROM p_old_role THEN
    IF EXISTS (SELECT 1 FROM public.orders o
               WHERE o.store_id = v_store AND (o.courier_id = p_user OR o.carrier_user_id = p_user)
                 AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                                  'delivery_failed'::public.order_status))
       OR EXISTS (SELECT 1 FROM public.courier_cash_debts(v_store) d
                  WHERE d.courier_id = p_user AND (d.balance > 0 OR d.handovers_waiting > 0)) THEN
      RAISE EXCEPTION 'The employee has open deliveries or courier cash' USING ERRCODE = 'RB030';
    END IF;
    IF p_old_role = 'staff' AND EXISTS (
         SELECT 1 FROM public.counter_sales s
         WHERE s.store_id = v_store AND s.cashier_id = p_user AND s.status = 'posted'
           AND (public.cash_box_expected(v_store) ->> 'started')::boolean
           AND (public.cash_box_expected(v_store) ->> 'since' IS NULL
                OR s.sold_at > (public.cash_box_expected(v_store) ->> 'since')::timestamptz)) THEN
      RAISE EXCEPTION 'The employee has sales in the open till' USING ERRCODE = 'RB031';
    END IF;
  END IF;
END;
$$;

CREATE FUNCTION public.assign_store_role(p_actor uuid, p_user uuid, p_role_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.default_store_id();
  v_target record;
  v_old_name text;
  v_new_name text;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  SELECT u.id, u.role, u.store_role_id INTO v_target FROM public.users u
  WHERE u.id = p_user AND u.store_id = v_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041'; END IF;
  IF v_target.role <> 'staff' THEN RAISE EXCEPTION 'Only a seller has a store role' USING ERRCODE = 'RB020'; END IF;
  SELECT r.name INTO v_new_name FROM public.store_roles r WHERE r.id = p_role_id AND r.store_id = v_store FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid store role' USING ERRCODE = 'RB021'; END IF;
  SELECT r.name INTO v_old_name FROM public.store_roles r WHERE r.id = v_target.store_role_id FOR SHARE;
  PERFORM public.rbac_assert_team_change(p_actor, p_user, 'staff', v_target.store_role_id, 'staff', p_role_id);
  IF p_role_id = v_target.store_role_id THEN RETURN v_target.store_role_id; END IF;
  UPDATE public.users SET store_role_id = p_role_id WHERE id = p_user;
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'assign_store_role', 'user', p_user,
          jsonb_build_object('old_role_id', v_target.store_role_id, 'old_role_name', v_old_name,
                             'new_role_id', p_role_id, 'new_role_name', v_new_name));
  RETURN v_target.store_role_id;
END;
$$;

-- Team wrapper around set_user_role for the add and role-change routes: §11, S18, S19, then the change itself.
-- p_store_role_id NULL with p_role 'staff' means the store's default role. Returns the old users.role.
CREATE FUNCTION public.change_team_member(p_actor uuid, p_user uuid, p_role text, p_store_role_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.default_store_id();
  v_target record;
  v_new_store_role uuid := p_store_role_id;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  SELECT u.id, u.role, u.store_role_id INTO v_target FROM public.users u
  WHERE u.id = p_user AND u.store_id = v_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041'; END IF;
  IF p_role = 'staff' AND v_new_store_role IS NULL THEN
    v_new_store_role := COALESCE(
      CASE WHEN v_target.role = 'staff' THEN v_target.store_role_id END,
      (SELECT r.id FROM public.store_roles r WHERE r.store_id = v_store AND r.is_default),
      public.ensure_default_store_role(v_store));
  END IF;
  PERFORM 1 FROM public.store_roles r WHERE r.id IN (v_target.store_role_id, v_new_store_role) FOR SHARE;
  PERFORM public.rbac_assert_team_change(p_actor, p_user, v_target.role, v_target.store_role_id,
                                         p_role, CASE WHEN p_role = 'staff' THEN v_new_store_role END);
  RETURN public.set_user_role(p_actor, p_user, p_role, CASE WHEN p_role = 'staff' THEN v_new_store_role END);
END;
$$;

REVOKE ALL ON FUNCTION public.rbac_member_permissions(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rbac_assert_team_change(uuid, uuid, text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_store_role(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.change_team_member(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rbac_member_permissions(text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.rbac_assert_team_change(uuid, uuid, text, uuid, text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.assign_store_role(uuid, uuid, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.change_team_member(uuid, uuid, text, uuid) TO service_role, store_api;
COMMENT ON FUNCTION public.assign_store_role(uuid, uuid, uuid) IS 'perm:employees.manage';
COMMENT ON FUNCTION public.change_team_member(uuid, uuid, text, uuid) IS 'perm:employees.manage';
