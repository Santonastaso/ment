# Client pilot release gate

This is a checklist, not a statement that production has passed. Run it on a
separate staging Supabase project with dedicated student, alumnus, and admin
accounts before inviting client users. Do not test destructive flows on live
member records.

## 1. Required configuration

- In Supabase staging and production, set `RESEND_API_KEY`,
  `NOTIFICATION_FROM_EMAIL` (a sender on a verified domain), and `APP_ORIGIN`
  (the HTTPS website origin, without a trailing slash). Email delivery fails
  closed if any are missing.
- In GitHub Actions secrets, set `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` for release configuration and the notification worker.
  Set `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF` for migrations and
  function deployment. Keep service-role credentials out of the client build.
- Populate real `profiles.notification_email` values for pilot identities using
  placeholder login addresses. Verify recipients before enabling dispatch.
- Configure the GitHub `production` environment with required reviewers.
  Require GitHub Actions checks `merge-readiness` and `recovery-drill`
  on protected `main`. Require the branch to be up to date and disallow
  bypasses; do not treat missing, skipped, pending or failed checks as green.
- In Vercel's Deployment Checks, require the GitHub Actions
  `production-readiness` check for production. Do not remove any existing
  check until this one is configured. The conditional `release-supabase`
  job alone is not a fail-closed gate: it can be skipped. Verify the dashboard
  settings and confirm a pending or failed check cannot move the production
  alias before treating this setup as enforced.
- Notification delivery runs from a five-minute database cron. After applying
  migrations in each project, call the service-role-only
  `configure_notification_worker_url` RPC with that project's own HTTPS
  Supabase URL. The production release workflow does this automatically;
  staging setup must do it explicitly. An unconfigured scheduler sends nothing.
- Before broad invitations, verify `RESEND_API_KEY`, sender domain, and
  notification recipients. A changed notification address remains inactive
  until the member confirms its link.
- Leave the GitHub Actions variable `CALENDAR_SYNC_ENABLED` unset until the
  calendar provider secrets are set and the repository has `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY`. Set it to `true` only after a successful manual
  `calendar-sync` run to enable the 5-minute schedule.

## 2. Staging verification

1. Run `npm run check`. Resolve remaining untranslated strings before a French or
   Italian client rollout; `check:i18n -- --strict-translations` reports all
   unchanged English and blank values.
2. Apply migrations to staging, configure its scheduler URL, deploy all Edge
   Functions, and invoke its notification worker with staging credentials.
   Confirm one new request reaches the mentor,
   one acceptance reaches the requester, and both meeting participants receive
   one reminder. Confirm canceled or rescheduled meetings do not send an old
   reminder. Check the scheduled worker calls staging's endpoint, reject a
   fabricated service-role bearer, and verify that an unconfirmed notification
   address receives no mail.
3. Test invitation, onboarding, discovery, request, acceptance, chat,
   scheduling, decline, capacity limits, and logout with dedicated accounts.
   Check both mobile and desktop, keyboard navigation, empty states, and error
   recovery. `npm run test:browser` automates the frontend journey using
   isolated fixtures (see `TESTING.md`); this does not replace staging
   verification with real Supabase auth and data. Record that result before promotion.
4. Decide whether `.ics` calendar invites are enough for the pilot. Google and
   Microsoft sync require their OAuth applications, scopes, and secrets.
5. Test discovery with a representative full-size synthetic cohort. Confirm
   relevant people beyond the pilot pool are found, follow-ups reach new
   people, and latency/provider spend remain within the launch budget.

## 3. Production promotion

1. Require a green CI run and approved member-data/privacy sign-off. Verify
   Supabase Auth redirects include the production domain and reset route.
2. Merge to `main`. CI runs secret scanning, build/tests, and a fresh local
   Supabase migration replay and function lint before touching production.
3. `release-supabase` applies migrations, deploys only changed Edge Functions
   (all functions when shared code changes), and checks production RLS. Vercel
   should promote the matching website deployment only after
   `production-readiness` succeeds. Check both systems report success for
   the same commit. When merges land close together, older runs skip
   `release-supabase` and fail the production readiness check; use the
   newest commit's run to verify the release.
4. Trigger `notification-outbox` once and inspect sent/failed counts. Rows older
   than two days (seven for reflections) are marked failed rather than mailed.
   Investigate any stale queue before broad invitations; the database clock
   runs once its project URL is configured.
5. Complete one real end-to-end student-to-alumnus journey on the production
   domain. Monitor the outbox, failed workflow runs, Edge Function errors, and
   client-side errors during the pilot.

## Still outside code

Approved ESSEC member data, verified notification addresses, sender-domain and
Resend credentials, calendar-provider decision/credentials, legal notice and
retention sign-off, staging accounts, and Vercel release controls require an
owner. Do not call the product client-ready until these have named owners and
the staging journey above passes.
