# Post-Baseline D1 Migrations

Baseline policy (effective 2026-02-23):

- Use `/Users/jspahr/repo/meatup-club/schema.sql` to bootstrap new databases.
- Legacy pre-baseline migrations were removed from the active tree.
- The current baseline includes the changes represented by migrations through 2026-12-25.
- Add only forward migrations here for changes made after the current baseline snapshot.

Operational rules:

- Existing environments: apply new files in this folder with `wrangler d1 migrations apply`.
- Fresh environments: run `wrangler d1 execute ... --file=../schema.sql`. Do not replay migrations whose changes are already represented in that schema snapshot.
- Do not modify or rewrite applied migration files; add a new migration instead.

## Member meat facts (20261225)

Apply `20261225_add_meat_fact.sql` before deploying. It adds a nullable column
and assigns steakhouse one-liners only to current active members. Leave the
column in place on rollback. Do not rerun the seed after members start editing.

## Session version rollout (20260916)

Apply `20260916_add_user_session_version.sql` to existing environments before
deploying the code that uses session versions. The deployment workflow does not
apply D1 migrations automatically. The migration keeps ordinary accounts at
generation zero so existing cookies remain valid, and assigns generation one to
accounts already marked `requires_reauth = 1` so those revocations remain effective.

Keep the application PR in draft until the production migration has completed.
Confirm that `users.session_version` exists with a non-null default of zero, and
that accounts still marked `requires_reauth = 1` have a nonzero generation. Then
mark the PR ready and merge after required CI passes. Do not replay the `ALTER
TABLE` migration if the column already exists; inspect migration history first.

If rolling back the application, leave the additive column in place. Older code
does not enforce session generations, so application rollback also removes the
durable-revocation guarantee until the fixed code is deployed again.

## Admin-set names (20261221)

Apply `20261221_add_admin_name_flag.sql` before deploying the application.
Existing names continue syncing with Google until edited by an admin. Clearing a
name restores sync on the next login. Leave the column in place on rollback.

## Restaurant menu highlights (20261225)

Apply `20261225_add_menu_highlights.sql` before deploying the dashboard update.
Existing restaurants have no highlights until edited. Leave the nullable column in place on rollback.
