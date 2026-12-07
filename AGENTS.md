# Repository Guide

- Install from the lockfiles with `npm ci`; run the app with `npm run dev`.
- Run `npm run check` before opening a pull request.
- Run `npm run test:browser` for user-flow changes. For model/prompt changes, also run the opt-in `npm run eval:ai` with synthetic data and the deployment's model; see `docs/TESTING.md`.
- UI/UX release gate: verify the changed journeys end to end on desktop and a phone-sized viewport before marking a PR ready to merge; a missing check is a failure, not a pass. Run `npx playwright test -c playwright.responsive.config.mjs`, add or update regressions for the changed states, and record desktop and real iPhone Safari preview evidence in the PR. Emulation is not a substitute for the real device check. No merge or production rollout if either device fails or was not verified. See `docs/UI_RELEASE_CHECKLIST.md`.
- Make every database change in a new Supabase migration. Preserve RLS and test with dedicated accounts.
- Keep service credentials out of client code, logs, prompts, and fixtures.
- Preserve the configured production release gate. Production migrations and function deployment run through GitHub Actions.

## Code Review Rules

- Prioritize auth and RLS bypasses, exposure of member data, unsafe migrations, and broken onboarding or messaging flows.
- For agent or prompt changes, check that the configured website language is respected and that a new user request can replace an earlier goal.
- Report only actionable findings with a concrete failure path and severity.
