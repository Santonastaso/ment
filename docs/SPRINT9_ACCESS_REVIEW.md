# Sprint 9: profile access and scraping

MENT uses approved access, not open account creation. `/sign-up` redirects to
`/request-access`; school administrators provision members or send invitations.
An anonymous visitor cannot browse profiles. Authenticated members can explore
people in their own organization, but `profiles` has self-only SELECT RLS and
other member data is returned through scoped RPCs.

Directory reads are limited to 30 requests per minute, 400 per day, and 600
profile rows per rolling 24 hours. A new full-profile read consumes the same
row budget; previously known conversation and group peers remain accessible.
Repeated excess access causes a temporary restriction and an aggregate block
counter for school admins. Discovery responses are paged and redact private
fields. The knowledge graph suppresses edges supported by fewer than five
members. These controls are covered by the database and browser test suites.

This permits normal, active discovery while slowing bulk extraction and keeping
private profile data outside direct table reads. No application can prevent an
approved member from copying information they can see manually. If a school
requires zero member browsing, that is a separate access policy and should be
agreed before enabling that organization; hiding the Explorer alone would not
enforce it.
