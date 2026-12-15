# Regression baseline and release gate
Status: planned; no browser, API or integration tests have been executed in this documentation commit.

Use a separate preview environment with isolated test data and secrets. Never run destructive tests against production D1 or send real Discord notifications without approval. Record baseline commit, environment, viewport, date, expected and actual result, evidence and pass/fail/not run.

| Area | Required baseline and post-change checks |
|---|---|
| Shell | desktop/mobile layout, scrolling, responsive scale, console errors, missing assets |
| Radio | playback, pause/resume, queue, volume, skip voting, earned skip, DJ controls, bans, presence, resize, collapse, cross-tab and RuneLite pairing/sync |
| Chat | send/read, commands, admin/DJ access, delete, resize, collapse, radio auth interaction |
| Achievements | load, filters, drops, collection log, image previews, protected deletion on test data |
| Coffer | read and authorized update on test data; unauthorized write rejected |
| Roster/news | member ranks, ticker, announcements, empty and error states |
| Discord | event feed, webhook authentication, duplicate delivery on isolated fixtures |
| WOM/GE | successful response, empty data, external failure, recovery |
| Calculators | each tab opens, sample calculations match baseline, switching works |
| Effects | animations, popups, reduced motion, mobile performance |
| Backend | methods, status codes, response shapes, cookies, authorization, route order, asset serving |
| Isolation | changing one module leaves unrelated DOM, styles, state and API contracts unchanged |

## Proposed automation
Add static syntax checks, DOM ID/reference checks, API contract fixtures and browser smoke/visual regression tests. Use deterministic screenshots with controlled animation and mocked external data. Test mobile and desktop. Establish a passing baseline before code extraction; do not update snapshots merely to hide regressions.

## Gate
No merge into member-rank-news-ticker or deployment until relevant tests are run and results reviewed. Missing environment/access is a blocker, not a pass. Roll back via reviewed revert of the relevant commit; backup branch backup/pre-refactor-2026-12-15 preserves original code, not database contents.
