# Repository Guide

- Install from the lockfiles with `npm ci`; run the app with `npm run dev`.
- Run `npm run check` before opening a pull request.
- Run `npm run test:browser` for user-flow changes. For model/prompt changes, also run the opt-in `npm run eval:ai` with synthetic data and the deployment's model; see `docs/TESTING.md`.
- UI/UX release gate: verify changed journeys end to end in desktop Chromium and narrow, touch-enabled WebKit before merging. Run `npx playwright test -c playwright.responsive.config.mjs`, add or update regressions, record the results for the candidate revision, and require all CI/CD checks to pass. Physical iPhone Safari testing is optional extra coverage, not a merge or release gate. If any check finds a real device or viewport regression, fix it before shipping. See `docs/UI_RELEASE_CHECKLIST.md`.
- Make every database change in a new Supabase migration. Preserve RLS and test with dedicated accounts.
- Keep service credentials out of client code, logs, prompts, and fixtures.
- Preserve the configured production release gate. Production migrations and function deployment run through GitHub Actions.

## Code Review Rules

- Prioritize auth and RLS bypasses, exposure of member data, unsafe migrations, and broken onboarding or messaging flows.
- For agent or prompt changes, check that the configured website language is respected and that a new user request can replace an earlier goal.
- Report only actionable findings with a concrete failure path and severity.
