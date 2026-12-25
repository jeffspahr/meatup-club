# Meatup.Club

Private web app for organizing quarterly steakhouse meetups.

## Current Stack

- React Router 8 (SSR)
- Cloudflare Workers + D1
- TypeScript + Tailwind CSS
- Google OAuth (custom session auth)
- Resend (email + inbound RSVP webhook)
- Twilio (SMS reminders + reply RSVP)

## Repository Layout

- `app/` - Runtime application, tests, post-baseline migrations, Worker entrypoint
- `.github/workflows/` - Required CI and gated Wrangler deployment
- [schema.sql](schema.sql) - Canonical fresh-install D1 schema

## Start Here

1. Read [app/README.md](app/README.md) for setup and deployment.
2. From `app`, run:
   - `npm run dev`
   - `npm run typecheck`
   - `npm run test:run`

## Database Guidance

- Fresh install: apply [schema.sql](schema.sql) (production-aligned baseline).
- Existing environments: apply only targeted post-baseline migrations from [app/migrations](app/migrations).
- Migration policy details: [DATABASE.md](DATABASE.md).

## Notes

- GitHub Actions deploys the verified commit after Application CI passes on `main`.
- Production inventory, rollback, backup, and incident procedures are in
  [`docs/CLOUDFLARE_OPERATIONS.md`](docs/CLOUDFLARE_OPERATIONS.md).
- Route manifest is defined in [app/app/routes.ts](app/app/routes.ts).
