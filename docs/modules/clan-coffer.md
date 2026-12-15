# Clan coffer

Owner: public/js/clan-coffer.js and public/css/clan-coffer.css. Root #clanCoffer; trigger #clanCofferTrigger; value #clanCofferValue. Private amount, animation lock and timeout. Initialization guarded by data-initialized. GET /api/clan-coffer returns amount; invalid or negative amounts become zero. Fetch failure sets data-load-error and enables trigger. Clicking displays formatted GP for 3000 ms, updates aria-expanded and prevents concurrent animation. Writes belong to chat /kufer and Worker authorization, not this module. No shared global API.

## Open UI verification issue
Browser run 49632556456: desktop trigger not visible; mobile pointer intercepted by GE row, header and tbowOverlay. The fixture test now exercises the handler programmatically, not real pointer accessibility. This is not a fix for the layout issue. Reproduce against baseline and live layout before changing CSS; keep manual pointer verification open.
