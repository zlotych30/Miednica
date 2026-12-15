# Performance audit

Initial source audit, not a measured benchmark. Preserve radio synchronization, listener presence and chat delivery until dedicated tests exist.

- Background effects: two requestAnimationFrame loops; braziers: one. Browsers normally throttle hidden tabs; measure before adding lifecycle changes.
- Radio: refresh 3s, admin 10s, presence 15s, progress paint 250ms, sync 2s, telemetry 1s. These are callback cadences, not necessarily network requests. Do not change blindly.
- Chat: refresh 10s, clock 1s.
- WOM activity: refresh 60s, direct upstream then proxy fallback. Prevent overlapping refreshes while an earlier request is pending.
- GE: one fetch on init; direct upstream currently returns full dataset. Evaluate existing filtered Worker endpoint separately, preserving fallback.
- Baseline required: desktop/mobile network requests and bytes, main-thread time, frame rate, visual screenshots. Existing browser smoke tests use blocked external APIs and are not production benchmarks.

## GE filtered endpoint
Header widgets now prefer /api/ge-prices (four tracked items, existing 60-second cache) and retain direct Wiki fallback for errors or incomplete data. Formatting unchanged. A failed proxy may add up to eight seconds before fallback; production byte savings and latency not yet measured. Browser fixtures cover proxy and fallback.

## Radio progress DOM writes
Compare displayed time and width before writing. Retains 250 ms cadence and original formulas; no playback, polling or telemetry changes. MutationObserver fixture checks identical values do not mutate DOM and changed values still render. CPU savings not yet measured.

## Current track metadata
Avoid identical title writes and non-admin text replacement. Admin action buttons still rebuild as before to preserve handlers; role downgrade removes them. Fixture tests unchanged text identity and role transitions. No polling changes.

## Snow canvas resize
Skip canvas backing-store resets on resize events when viewport dimensions are unchanged. Actual dimension changes still resize normally; particles, frame cadence and drawing unchanged. Browser fixture observes width/height mutations. No measured CPU/GPU improvement claimed.

## World canvas frame allocations
Replace the five boss-position array and map allocation inside renderFrame with equivalent scalar multiplications. Coordinates, order, drawing and frame cadence unchanged. This is a small allocation reduction, not a measured frame-rate improvement.

## Repeatable local measurement
Browser CI now records one-second animation-frame sample, DOM element count, local resource count/transfer bytes, navigation timings and viewport screenshot per desktop/mobile project. Results are uploaded in browser-evidence. External requests are blocked, APIs are not live, reduced-motion is enabled and shared CI hardware varies. This is diagnostic evidence, not a production benchmark or a before/after comparison. No arbitrary FPS threshold.
