# Clan roster module

Owner: public/js/clan-roster.js and public/css/clan-roster.css. Root: #clan-roster-ticker; children #clan-roster-group and #clan-roster-copy. Data: GET /clan-members.json, array of name/rank records. Rank icon mapping is private; unknown ranks are skipped. Fisher-Yates shuffle runs once per page load, then both copies render in identical order. No timers, public globals or cross-module events. CSS animation handles scrolling; hover pauses and reduced-motion disables animation. External sprite URLs are not controlled by the module. Current implementation is an async IIFE; do not introduce a shared global. Test with local fixture before editing. Root existence checks do not prove full isolation.

Initialization now checks the local root and both child nodes, then sets data-roster-initialized to prevent duplicate rendering. Non-array responses fail through the existing warning path. No new globals or timers.
