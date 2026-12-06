# Reproducible database S3a: second independent audit, and what was done

Range: `0533ee3..9f4e749`, without `docs/` and `prompts/`. Date: 2026-12-01. The first audit
(`reproducible-database-s3a-audit.md`) covered everything up to `0533ee3`.

The `auditor` agent had a clean context: the spec, the diff, and the invariants and house rules. It was
told not to read the design notes, audit notes or prompts, and not to use Docker, the Supabase CLI or
any hosted service. It reported that it made no changes. This file is the orchestrator's summary.

**Verdict: FIX.** No blocker. Two major findings and eight minor ones. **All ten are fixed** in round 6
(`b8bfc30`, `a67fe03`, `9906ef7`, `5256865`) and its fix (`a978d2a`). The proofs are in
`reproducible-database-rebuild-notes.md`, "Round 6". No second clean-context audit of the fixes was run.

"Auditor" below says how the auditor found it. "Orchestrator" says what the orchestrator checked itself,
before or after the fix.

| # | Finding | Auditor | Orchestrator | Fix |
|---|---|---|---|---|
| 1, major, unlikely | Port 5000 was checked only before the seed and build, and any server that answered `/api/healthz` counted as ours. If another server with **hosted** credentials started meanwhile, the admin's sign-in went to it. That could create or change a hosted user, but not make it an admin | reproduced the requests with stubs; the writes by reading | before: read the single early check and the `Server listening` log line. After: two race tests, and the other server received nothing | check the port again just before starting, and send nothing to it until our own log says `Server listening` |
| 2, major, very unlikely | `DOTENV_CONFIG_PATH` with `DOTENV_CONFIG_OVERRIDE` passed the filter, so the seed could write to a hosted project | reproduced the URL change; the writes by reading | before: both names pass the filter, and dotenv 16 reads them. After: the URL stays local, and the control without the filter changes it | filter `DOTENV_` |
| 3, minor | `no-silent-skips-in-migrations` missed `drop if exists` on a qualified table, `duplicate_object` handlers, catalog counts, `to_regclass` and a comment with an apostrophe, and it reported text inside some block comments | reproduced | reproduced all but the apostrophe case before the fix; its unit test covers that now | new patterns, and one scanner for comments |
| 4, minor | A second push to `main` cancelled the first one's replay | by reading | by reading only | cancel only for pull requests; each push and manual run has its own group |
| 5, minor | D5 rolled back before the two deferred payment checks ran, so it could pass when no cash sale could commit | by reading | before: read both triggers. After: in two mutations, the old assertion passes and the new one fails (`ST027`) | run the deferred checks in D5 |
| 6, minor | The default-rows migration did not name every row left out | by reading | the header was compared with the archived insert; only comments changed | name them all, with reasons. The file was not on `main` and had not been applied to the hosted project |
| 7, minor | The `'image/*'` unit test passed without the protection it names | reproduced | after: it fails with a careless regex, and a new one-line test also fails without the quote and semicolon limits | stronger test input, plus a one-line case |
| 8, minor | A failed `start` hid SQL errors that contain the word `key` | reproduced the filter on sample output; that `start` is where they appear is unverified | after: a copy with a failing `start` shows the error | hide values, not lines (see below) |
| 9, minor | Store commands followed `SUPABASE_WORKDIR` | by reading | after: `status` follows it without `--workdir .`, but not with it, and the whole script passes with it set elsewhere | add `--workdir .` |
| 10, minor, optional | Some pull requests could break the replay without starting it | by reading | by reading only | more paths |

**Finding 8's first fix could show two local S3 keys.** The round 6 prompt asked for values only after
`:` and `=`, but for a person or in CI, the CLI prints a table. The old filter had dropped those lines.
The first check missed it, because the CLI prints another format when it detects an AI agent. With
`--agent no`, both keys of the **local** stack were still visible after redaction. The keys were never
printed in the test or committed. No run of this unpushed version in CI exists. Fixed in `a978d2a`, with
a permanent test.

**What the auditor checked and found sound** (by reading unless marked):
- Every data write in the archived chain was compared with the new migration. Every restored value
  matches, and the only later delete (`free_delivery_threshold`) is respected.
- The assertions removed from the seven store tests caused no loss of behaviour coverage that it found.
- It found no path from a failed step to exit code 0, except finding 9, where every step could pass on
  the wrong chain. It found no key printed on the normal paths.
- The control-plane move left no old path outside documents and prompts (reproduced). Snapshot counts
  match the SQL. Every invariant passes with 0 hits on the audited commit (reproduced).

**Left as known limits:**
- A server bound only to one address could still start after the second port check and before ours has
  the port. Both race tests use a server on all addresses, so this was not tested.
- On Linux, a `SIGTERM` sent only to the script may leave the API server running (by reading). The next
  API run would stop at the port check.
- Two rebuilds at once would reset the same local database. Remote Docker hosts and contexts were not
  tested.
- The comment scanner does not know dollar quotes or `E'\''` strings. An odd apostrophe in one can make
  it treat later text as a string, or a later string as code. If that string contains a comment marker,
  the code after it can be hidden. Dynamic SQL and `create or replace` are also not seen.
- `redactText` knows names, JWTs, `sb_` keys and URL passwords. A secret in another form would not be
  hidden.

**Not verified by the auditor:** anything that needs Docker, Postgres, the CLI, GitHub or the hosted
project. It also did not run the typecheck or the unit tests.
