-- Extend public.messaging_credentials for self-hosted Evolution API v2
-- (docs/design-notes/evolution-whatsapp.md §3).
-- Preserves existing RLS (service_role only; anon/authenticated revoked) and triggers.

ALTER TABLE public.messaging_credentials
  DROP CONSTRAINT messaging_credentials_provider_check,
  ADD CONSTRAINT messaging_credentials_provider_check
    CHECK (provider IN ('ultramsg', 'evolution')),
  DROP CONSTRAINT messaging_credentials_status_check,
  ADD CONSTRAINT messaging_credentials_status_check
    CHECK (status IN ('connecting', 'connected', 'disconnected', 'error'));
