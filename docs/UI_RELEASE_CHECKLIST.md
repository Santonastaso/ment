# UI release checklist

A user-facing change is not ready to ship until the same changed journey works on both mobile and desktop. No release on the strength of a screenshot, green build, or resize alone.

- Run `npx playwright test -c playwright.responsive.config.mjs`. Desktop Chromium and narrow, touch-enabled WebKit are part of the CI build check. Add or update tests for every affected journey.
- On a preview of the candidate commit, check desktop and **real iPhone Safari**. Use synthetic/tester data, not production member records. Test at a narrow phone size, with the keyboard open when relevant, and with long names or translated text. Confirm no clipped text, obstructed controls, horizontal scroll, or focus traps. Check disabled, loading, empty, error, and completion states when they apply.
- Record the preview commit, devices, changed journeys, and results in the PR. If evidence is missing, keep the PR in draft. If either viewport breaks, fix it and recheck both before merging. Never bypass the configured release gate or promote a failed build.
- After merge, check that the live domain is serving the tested revision before announcing the release.
