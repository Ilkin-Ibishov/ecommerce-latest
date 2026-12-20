-- #537 F1 (docs/design-notes/rbac-v1.md §8.2, §6.4; S32, B3): every seller always has a store role. A BEFORE trigger on
-- users gives a seller with no role the store's default role ("Satıcı", a copy of the seller template, made the
-- first time a store needs it), and clears the role of anyone who stops being a seller. It covers every path that
-- writes users.role (the API's add and role change, the old API during rollout, bootstrap), so there is no window
-- between this backfill and the new API. The trigger sorts before trg_users_zz_staff_plan_limit, so the plan limit
-- still runs last.
-- Backfill: firing the trigger on every existing seller gives each the default role of their store (idempotent).
-- A store with no seller gets no role until its first one. Then the invariant is added and validated.
-- Applies to an empty database (no sellers, nothing to fill) and to one with sellers (each gets the default role).
-- Rollback: supabase/rollbacks/20261221100400_rbac_default_role.down.sql
CREATE FUNCTION public.ensure_default_store_role(p_store uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
  v_name text := 'Satıcı';
  v_n int := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('store_roles.default:' || p_store::text));
  SELECT r.id INTO v_id FROM public.store_roles r WHERE r.store_id = p_store AND r.is_default;
  IF FOUND THEN
    RETURN v_id;
  END IF;
  WHILE EXISTS (SELECT 1 FROM public.store_roles r
                WHERE r.store_id = p_store AND lower(btrim(r.name)) = lower(v_name)) LOOP
    v_n := v_n + 1;
    v_name := 'Satıcı (' || v_n || ')';
  END LOOP;
  INSERT INTO public.store_roles (store_id, name, source_template_key, is_default)
  VALUES (p_store, v_name, 'seller', true) RETURNING id INTO v_id;
  INSERT INTO public.store_role_permissions (store_id, role_id, permission_key)
  SELECT p_store, v_id, t.permission_key FROM public.role_template_permissions t WHERE t.template_key = 'seller';
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (p_store, NULL, 'create_store_role', 'store_role', v_id,
          jsonb_build_object('name', v_name, 'source', 'default', 'template', 'seller'));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.ensure_default_store_role(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.ensure_default_store_role(uuid) TO service_role;

CREATE FUNCTION public.trg_users_store_role_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.role = 'staff' THEN
    IF NEW.store_role_id IS NULL THEN
      NEW.store_role_id := public.ensure_default_store_role(NEW.store_id);
    END IF;
  ELSE
    NEW.store_role_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_users_store_role_sync() FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.trg_users_store_role_sync() TO service_role;

CREATE TRIGGER trg_users_store_role_sync BEFORE INSERT OR UPDATE OF role, store_role_id ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.trg_users_store_role_sync();

-- Backfill through the trigger. Only store_role_id is written: no role change, so the role, plan-limit and
-- courier triggers do not fire.
UPDATE public.users SET store_role_id = NULL WHERE role = 'staff' AND store_role_id IS NULL;

ALTER TABLE public.users ADD CONSTRAINT users_store_role_matches_role
  CHECK ((role = 'staff') = (store_role_id IS NOT NULL)) NOT VALID;
ALTER TABLE public.users VALIDATE CONSTRAINT users_store_role_matches_role;
