# Concurrent first RSVP responses

The previous read followed by a plain insert failed the unique event and member constraint under concurrent submissions. The first revision still counted both responses as creations. A single transactional D1 batch now updates the matching row and inserts only when the update matched no rows. The update count also determines the activity label.

Dashboard requests without a comments field preserve the saved comment. An explicit empty field clears it. Calendar origin survives subsequent edits, and a member response clears admin override metadata.

## Verification

- Reproduced the original constraint failure and the duplicate creation labels with SQLite.
- Verified one creation and 19 updates from 20 simultaneous responses on local D1.
- Verified dashboard activity, omitted and cleared comments, calendar origin, and override handling.
- All 1,047 tests passed, along with lint, typecheck, fresh and upgraded D1 schema checks, and the production build.

No migration is needed. Revert the RSVP changes to roll back.
