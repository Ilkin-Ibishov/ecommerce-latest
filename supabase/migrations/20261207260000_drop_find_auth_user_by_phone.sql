-- Per-store auth, last step: sign-in, staff creation and bootstrap now find Auth users by their per-store
-- internal email (find_auth_user_id_by_email). Auth users no longer carry a phone, and a phone is not a
-- store-scoped key, so this project-wide phone lookup has no callers and is removed.
DROP FUNCTION public.find_auth_user_by_phone(text);
