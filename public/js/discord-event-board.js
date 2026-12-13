/* ==========================================================================
 * DISCORD EVENT BOARD
 * Independent read-only UI for announcements forwarded by WebhookBridge.
 * API: GET /api/discord/events?limit=50
 * DOM scope: #discordEventBoard only. No dependency on tab registry or chat.
 * Refresh: every 30 seconds, plus manual refresh and tab visibility return.
 * Security: render all Discord text with textContent; only allow HTTPS links.
 * ========================================================================== */
(() => {
    'use strict';
    const ROOT_ID = 'discordEventBoard';
    const API_URL = '/api/discord/events?limit=50';
    const REFRESH_MS = 30000;

    function start() {
        const root = document.getElementById(ROOT_ID);
        if (!root || root.dataset.initialized === 'true') return;
        root.dataset.initialized = 'true';
        const list = root.querySelector('#discordEventBoardList');
        const status = root.querySelector('#discordEventBoardStatus');
        const refreshButton = root.querySelector('#discordEventBoardRefresh');
        if (!list || !status || !refreshButton) return;

        let loading = false;
        let hasLoaded = false;

        function element(tag, className, text) {
            const node = document.createElement(tag);
            if (className) node.className = className;
            if (text !== undefined) node.textContent = text;
            return node;
        }
        function safeHttpsUrl(value) {
            try {
                const url = new URL(String(value || ''), window.location.origin);
                return url.protocol === 'https:' ? url.href : '';
            } catch (_) { return ''; }
        }
        function formatDate(value) {
            const numeric = Number(value);
            const date = new Date(Number.isFinite(numeric) ? numeric : value);
            if (Number.isNaN(date.getTime())) return 'Data nieznana';
            return new Intl.DateTimeFormat('pl-PL', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            }).format(date);
        }
        function renderAttachment(item) {
            const url = safeHttpsUrl(item && item.url);
            if (!url) return null;
            const filename = String(item.filename || 'Zalacznik Discord').slice(0, 180);
            const type = String(item.content_type || '').toLowerCase();
            let urlPath = '';
            try { urlPath = new URL(url).pathname; } catch (_) {}
            const isImage = type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(filename) || /\.(png|jpe?g|gif|webp|avif)$/i.test(urlPath);
            const link = element('a', 'discord-event-attachment');
            link.href = url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            if (isImage) {
                const image = document.createElement('img');
                image.src = url;
                image.alt = filename;
                image.loading = 'lazy';
                image.onerror = () => { image.hidden = true; };
                link.appendChild(image);
            } else {
                link.textContent = 'Zalacznik: ' + filename;
            }
            return link;
        }
        function renderEvent(event) {
            const article = element('article', 'discord-event-parchment');
            article.appendChild(element('span', 'discord-event-pin', '✦'));
            const header = element('div', 'discord-event-entry-header');
            header.appendChild(element('h3', 'discord-event-entry-title', 'Ogloszenie'));
            const meta = element('div', 'discord-event-entry-meta');
            const identity = element('div', 'discord-event-author-identity');
            const avatarUrl = safeHttpsUrl(event.author_avatar_url);
            if (avatarUrl) {
                const avatar = document.createElement('img');
                avatar.className = 'discord-event-avatar';
                avatar.src = avatarUrl;
                avatar.alt = '';
                avatar.loading = 'lazy';
                avatar.referrerPolicy = 'no-referrer';
                avatar.onerror = () => { avatar.hidden = true; };
                identity.appendChild(avatar);
            }
            identity.appendChild(element('span', 'discord-event-author', String(event.author_name || 'Uzytkownik Discord').slice(0, 100)));
            meta.appendChild(identity);
            meta.appendChild(element('time', 'discord-event-date', formatDate(event.created_at)));
            header.appendChild(meta);
            article.appendChild(header);
            article.appendChild(element('p', 'discord-event-message', String(event.content || '').slice(0, 4000)));

            const attachments = Array.isArray(event.attachments) ? event.attachments : [];
            if (attachments.length) {
                const group = element('div', 'discord-event-attachments');
                attachments.slice(0, 10).forEach(item => {
                    const attachment = renderAttachment(item);
                    if (attachment) group.appendChild(attachment);
                });
                if (group.childNodes.length) article.appendChild(group);
            }
            const footer = element('div', 'discord-event-entry-footer');
            footer.appendChild(element('span', 'discord-event-channel', event.channel_name ? '#' + String(event.channel_name).slice(0, 80) : 'Discord'));
            const messageUrl = safeHttpsUrl(event.message_url);
            if (messageUrl) {
                const link = element('a', 'discord-event-open-link', 'Otworz wiadomosc na Discordzie');
                link.href = messageUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                footer.appendChild(link);
            }
            article.appendChild(footer);
            return article;
        }
        function showState(message, isError) {
            list.replaceChildren(element('div', 'discord-event-board-state' + (isError ? ' is-error' : ''), message));
        }
        async function loadEvents(manual) {
            if (loading) return;
            loading = true;
            refreshButton.disabled = true;
            if (!hasLoaded) list.setAttribute('aria-busy', 'true');
            if (manual) status.textContent = 'Odswiezanie...';
            try {
                const response = await fetch(API_URL, {
                    method: 'GET', cache: 'no-store',
                    headers: { 'Accept': 'application/json' }
                });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                const payload = await response.json();
                if (!payload || !Array.isArray(payload.events)) throw new Error('Nieprawidlowy format odpowiedzi');
                const events = payload.events;
                list.replaceChildren();
                if (!events.length) {
                    showState('Tablica jest pusta. Gdy ktos opublikuje wiadomosc na Discordzie, pojawi sie tutaj.', false);
                } else {
                    events.forEach(event => list.appendChild(renderEvent(event)));
                }
                hasLoaded = true;
                status.textContent = events.length + (events.length === 1 ? ' ogloszenie' : ' ogloszen') + ' • aktualizacja co 30 s';
            } catch (_) {
                if (!hasLoaded) showState('Nie udalo sie pobrac ogloszen. Sprobuj ponownie za chwile.', true);
                status.textContent = hasLoaded ? 'Nie udalo sie odswiezyc • pokazuje ostatnie dane' : 'Brak polaczenia z tablica';
            } finally {
                loading = false;
                refreshButton.disabled = false;
                list.setAttribute('aria-busy', 'false');
            }
        }
        refreshButton.addEventListener('click', () => loadEvents(true));
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) loadEvents(false);
        });
        loadEvents(false);
        window.setInterval(() => { if (!document.hidden) loadEvents(false); }, REFRESH_MS);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();
