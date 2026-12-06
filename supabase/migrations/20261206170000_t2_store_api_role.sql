-- T2: the role the API uses for store-bound requests (docs/design-notes/multi-tenancy-t2.md §2).
-- NOLOGIN: only PostgREST reaches it, through `authenticator`, from a signed JWT whose `role`
-- claim is `store_api` and whose `store_id` claim names the store. NOBYPASSRLS: RLS decides.
-- Table grants and policies for this role arrive with the RLS migrations that follow.

CREATE ROLE store_api NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT store_api TO authenticator;
GRANT USAGE ON SCHEMA public TO store_api;
