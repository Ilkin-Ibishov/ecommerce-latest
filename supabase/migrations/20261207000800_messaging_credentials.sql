-- Per-store WhatsApp credentials (design note per-store-auth-whatsapp.md §D).
-- Written by the store owner, readable only by the server (service role). The token is
-- encrypted by the API (AES-256-GCM); no client policy exists and clients have no grants.
CREATE TABLE public.messaging_credentials (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('ultramsg')),
  instance_id text NOT NULL,
  token_ciphertext bytea NOT NULL,
  token_iv bytea NOT NULL,
  token_tag bytea NOT NULL,
  key_version integer NOT NULL,
  token_last4 text NOT NULL,
  sender_phone text,
  status text NOT NULL CHECK (status IN ('connected', 'error')),
  last_checked_at timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, provider),
  FOREIGN KEY (store_id, updated_by) REFERENCES public.users (store_id, id) ON DELETE SET NULL (updated_by)
);

ALTER TABLE public.messaging_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.messaging_credentials FROM PUBLIC, anon, authenticated;
