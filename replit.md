# Replit agent notes

This file is read by Replit's agent. The project's rules, stack and commands live in
[`AGENTS.md`](AGENTS.md); current state in [`docs/STATUS.md`](docs/STATUS.md). Do not duplicate
them here.

The database is Supabase/Postgres with RLS; schema changes are files in `supabase/migrations/`
(`supabase/AGENTS.md`). Never run migrations against a production project.
