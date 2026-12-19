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
- Unfiltered COUNT(*) in an atomic batch was tested at commit 97416ca; D1 still charged the same rows as filtered COUNT, so it was not a cost optimization.
- `src/routes/radio-listeners.mjs`: `RADIO_EXACT_COUNT_SCHEMA_READY="true"` atomically performs the existing presence mutation, deletes rows older than the existing 45-second cutoff, then reads the singleton counter maintained by AFTER INSERT/DELETE triggers. Ordinary heartbeat UPSERT UPDATE does not trigger an increment. All current production writers were inspected: the listener handler uses UPSERT and DELETE, and pairing, queue and skip routes only delete expired rows. No changes to those routes or to announcement, response, invalidation and queue logic.
- Optional schema in `scripts/radio-exact-count-schema.mjs`, outside automatic migrations: run all exported statements in one D1 batch on an isolated database, verify singleton equals COUNT(*), then optionally set flag. Do not use INSERT OR REPLACE, DROP, direct counter writes or bypass triggers on this table (REPLACE may suppress delete triggers; not used by current production writers). Reconcile via the same atomic schema batch after any out-of-band restore and verify count before enabling. Never activate without schema and compatible writers.
- Rollback: unset/false the flag to use the exact previous filtered COUNT regardless of stored counter. Triggers may remain to keep it current; optional removal only after all flag-enabled Workers are stopped, in a separate reviewed procedure. No deployment configuration changes or activation.
- Native audit compares local D1 metadata for 1/10/25/50/100, ready/on/off/rollback, bootstrap/reapply, expiry, duplicate, direct external delete, last listener and concurrent changes above RuneLite announcement cap. Additional trigger writes on joins/leaves are expected. Steady state must not incur extra writes. No billing or production readiness claim.

## Native D1 write-index experiment (test only)
- `tests/d1-local/heartbeat-write-audit.mjs`: compares exact timestamp index vs explicit 30s/60s coarse bucket index. The unindexed precise timestamp is always written; a separate indexed bucket is changed only on boundary crossing. Atomic paired UPDATE/UPSERT, exact cutoff predicate (strictly older than 45s), trigger-maintained count. Measures synchronized and evenly staggered listeners over eight rounds at 15s for 1/10/25/50/100. Checks exact boundary, duplicate/out-of-order updates, direct expiry/leave and reconnect. Experimental fixtures only, no route changes or schema deployment. D1 read and write tradeoff must be measured before considering integration; existing API consumers still use precise indexed timestamp conditions and would need separate review. No billing claims.
- Fourth profile (width=-1): remove only the synthetic expiry index, maintain a conservative minimum timestamp in the existing synthetic count singleton. Insert/backdated update triggers keep the lower bound safe; the atomic cleanup checks it before scanning and re-computes the exact min only when needed. This is not a cache of listener presence; precise last_seen and 45s expiry remain authoritative. Tests include backdated writes. No change to production code or schema; integration requires checking all direct cleanup/read paths and rollback including recreating the timestamp index.

## Guarded exact listener expiry — optional implementation
- `src/storage/radio-listener-expiry.mjs`: shared cleanup used by heartbeat, radio queue, skip (both plugin and website), queue-skip and pairing. Original precise timestamp and strict older-than-45s deletion unchanged; status, response and announcements unchanged. Existing filtered counts and identity checks in other consumers deliberately retained to avoid changing concurrency semantics.
- Guard used only when both `RADIO_EXACT_COUNT_SCHEMA_READY` and `RADIO_EXPIRY_SCAN_GUARD_READY` equal "true". Singleton holds a conservative lower bound (not a cached active count), reduced by insert/backdated triggers. If it is older than cutoff the atomic batch purges and recomputes min; if singleton is missing, cleanup scans conservatively. Missing schema is a configuration error. Other writers using ordinary DELETE remain safe.
- Local candidate activation: atomically apply exactListenerCountSchema, then expiryGuardSchema, verify lower bound <= MIN(last_seen) and count = COUNT(*), then expiryGuardRemoveIndex from `scripts/radio-expiry-guard-schema.mjs`. No automatic migration or production config change. For later staging rollout only, quiesce or coordinate writers during schema operations; audit that no REPLACE, direct counter writes or bypassed triggers exist. Verify schema before flag enablement. Rollback: disable guard on every worker first, keep exact counter flag as desired; execute expiryGuardRollback atomically to restore timestamp index, remove optional triggers/table. Original API is preserved even if old index temporarily absent, with higher read cost.
- Guard schema uses separate singleton to keep previous exact-count schema untouched. New actual handler audit compares indexed/guarded/rollback 1/10/25/50/100, expiry boundary, backdated writes, missing singleton, concurrent changes and queue cleanup. Isolated full Worker CI adds guarded profile; default legacy and migrated remain unchanged. No production or real plugin login is implied.

## Combined local capacity audit
- tests/realtime-load/metered-worker.mjs is test-only; wraps actual Worker D1 statements/batches with row metadata, emits test-only HTTP headers. First uses all() to obtain metadata (may overread unless unique/limited). The five-user-size load matrix uses same latest code, fallback polling/indexed listener count baseline then healthy WebSocket/exact guarded count and no timestamp index. Both windows exclude startup; records include radio/chat/heartbeat, separately outage/recovery. No production config, access or billing claim. Other page modules, real playback, actual RuneLite traffic and DO billing are excluded.
