# Sprint 9 PM feedback: three delivery slices

Source: [Feedback_After_Form_MVP, Sprint 9](https://docs.google.com/document/d/12VaEqLJVS3XrtKm_DGfwFvXRPTr8ZHkq_v1rlUPQpD8/edit). Reviewed the eight notes in that tab against current `main`.

| PM note | Slice | Acceptance check |
| --- | --- | --- |
| Tester cannot drive a full meeting journey alone | 1: Entry and onboarding | Dedicated testers can rehearse request, response, time, meeting, reflection, and follow-up without writing live data; the live panel links to the real next action. |
| `ment-labs.com` should show the public site, `/login` the form | 1: Entry and onboarding | Guest `/` and `/welcome` show the public page; sign-in is at `/login`. Already implemented; keep a browser regression check. |
| Left profile type/style differs from the app | 2: Profile and access | Identity and facts use the app's type scale and spacing on desktop and mobile. |
| Description is hidden behind an info button | 2: Profile and access | The bio appears below the identity facts by default. |
| An info button opens an odd profile popup | 2: Profile and access | The reflection detail opens in the standard dialog with keyboard focus and close behavior. |
| Scraping risk and passive signup | 2: Profile and access | Keep invitation/request access; bound member disclosure across directory and profile paths without breaking normal browsing. |
| Meeting completion/reflection is unclear | 3: Conversation lifecycle | Both participants see an explicit next step from request through private reflection and follow-up, including a no-show path. |
| Delete chat reportedly fails; graph lacks shared-skill clusters | 3: Conversation lifecycle | Verify delete in the live inbox; provide opt-in synthetic graph data with at least five people per cluster, with cleanup. |

Ship and merge the slices in order. Each PR must pass `npm run check`, relevant browser journeys, and GitHub CI before the next slice is based on `main`.

## Delivery record

- Slice 1 merged as [PR #112](https://github.com/Santonastaso/ment/pull/112). Guest routing, onboarding guidance, and the tester-only full-journey rehearsal passed browser and release checks.
- Slice 2 merged as [PR #113](https://github.com/Santonastaso/ment/pull/113). Profile presentation, standard reflection dialog, and guarded member lookups passed database, browser, and release checks.
- Slice 3 verifies actual inbox deletion, makes both participants' next meeting action explicit, rejects stale proposed times and conflicting no-show transitions, and adds reversible synthetic graph clusters. Its acceptance tests cover request, acceptance, scheduling, both reflections, cancellation, and cleanup.
