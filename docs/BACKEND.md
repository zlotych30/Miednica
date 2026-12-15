# Backend module boundaries

worker.js remains the Cloudflare Worker entry point and owns routing. Preserve all HTTP contracts, D1 queries and authorization checks during extraction.

## Warsaw calendar
src/warsaw-calendar.mjs exports getWarsawWeekBounds(now) and getWarsawMonthBounds(now). These are pure calendar calculations with an optional epoch-millisecond clock input and return UTC epoch-millisecond start/end bounds for Europe/Warsaw. Existing algorithms are moved unchanged. Unit tests cover daylight-saving transitions. No database or network access.

## Authentication primitives
src/auth.mjs owns cookie parsing and formatting, SHA-256, PBKDF2 password derivation, and server-side admin/DJ session checks. Existing SQL, cookie attributes, iteration count and role precedence are unchanged. Login and password routes remain in worker.js. Tests use synthetic credentials and mock D1 only.
