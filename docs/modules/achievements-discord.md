# Clan achievements and Discord board

Achievements: public/js/clan-achievements.js and clan-achievements.css. Root #clanAchievements, initialized guard, private isAdmin/loading. Owns drop list, gallery, collection log, weekly/monthly panels and refresh. GET /api/clan/achievements and /api/admin/status; DELETE /api/admin/clan/achievements requires Worker admin authorization. Preserve tabs, aria-pressed and hidden state. Never exercise destructive endpoints against production in tests.

Discord: public/js/discord-event-board.js and discord-event-board.css. Root #discordEventBoard, initialized guard, private loading/hasLoaded. GET /api/discord/events?limit=50, refresh every 30s when visible, manual refresh and visibility return. Header toggles collapsed state except refresh control. Render text with textContent, allow HTTPS links only. No chat or tab registry dependency.

Discord initialization marks the root only after all required children are present. Duplicate script execution must not register additional polling or click handlers; browser fixture covers this.

Achievements initialization validates required DOM children before marking the root initialized. Legacy #clanWeeklyTab, #clanMonthlyTab and #clanWeeklyDropPeriod are absent in current index.html and must not be required. Weekly stats and record remain optional. Do not restore legacy controls merely to satisfy initialization.

## Drop pagination and GP detail rows
GET /api/clan/achievements?dropPage=N returns 30 non-Collection Log events ordered by created_at and id descending, plus dropPagination {page,pages,total,pageSize}. Collection Log remains independent and unpaginated. GP aggregates and their details remain independent of pagination. Detail rows expose itemName and reuse clan-drop-item-highlight. The client clamps to the returned page and scrolls the list to its top on navigation.
