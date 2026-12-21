-- #536 (docs/design-notes/rbac-v1.md §6.5, §12.2 A2/A5, S14, S36): one row per invited team member.
-- The API sends a WhatsApp invite when the owner adds a seller or courier, and again on "resend". This row keeps the
-- last result (sent or failed, with a short reason) and how many invites went out on the Baku business day, for
-- the limits of S14 (1 per 10 minutes, 5 per day) and the team list's invite status.
-- Isolation: store_isolation and store_api_scope as every tenant table (add_store_isolation) and the store_id
-- guards. The browser has no access; only the API (store_api) reads and writes it.
-- Applies to an empty database and to one with data: the table starts empty and no backfill is needed (a member
-- added before this migration simply shows no invite status).
-- Rollback: supabase/rollbacks/20261221090000_staff_invites.down.sql
CREATE TABLE public.staff_invites (
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  user_id uuid NOT NULL,
  last_sent_at timestamptz,
  last_status text NOT NULL,
  last_error text,
  sent_on date NOT NULL,
  sent_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (store_id, user_id),
  CONSTRAINT staff_invites_user_fkey FOREIGN KEY (store_id, user_id)
    REFERENCES public.users(store_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_staff_invites_status CHECK (last_status IN ('sent', 'failed')),
  CONSTRAINT chk_staff_invites_error_len CHECK (last_error IS NULL OR char_length(last_error) <= 200),
  CONSTRAINT chk_staff_invites_sent_count CHECK (sent_count >= 0)
);

ALTER TABLE public.staff_invites ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.staff_invites');
REVOKE ALL ON TABLE public.staff_invites FROM anon, authenticated;

CREATE TRIGGER trg_staff_invites_guard_store_id BEFORE UPDATE ON public.staff_invites
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_staff_invites_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.staff_invites
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
