# UI release checklist

Do not merge a user-facing change unless its affected journeys work on desktop and a narrow, touch-enabled phone viewport and all required CI/CD checks are green.

## Required

- Run `npx playwright test -c playwright.responsive.config.mjs`. The required CI build runs desktop and compact Chromium and narrow touch WebKit. Add or update regressions for affected journeys; generic build success is not a substitute.
- Verify the same changed journeys with synthetic or tester data on the candidate revision. Check keyboard-open states where relevant, long names or translations, and applicable disabled, loading, empty, error, and completion states. Confirm nothing is clipped, obscured, or trapped by focus.
- Record the candidate revision, browser and viewport, changed journeys, and results in the PR. If required evidence is missing or a check fails, fix and recheck before merging.
- After merge, verify that the live domain serves the tested revision and production checks pass before reporting the release.

## Optional physical-device smoke test

Real iPhone Safari is useful extra coverage, especially for iOS keyboard and viewport behavior. Record it as physical-device evidence only if it was actually run. A missing physical-device test does not block merge or release; a known device regression still must be fixed before shipping.
