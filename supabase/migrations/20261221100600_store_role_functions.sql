-- #537 F1 (docs/design-notes/rbac-v1.md §8.1, §6.3; S3, S15, S16, S27, S33, S45): create, save and delete a store role.
-- Only the owner does these (S3): RB002 otherwise. Each locks what it changes, checks the store of every id it gets,
-- writes one audit_log row, and is callable only by the API (service_role, store_api).
-- create: from a template or from another role of the store (S16), at most 20 roles per store under an advisory lock
-- (S27). save: the new key set must exist (RB012) and be closed under requires (RB013); the server never adds a
-- missing parent itself (S45). delete: hard delete with a snapshot in audit_log (S33); the default role (RB014) and a
-- role with members (RB015) stay.
-- Applies to an empty database and to one with data (functions only).
-- Rollback: supabase/rollbacks/20261221100600_store_role_functions.down.sql
CREATE FUNCTION public.rbac_require_owner(p_actor uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.default_store_id();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.store_id = v_store AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the store owner manages roles' USING ERRCODE = 'RB002';
  END IF;
  RETURN v_store;
END;
$$;

CREATE FUNCTION public.create_store_role(p_actor uuid, p_name text, p_description text, p_template_key text,
                                         p_source_role_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.rbac_require_owner(p_actor);
  v_label text;
  v_keys text[];
  v_id uuid;
BEGIN
  IF (p_template_key IS NULL) = (p_source_role_id IS NULL) THEN
    RAISE EXCEPTION 'Give a template or a source role' USING ERRCODE = 'RB016';
  END IF;
  IF p_template_key IS NOT NULL THEN
    SELECT t.key INTO v_label FROM public.role_templates t WHERE t.key = p_template_key;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown template' USING ERRCODE = 'RB016'; END IF;
    SELECT array_agg(tp.permission_key ORDER BY tp.permission_key) INTO v_keys
    FROM public.role_template_permissions tp WHERE tp.template_key = p_template_key;
  ELSE
    SELECT r.source_template_key INTO v_label FROM public.store_roles r
    WHERE r.id = p_source_role_id AND r.store_id = v_store FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown source role' USING ERRCODE = 'RB016'; END IF;
    SELECT array_agg(rp.permission_key ORDER BY rp.permission_key) INTO v_keys
    FROM public.store_role_permissions rp WHERE rp.store_id = v_store AND rp.role_id = p_source_role_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('store_roles.count:' || v_store::text));
  IF (SELECT count(*) FROM public.store_roles r WHERE r.store_id = v_store) >= 20 THEN
    RAISE EXCEPTION 'A store has at most 20 roles' USING ERRCODE = 'RB010';
  END IF;
  BEGIN
    INSERT INTO public.store_roles (store_id, name, description, source_template_key, created_by)
    VALUES (v_store, btrim(p_name), NULLIF(btrim(p_description), ''), v_label, p_actor) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Role name taken' USING ERRCODE = 'RB011';
  END;
  INSERT INTO public.store_role_permissions (store_id, role_id, permission_key)
  SELECT v_store, v_id, k FROM unnest(COALESCE(v_keys, '{}'::text[])) AS k;
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'create_store_role', 'store_role', v_id,
          jsonb_build_object('name', btrim(p_name), 'source',
            CASE WHEN p_template_key IS NOT NULL THEN jsonb_build_object('template', p_template_key)
                 ELSE jsonb_build_object('role', p_source_role_id) END,
            'permissions', to_jsonb(COALESCE(v_keys, '{}'::text[]))));
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.save_store_role(p_actor uuid, p_role_id uuid, p_name text, p_description text,
                                       p_permissions text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.rbac_require_owner(p_actor);
  v_role record;
  v_new text[] := ARRAY(SELECT DISTINCT k FROM unnest(COALESCE(p_permissions, '{}'::text[])) AS k ORDER BY k);
  v_old text[];
  v_unknown text[];
  v_missing jsonb;
  v_added text[];
  v_removed text[];
  v_members int;
BEGIN
  SELECT r.id, r.name INTO v_role FROM public.store_roles r WHERE r.id = p_role_id AND r.store_id = v_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Role not found' USING ERRCODE = 'RB017'; END IF;

  v_unknown := ARRAY(SELECT k FROM unnest(v_new) AS k WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.key = k));
  IF cardinality(v_unknown) > 0 THEN
    RAISE EXCEPTION 'Unknown permission: %', array_to_string(v_unknown, ', ') USING ERRCODE = 'RB012';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('key', p.key, 'requires', p.requires) ORDER BY p.sort_order) INTO v_missing
  FROM public.permissions p WHERE p.key = ANY (v_new) AND p.requires IS NOT NULL AND NOT (p.requires = ANY (v_new));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Permission set is not closed' USING ERRCODE = 'RB013', DETAIL = v_missing::text;
  END IF;

  v_old := ARRAY(SELECT rp.permission_key FROM public.store_role_permissions rp
                 WHERE rp.store_id = v_store AND rp.role_id = p_role_id ORDER BY rp.permission_key);
  v_added := ARRAY(SELECT k FROM unnest(v_new) AS k EXCEPT SELECT k FROM unnest(v_old) AS k ORDER BY 1);
  v_removed := ARRAY(SELECT k FROM unnest(v_old) AS k EXCEPT SELECT k FROM unnest(v_new) AS k ORDER BY 1);
  BEGIN
    UPDATE public.store_roles SET name = btrim(p_name), description = NULLIF(btrim(p_description), '')
    WHERE id = p_role_id AND store_id = v_store;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Role name taken' USING ERRCODE = 'RB011';
  END;
  DELETE FROM public.store_role_permissions rp
  WHERE rp.store_id = v_store AND rp.role_id = p_role_id AND rp.permission_key = ANY (v_removed);
  INSERT INTO public.store_role_permissions (store_id, role_id, permission_key)
  SELECT v_store, p_role_id, k FROM unnest(v_added) AS k;

  SELECT count(*) INTO v_members FROM public.users u WHERE u.store_id = v_store AND u.store_role_id = p_role_id;
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'update_store_role', 'store_role', p_role_id,
          jsonb_build_object('old_name', v_role.name, 'new_name', btrim(p_name), 'added', to_jsonb(v_added),
                             'removed', to_jsonb(v_removed), 'member_count', v_members));
  RETURN jsonb_build_object('added', to_jsonb(v_added), 'removed', to_jsonb(v_removed), 'member_count', v_members);
END;
$$;

CREATE FUNCTION public.delete_store_role(p_actor uuid, p_role_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_store uuid := public.rbac_require_owner(p_actor);
  v_role record;
  v_members jsonb;
BEGIN
  SELECT r.id, r.name, r.is_default INTO v_role FROM public.store_roles r
  WHERE r.id = p_role_id AND r.store_id = v_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Role not found' USING ERRCODE = 'RB017'; END IF;
  IF v_role.is_default THEN RAISE EXCEPTION 'The default role cannot be deleted' USING ERRCODE = 'RB014'; END IF;
  SELECT jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) ORDER BY u.full_name, u.id) INTO v_members
  FROM public.users u WHERE u.store_id = v_store AND u.store_role_id = p_role_id;
  IF v_members IS NOT NULL THEN
    RAISE EXCEPTION 'The role has members' USING ERRCODE = 'RB015', DETAIL = v_members::text;
  END IF;
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'delete_store_role', 'store_role', p_role_id,
          jsonb_build_object('name', v_role.name, 'permissions', to_jsonb(ARRAY(
            SELECT rp.permission_key FROM public.store_role_permissions rp
            WHERE rp.store_id = v_store AND rp.role_id = p_role_id ORDER BY rp.permission_key))));
  DELETE FROM public.store_roles WHERE id = p_role_id AND store_id = v_store;
END;
$$;

REVOKE ALL ON FUNCTION public.rbac_require_owner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_store_role(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_store_role(uuid, uuid, text, text, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_store_role(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rbac_require_owner(uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.create_store_role(uuid, text, text, text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.save_store_role(uuid, uuid, text, text, text[]) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.delete_store_role(uuid, uuid) TO service_role, store_api;
COMMENT ON FUNCTION public.create_store_role(uuid, text, text, text, uuid) IS 'perm:OWNER';
COMMENT ON FUNCTION public.save_store_role(uuid, uuid, text, text, text[]) IS 'perm:OWNER';
COMMENT ON FUNCTION public.delete_store_role(uuid, uuid) IS 'perm:OWNER';
