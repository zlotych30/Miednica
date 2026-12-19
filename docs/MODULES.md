# Module map — initial inventory
Baseline: 5d42b90e88e83ad34534d79c040eb43ce65fef94 on member-rank-news-ticker.
This is a preliminary source inventory, not a fully verified dependency graph. See public/ARCHITECTURE.md for existing detailed contracts.

| Domain | Browser files (under public/) | Server / dependencies |
|---|---|---|
| Shell and theme | index.html, js/site.js, css/site.css, css/osrs-skin.css, css/responsive-scale.css, js/responsive-scale.js | Worker assets; OSRS_CORE |
| Radio | js/radio.js, css/radio.css | /api/radio*, /api/admin/status, YouTube, RuneLite; #mennicaRadioDock |
| Radio bans | radio-banned.html, js/radio-bans.js, css/radio-bans.css | protected Worker routes; DJ/admin |
| Chat | js/chat.js, js/chat-commands.js, css/chat.css | /api/chat, OSRS_CORE, OSRS_TABS.news; #osrsChat |
| Achievements | js/clan-achievements.js, css/clan-achievements.css | /api/clan/achievements*, /api/clan/drops/*, admin deletion |
| Coffer | js/clan-coffer.js, css/clan-coffer.css | /api/clan-coffer, /api/admin/status; #clanCoffer |
| Roster / shared ranks | js/clan-ranks.js, css/clan-ranks.css, js/clan-roster.js, css/clan-roster.css | GET/POST /api/clan/roster; static public/clan-members.json fallback; admin-approved RuneLite pairing for writes |
| Discord events | js/discord-event-board.js, css/discord-event-board.css | /api/discord/events and webhook; separate from radio Discord |
| WOM | js/wom-leaderboard.js, js/wom-activity.js, js/wom-name-changes.js, css/wom-activity.css | WOM integrations; /api/wom/activity, /api/wom/name-changes |
| GE | js/ge-widgets.js | OSRS_CORE; external prices |
| Tabs/calculators | js/tabs.js, js/tabs-*.js | registry -> tab modules -> tabs-finalize.js -> tabs-ui.js; chat consumes news |
| Visual effects | js/background-effects.js, js/braziers.js, js/header-actors.js, js/seasonal-popups.js, js/tbow-popup.js | shell and theme; animation lifecycle |
| Administration | admin.html, worker.js | admin/DJ sessions and protected routes |
| Backend | worker.js, wrangler.jsonc, schema.sql, migration_*.sql | Cloudflare Worker, D1, assets, external integrations |

## Confirmed coupling / risk
- radio.js refreshAdmin calls window.OSRS_AUTH_CHAT.setDJChatAccess; preserve behavior before extracting a shared auth contract.
- radio.js has 3s refresh, 10s admin refresh and 15s presence timers. Do not change cadence before synchronization tests.
- site.css contains chat and roster styles despite separate chat.css; preserve cascade before moving rules.
- index.html loads scripts in a specific order; tabs registry/finalizer is an explicit dependency.
- worker.js combines routing, auth, database and integration logic. Extract one route family at a time; preserve routing precedence and asset handling.
- Root and public copies of clan-members.json and osrs-skin.css require source-of-truth investigation before deletion.
- The draft Java plugin is a separate project; do not change it during website refactoring.

## Next inventory steps
Record exact DOM IDs, public globals, event payloads, localStorage keys, endpoints, database table ownership and initialization/cleanup per module. Mark unknowns until verified. Move documentation outside public only after confirming references and deployment behavior.

## Boss tygodnia
`#mennicaBoss`, `public/js/boss-week.js`, `public/css/boss-week.css` replace the GE row. `/admin/boss-tygodnia` and `/api/boss-week` are owned by `src/routes/boss-week.mjs`. See docs/BOSS-WEEK.md.

## Radio presence sharing preparation (optimization/request-reduction)
- `public/js/radio-presence.js` retains the 45s active-tab bookkeeping. The additional `reportSharedHeartbeat({storage,locks,key,clock,readEnabled,send})` helper is not called in the existing radio UI yet. The future caller must use a key scoped to the current listener client ID, update tab registration before reading aggregate enabled state, and invalidate cached results for explicit power/lifecycle transitions.
- Only a successful response with a valid count and matching boolean enabled state may be reused for less than 15s from request start. No permanent leader; missing, denied or busy locks and unavailable storage use independent requests. Failure is not cached. Concurrent requests and lifecycle events can still cause extra API requests; the target of 4 periodic requests/minute per browser is not yet measured.
- Existing heartbeat, 45s server expiry, explicit power and pagehide behavior, D1 and RuneLite contracts are unchanged. Before integration, verify recovery from a throttled or closed tab, last-tab departure, simultaneous enable/disable, stale cache invalidation, count updates and Chrome/Firefox behavior. New browser scenarios cover the helper; execution pending.

## Staging realtime profile
`scripts/build-staging.mjs` builds to `dist/staging-public`; `off` retains ordinary HTML, `radio-chat` injects only radio/chat public invalidation flags and their dependencies before existing modules. Production build and source HTML are unchanged. The actual Worker local rehearsal uses synthetic D1 via `wrangler.staging.local.jsonc`; never deploy this configuration.

## Exact heartbeat count (experimental, opt-in)
- `src/routes/radio-listeners.mjs`: `RADIO_EXACT_COUNT_BATCH="true"` atomically performs the existing presence mutation, deletes rows older than the existing 45-second cutoff, then counts every remaining row with unfiltered COUNT(*). This avoids a filtered index scan if native D1 reports a fast-path saving. No cached counter, special schema, trigger or migration. The existing listener table is the only source of truth; an atomic batch prevents another request writing between cleanup and count. Other readers and all announcement/queue logic are unchanged.
- Flag absent/false uses the exact previous SQL sequence, including its filtered COUNT. No deployment configuration changes or activation. Rollback requires only setting the flag false (or reverting the code); no records need rebuilding.
- `tests/d1-local/heartbeat-audit.mjs` compares native metadata (not billing), ready on/off, exact on/off/rollback, joins, duplicates, expiry, last listener, concurrent mutations above the plugin cap. Production enablement requires real D1 measurement and unchanged RuneLite/YouTube staging tests. No assertion that WRITE usage improves: indexed timestamp writes remain.
