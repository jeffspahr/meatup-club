# Technical debt backlog

Reviewed against [main at 6677e18](https://github.com/jeffspahr/meatup-club/commit/6677e18054967ec05e4cf46902bc1cf6c55f0576) on 2026-12-25. The [application checks for #421](https://github.com/jeffspahr/meatup-club/actions/runs/51760115479) passed, including type generation, TypeScript, and the dark-mode tests.

## Database and route types

- [ ] **User queries.** [db.server.ts](../app/app/lib/db.server.ts) exports `D1Database` as `any`. Use the Workers D1 type and declare the row shapes returned by the user lookups. Check the OAuth callback, invitation, and re-login tests.
- [ ] **Poll choices.** [The admin polls loader](../app/app/routes/dashboard.admin.polls.tsx) stores restaurant and date results in `any[]` arrays. Type both queries and let those types flow into the selection and rendering callbacks. Verify that admins can still override either winning choice.
- [ ] **Activity reporting.** [The analytics page](../app/app/routes/dashboard.admin.analytics.tsx) uses `any` for activity rows and summary results. Type the queries in [activity.server.ts](../app/app/lib/activity.server.ts) and remove the corresponding callback annotations. Check filtering and the activity summaries.

Run `npm run typecheck` and `npm run test:run` from [app/](../app/) after each change.
