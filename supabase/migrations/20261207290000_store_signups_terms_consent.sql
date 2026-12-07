-- Records that the owner accepted the platform Terms and Privacy Policy when signing up.
-- Both columns are nullable on purpose: rows created before this migration have no recorded consent.
-- New sign-ups always set both (public-signup route refuses a sign-up without accepted terms).
ALTER TABLE public.store_signups
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN terms_version text;
