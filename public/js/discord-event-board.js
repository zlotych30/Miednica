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
        // Discord markdown is parsed into DOM nodes; never inject message HTML.
        function appendInlineMarkdown(parent, value) {
            const source = String(value || '');
            const markers = [
                { open: '***', close: '***', tag: 'strong', nested: 'em' },
                { open: '**', close: '**', tag: 'strong' },
                { open: '__', close: '__', tag: 'u' },
                { open: '~~', close: '~~', tag: 'del' },
                { open: '||', close: '||', tag: 'span', className: 'discord-event-spoiler' },
                { open: '`', close: '`', tag: 'code', literal: true },
                { open: '*', close: '*', tag: 'em' },
                { open: '_', close: '_', tag: 'em' }
            ];
            let index = 0;
            while (index < source.length) {
                const linkMatch = source.slice(index).match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/);
                if (linkMatch) {
                    const link = document.createElement('a');
                    link.href = linkMatch[2];
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.textContent = linkMatch[1];
                    parent.appendChild(link);
                    index += linkMatch[0].length;
                    continue;
                }
                const urlMatch = source.slice(index).match(/^https:\/\/[^\s<>]+/);
                if (urlMatch) {
                    const link = document.createElement('a');
                    link.href = urlMatch[0].replace(/[.,!?]+$/, '');
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.textContent = link.href;
                    parent.appendChild(link);
                    index += urlMatch[0].length;
                    continue;
                }
                let matched = false;
                for (const marker of markers) {
                    if (!source.startsWith(marker.open, index)) continue;
                    const end = source.indexOf(marker.close, index + marker.open.length);
                    if (end <= index + marker.open.length) continue;
                    const inner = source.slice(index + marker.open.length, end);
                    const node = document.createElement(marker.tag);
                    if (marker.className) node.className = marker.className;
                    if (marker.literal) node.textContent = inner;
                    else if (marker.nested) {
                        const nested = document.createElement(marker.nested);
                        appendInlineMarkdown(nested, inner);
                        node.appendChild(nested);
                    } else appendInlineMarkdown(node, inner);
                    parent.appendChild(node);
                    index = end + marker.close.length;
                    matched = true;
                    break;
                }
                if (matched) continue;
                let next = source.length;
                for (const marker of markers) {
                    const found = source.indexOf(marker.open, index + 1);
                    if (found >= 0 && found < next) next = found;
                }
                const nextLink = source.indexOf('[', index + 1);
                const nextUrl = source.indexOf('https://', index + 1);
                if (nextLink >= 0 && nextLink < next) next = nextLink;
                if (nextUrl >= 0 && nextUrl < next) next = nextUrl;
                parent.appendChild(document.createTextNode(source.slice(index, next)));
                index = next;
            }
        }
        function renderDiscordMessage(container, content) {
            const source = String(content || '').slice(0, 4000);
            const codeBlock = /```([a-z0-9_-]*)\n?([\s\S]*?)```/gi;
            let cursor = 0;
            let match;
            function appendTextBlock(text) {
                const lines = text.split('\n');
                let quote = null;
                lines.forEach((line, index) => {
                    const quoted = /^\s*>\s?/.test(line);
                    if (quoted && !quote) {
                        quote = document.createElement('blockquote');
                        quote.className = 'discord-event-quote';
                        container.appendChild(quote);
                    } else if (!quoted) quote = null;
                    const target = quoted ? quote : container;
                    appendInlineMarkdown(target, quoted ? line.replace(/^\s*>\s?/, '') : line);
                    if (index < lines.length - 1) target.appendChild(document.createElement('br'));
                });
            }
            while ((match = codeBlock.exec(source))) {
                appendTextBlock(source.slice(cursor, match.index));
                const pre = document.createElement('pre');
                pre.className = 'discord-event-code-block';
                const code = document.createElement('code');
                code.textContent = match[2];
                pre.appendChild(code);
                container.appendChild(pre);
                cursor = match.index + match[0].length;
            }
            appendTextBlock(source.slice(cursor));
        }
        function attachFloatingImagePreview(link, image) {
            let preview = null;
            link.addEventListener('pointerenter', event => {
                if (event.pointerType === 'touch' || !image.naturalWidth) return;
                const rect = image.getBoundingClientRect();
                const floating = document.createElement('div');
                floating.className = 'discord-event-floating-preview';
                const enlarged = document.createElement('img');
                enlarged.src = image.currentSrc || image.src;
                enlarged.alt = image.alt || '';
                const width = Math.min(rect.width * 2.25, window.innerWidth - 32);
                enlarged.style.width = width + 'px';
                enlarged.style.maxWidth = (window.innerWidth - 32) + 'px';
                enlarged.style.maxHeight = (window.innerHeight - 32) + 'px';
                floating.appendChild(enlarged);
                document.body.appendChild(floating);
                const height = Math.min(rect.height * 2.25, window.innerHeight - 32);
                let left = rect.left;
                let top = rect.top;
                if (left + width > window.innerWidth - 12) left = Math.max(12, window.innerWidth - width - 12);
                if (top + height > window.innerHeight - 12) top = Math.max(12, window.innerHeight - height - 12);
                floating.style.left = left + 'px';
                floating.style.top = top + 'px';
                preview = floating;
                requestAnimationFrame(() => floating.classList.add('is-visible'));
            });
            const clear = () => { if (preview) { preview.remove(); preview = null; } };
            link.addEventListener('pointerleave', clear);
            link.addEventListener('blur', clear);
        }

        function renderAttachment(item) {
            const url = safeHttpsUrl(item && item.url);
            if (!url) return null;
            const filename = String(item.filename || 'Załącznik Discord').slice(0, 180);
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
                attachFloatingImagePreview(link, image);
            } else {
                link.textContent = 'Załącznik: ' + filename;
            }
            return link;
        }
        function renderEvent(event, index) {
            const article = element('article', 'discord-event-parchment' + (index === 0 ? ' is-latest' : ''));
            const header = element('div', 'discord-event-entry-header');
            const titleRow = element('div', 'deb-title-row');
            titleRow.appendChild(element('span', 'deb-badge', 'Nº ' + (index + 1)));
            titleRow.appendChild(element('h3', 'discord-event-entry-title', 'Ogłoszenie'));
            if (index === 0) titleRow.appendChild(element('span', 'deb-ribbon', 'NAJNOWSZE'));
            header.appendChild(titleRow);
            const meta = element('div', 'discord-event-entry-meta');
            const identity = element('div', 'discord-event-author-identity');
            const authorName = String(event.author_name || 'Użytkownik Discord').slice(0, 100);
            const authorInitial = Array.from(authorName.trim())[0] || '✦';
            identity.appendChild(element('span', 'discord-event-author-mark', authorInitial.toLocaleUpperCase('pl-PL')));
            identity.appendChild(element('span', 'discord-event-author', authorName));
            meta.appendChild(identity);
            meta.appendChild(element('time', 'discord-event-date', formatDate(event.created_at)));
            header.appendChild(meta);
            article.appendChild(header);
            const messageBody = element('div', 'discord-event-message');
            renderDiscordMessage(messageBody, event.content || '');
            article.appendChild(messageBody);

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
                const link = element('a', 'discord-event-open-link', 'Otwórz wiadomość na Discordzie');
                link.href = messageUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                footer.appendChild(link);
            }
            article.appendChild(footer);
            return article;
        }
        function showState(message, isError) {
            const box = element('div', 'discord-event-board-state' + (isError ? ' is-error' : ''));
            box.appendChild(element('span', '', message));
            list.replaceChildren(box);
        }
        async function loadEvents(manual) {
            if (loading) return;
            loading = true;
            refreshButton.disabled = true;
            if (!hasLoaded) list.setAttribute('aria-busy', 'true');
            if (manual) status.textContent = 'Odświeżanie...';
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
                    showState('Tablica jest pusta. Gdy ktoś opublikuje wiadomość na Discordzie, pojawi się tutaj.', false);
                } else {
                    events.forEach((event, index) => list.appendChild(renderEvent(event, index)));

                }
                const countEl = root.querySelector('#debStatCount');
                const latestEl = root.querySelector('#debStatLatest');
                if (countEl) countEl.textContent = String(events.length);
                if (latestEl) latestEl.textContent = events.length ? formatDate(events[0].created_at).slice(0, 10) : '–';
                hasLoaded = true;
                const n = events.length, last = n % 10, lastTwo = n % 100;
                const noun = n === 1 ? 'ogłoszenie' : (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) ? 'ogłoszenia' : 'ogłoszeń';
                status.textContent = n + ' ' + noun + ' • aktualizacja co 30 s';
            } catch (_) {
                if (!hasLoaded) showState('Nie udało się pobrać ogłoszeń. Spróbuj ponownie za chwilę.', true);
                status.textContent = hasLoaded ? 'Nie udało się odświeżyć • pokazuję ostatnie dane' : 'Brak połączenia z tablicą';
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
