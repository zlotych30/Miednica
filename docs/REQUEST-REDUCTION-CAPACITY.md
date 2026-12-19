# Capacity and rollout gate — local evidence, 2026-12-19

Scope: optimization/request-reduction only. No production deployment, changes to RuneLite, or production data access. This is a capacity estimate, not a billing report or deployment approval.

## Measured HTTP and recovery

Native audit commit [a5f1fab](https://github.com/zlotych30/Miednica/commit/a5f1fab2f07b957a55b0a56e5349a41fb6e82ff0), [five independent native CI jobs](https://github.com/zlotych30/Miednica/actions/runs/50498568387). Each profile runs 65 seconds with actual local Workerd, migrated local D1 and WebSocket. The baseline uses the fallback schedule, not the complete historical site. Startup excluded. Heartbeat remains enabled.

| Active listeners | Before HTTP | Healthy HTTP | Reduction | Healthy HTTP/hour* | 100k HTTP reached after* |
|---:|---:|---:|---:|---:|---:|
| [1](https://github.com/zlotych30/Miednica/actions/runs/50498568387/job/155816559300) | 31 | 9 | 70.97% | 498 | 200.62 h |
| [10](https://github.com/zlotych30/Miednica/actions/runs/50498568387/job/155816559314) | 320 | 90 | 71.88% | 4,985 | 20.06 h |
| [25](https://github.com/zlotych30/Miednica/actions/runs/50498568387/job/155816559330) | 781 | 225 | 71.19% | 12,462 | 8.02 h |
| [50](https://github.com/zlotych30/Miednica/actions/runs/50498568387/job/155816559346) | 1,585 | 477 | 69.91% | 26,418 | 3.79 h |
| [100](https://github.com/zlotych30/Miednica/actions/runs/50498568387/job/155816559084) | 3,053 | 1,000 | 67.25% | 55,385 | 1.81 h |

*Linear extrapolation of one short healthy sample, assuming uninterrupted activity and no other traffic. 200.62 h is cumulative usage, not a prediction across daily quota resets. WebSocket upgrades, other endpoints, plugin traffic, actual browser playback, CPU, cloud cache, and traffic bursts are excluded. Not a forecast of the actual bill.

At 100 users the controlled socket interruption lasted 11.359 s and generated 538 HTTP requests, without HTTP errors. The test recorded 500 attempts, of which 200 opened sockets, with remaining attempts directed to a synthetic loopback 503 endpoint. No actual Cloudflare traffic. All clients recovered; measured group fanout duration was 794 ms (not a per-client percentile). Healthy HTTP p95 at 100 users was 724.5 ms vs 695.7 ms baseline; savings do not imply lower latency.

## Distinct Cloudflare quotas

Official references, reviewed 2026-12-19:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [pricing](https://developers.cloudflare.com/workers/platform/pricing/): Free 100,000 Worker requests/day; reset at midnight UTC. Initial incoming WebSocket upgrade is a request; subsequent messages are not additional Worker HTTP requests. Static assets have separate treatment. Measure CPU as well.
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/): Free 5 million rows read/day, 100,000 rows written/day, 5 GB storage. Index updates can increase charged rows written. SQL statements and rows are different metrics.
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/): Free SQLite-backed DOs have separate 100,000 request/day and duration quotas. Measure DO requests, active GB-seconds, SQLite usage and hibernation; do not infer them from Worker HTTP counts.

At 100 active listeners the steady heartbeat interval alone implies 24,000 enabled heartbeats/hour (100 * 3600 / 15). Indexed updates may charge more than one row per heartbeat. The isolated native heartbeat route audit records SQL metadata for 1/10/25/50/100 listeners with runtime schema initialization on/off/on. It uses a steady listener set, includes the existing last_seen index and verifies response and persisted timestamp. It excludes joins/leaves, expiry and event creation; local D1 metadata is not the billing dashboard.

## Gate before any production change

- [x] Local native load and reconnect for all five sizes.
- [x] Local backend regression at tested load SHA: [151 tests](https://github.com/zlotych30/Miednica/actions/runs/50498568312/job/155816559026).
- [x] Native full Worker legacy and migrated contract profiles: [CI](https://github.com/zlotych30/Miednica/actions/runs/50497989464).
- [ ] Record the new heartbeat D1 audit result and compare exact rows read/written (including actual cloud measurements in isolated staging).
- [ ] Record browser CI completion at current code, and actual unmodified RuneLite client + YouTube playback on staging.
- [ ] Confirm deployed SHA, schema, backup/restore, real plan and available quota in owner dashboard; use separate staging Worker/D1/DO and no real webhook secrets.
- [ ] Measure daily and peak Worker requests, DO requests/duration, D1 row usage and actual plugin traffic. Suggested capacity budget: keep projected daily usage under 80% of each applicable free quota including fallback and all other routes; this is a proposed threshold, not Cloudflare policy.
- [ ] If any budget fails, agree on further optimization or a suitable plan before rollout. Do not silently lengthen heartbeat TTL/interval, remove announcements or change plugin behavior.
- [ ] Owner explicitly approves staged rollout and rollback procedure in REQUEST-REDUCTION-ROLLOUT.md.

No production readiness claim is made. Local tests cannot establish the remaining external prerequisites.
