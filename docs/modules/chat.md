# Public chat

Owner: public/js/chat.js, chat-commands.js and chat CSS files. Root #osrsChat. Public API window.OSRS_AUTH_CHAT and legacy inline handlers; preserve existing signatures. Dependencies OSRS_CORE, OSRS_TABS.news and window.OSRS_CHAT_COMMANDS. Radio integration via window.OSRS_RADIO_AUTH_REFRESH and setDJChatAccess. Private message array, admin/DJ unlock flags, loading lock, suggestion index and refresh timer. GET/POST/DELETE chat operations and DJ login/logout are Worker-authorized. Poll messages every 10 seconds; clock every second. Do not treat UI flags as authorization. Before changing auth, test admin, DJ, anonymous, logout, command permissions and radio access together.

Chat init now exits if #osrsChat is absent. Clock timer is private to the module, not a window property; existing public auth API and inline handlers remain unchanged. No change to polling intervals.

All chat child ID lookups now resolve through chatElement() inside #osrsChat. Every existing child ID was checked against current index.html. Root lookup, global compatibility handlers and auth contracts remain unchanged.
