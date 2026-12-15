/* Clan Achievements module.
 * Root: #clanAchievements. API: GET /api/clan/achievements and
 * DELETE /api/admin/clan/achievements (admin session enforced by Worker).
 * Initialized once after the page markup has loaded.
 */
(() => {
    'use strict';
    const root = document.getElementById('clanAchievements');
    if (!root || root.dataset.initialized === 'true') return;
    root.dataset.initialized = 'true';

    const list = root.querySelector('#clanAchievementsList');
    const gallery = root.querySelector('#clanDropGallery');
    const weeklyDrop = root.querySelector('#clanWeeklyDropContent');
    const monthlyTop = root.querySelector('#clanMonthlyTopContent');
    const weeklyTab = root.querySelector('#clanWeeklyTab');
    const monthlyTab = root.querySelector('#clanMonthlyTab');
    const periodLabel = root.querySelector('#clanWeeklyDropPeriod');
    const weeklyStats = root.querySelector('#clanWeeklyDropStats');
    const weeklyRecord = root.querySelector('#clanWeeklyRecord');
    const refreshButton = root.querySelector('#clanAchievementsRefresh');
    let isAdmin = false;
    let loading = false;

    const categoryLabels = {
        DROP: 'RZADKI DROP',
        RAID_DROP: 'DROP Z RAJDU',
        PET_DROP: 'PET'
    };

    function formatDate(value) {
        const date = new Date(Number(value) || 0);
        if (!Number.isFinite(date.getTime()) || date.getTime() <= 0) return 'Data nieznana';
        return new Intl.DateTimeFormat('pl-PL', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit'
        }).format(date);
    }

    function getIsoWeekNumber(value) {
        const date = new Date(Number(value) || 0);
        if (!Number.isFinite(date.getTime()) || date.getTime() <= 0) return null;
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(date);
        const part = type => parts.find(entry => entry.type === type)?.value;
        const utc = new Date(Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day'))));
        const day = utc.getUTCDay() || 7;
        utc.setUTCDate(utc.getUTCDate() + 4 - day);
        const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
        return Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
    }

    function getGzVariation(achievementId) {
        const key = String(achievementId ?? '');
        let hash = 2166136261;
        for (let i = 0; i < key.length; i++) {
            hash ^= key.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        // Stable per entry, but mixed across the full range so adjacent cards look less alike.
        let seed = hash >>> 0;
        seed ^= seed >>> 16;
        seed = Math.imul(seed, 0x7feb352d);
        seed ^= seed >>> 15;
        seed = Math.imul(seed, 0x846ca68b);
        seed ^= seed >>> 16;
        seed >>>= 0;
        const next = salt => {
            let value = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
            value ^= value >>> 16;
            value = Math.imul(value, 0x21f0aaad);
            value ^= value >>> 15;
            return value >>> 0;
        };
        const width = 30 + (next(0) % 35);
        return {
            width,
            height: Math.round(width * 0.67),
            offsetY: (next(1) % 25) - 12,
            offsetRight: next(2) % 15
        };
    }

    function state(target, message, error = false) {
        const p = document.createElement('p');
        p.className = 'clan-achievements-state' + (error ? ' is-error' : '');
        p.textContent = message;
        target.replaceChildren(p);
    }

    function makeDeleteButton(achievementId) {
        if (!isAdmin) return null;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'clan-achievements-delete';
        button.textContent = 'USUN';
        button.setAttribute('aria-label', 'Usun osiagniecie');
        button.addEventListener('click', async () => {
            if (!window.confirm('Usunac to osiagniecie i powiazany screenshot?')) return;
            button.disabled = true;
            try {
                const response = await fetch('/api/admin/clan/achievements', {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: achievementId }),
                    cache: 'no-store'
                });
                const payload = await response.json();
                if (!response.ok) throw new Error(payload.error || 'Nie udalo sie usunac osiagniecia.');
                await load();
            } catch (error) {
                button.disabled = false;
                window.alert(error.message || 'Blad usuwania osiagniecia.');
            }
        });
        return button;
    }

    const COINS_ICON = 'https://oldschool.runescape.wiki/wiki/Special:FilePath/Coins_detail.png';

    function appendCoinsValue(container, amount, suffix = ' GP') {
        const wrap = document.createElement('span');
        wrap.className = 'clan-coins-value';
        const image = document.createElement('img');
        image.src = COINS_ICON;
        image.alt = '';
        image.loading = 'lazy';
        image.width = 20;
        image.height = 20;
        const text = document.createElement('strong');
        text.className = 'clan-coins-amount';
        text.textContent = Number(amount || 0).toLocaleString('en-US');
        const gp = document.createElement('span');
        gp.className = 'clan-coins-gp';
        gp.textContent = suffix.trim();
        wrap.append(image, text, gp);
        container.append(wrap);
    }

    function normalizePlayerKey(value) {
        return String(value || '').toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function createPlayerHover(name, totals) {
        const hover = document.createElement('span');
        hover.className = 'clan-gz-player-hover';
        const player = document.createElement('span');
        player.className = 'clan-weekly-drop-player';
        player.textContent = name || 'Nieznany gracz';
        const tooltip = document.createElement('span');
        tooltip.className = 'clan-gz-player-tooltip';
        tooltip.textContent = 'Łącznie zebrane GZ: ' + Number(totals?.[normalizePlayerKey(name)] || 0).toLocaleString('pl-PL');
        hover.title = tooltip.textContent;
        hover.append(player, tooltip);
        return hover;
    }

    function getGzBrowserId() {
        const key = 'clanGzBrowserId';
        try {
            let id = window.localStorage.getItem(key);
            if (!id) {
                id = window.crypto?.randomUUID
                    ? window.crypto.randomUUID()
                    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
                        const r = Math.random() * 16 | 0;
                        return (c === 'x' ? r : (r & 3 | 8)).toString(16);
                    });
                window.localStorage.setItem(key, id);
            }
            return id;
        } catch (_) {
            return null;
        }
    }

    function getLocalGzVotes() {
        try { return JSON.parse(window.localStorage.getItem('clanGzVotedDrops') || '[]'); }
        catch (_) { return []; }
    }

    function rememberGzVote(achievementId) {
        try {
            const votes = new Set(getLocalGzVotes().map(String));
            votes.add(String(achievementId));
            window.localStorage.setItem('clanGzVotedDrops', JSON.stringify([...votes]));
        } catch (_) {}
    }

    function createGzButton(achievementId, initialCount) {
        const wrap = document.createElement('div');
        wrap.className = 'clan-gz-control';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'clan-gz-button';
        button.setAttribute('aria-label', 'Daj GZ za ten drop');
        button.title = 'Daj GZ!';
        const image = document.createElement('img');
        image.src = 'https://cdn.frankerfacez.com/emoticon/570791/1';
        image.alt = 'Gz!';
        const variation = getGzVariation(achievementId);
        image.width = variation.width;
        image.height = variation.height;
        image.style.width = variation.width + 'px';
        image.style.height = variation.height + 'px';
        image.loading = 'eager';
        wrap.style.setProperty('--gz-offset-y', variation.offsetY + 'px');
        wrap.style.setProperty('--gz-offset-right', variation.offsetRight + 'px');
        button.append(image);
        const count = document.createElement('span');
        count.className = 'clan-gz-count';
        count.textContent = Number(initialCount || 0).toLocaleString('pl-PL');
        const alreadyVoted = getLocalGzVotes().map(String).includes(String(achievementId));
        if (alreadyVoted) {
            button.disabled = true;
            button.classList.add('is-given');
            button.title = 'GZ juz oddane';
        }
        button.addEventListener('click', async () => {
            if (button.disabled) return;
            const voterId = getGzBrowserId();
            if (!voterId) {
                window.alert('Przegladarka blokuje pamiec lokalna. Wlacz ja, aby oddac GZ.');
                return;
            }
            button.disabled = true;
            try {
                const response = await fetch('/api/clan/achievements/gz', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ achievementId, voterId }),
                    cache: 'no-store'
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie dodac GZ.');
                count.textContent = Number(result.gzCount || 0).toLocaleString('pl-PL');
                rememberGzVote(achievementId);
                button.classList.add('is-given');
                button.title = 'GZ juz oddane';
                await load();
            } catch (error) {
                button.disabled = false;
                window.alert(error.message || 'Blad dodawania GZ.');
            }
        });
        wrap.append(button, count);
        return wrap;
    }

    function renderWeeklyDrop(item, entryCount, gzPlayerTotals) {
        weeklyDrop.replaceChildren();
        if (!item || Number(item.valueGp) <= 0) {
            const emptyValue = document.createElement('span');
            emptyValue.className = 'clan-weekly-drop-value clan-weekly-empty-value';
            appendCoinsValue(emptyValue, 0);
            weeklyDrop.append(emptyValue);
            return;
        }
        const player = createPlayerHover(item.playerName, gzPlayerTotals);
        const itemName = document.createElement('span');
        itemName.className = 'clan-weekly-drop-item clan-weekly-drop-item-highlight';
        itemName.textContent = item.itemName || 'Nieznany przedmiot';
        const value = document.createElement('span');
        value.className = 'clan-weekly-drop-value';
        appendCoinsValue(value, item.valueGp);
        const details = document.createElement('div');
        details.className = 'clan-weekly-drop-details';
        details.append(player, itemName, value);
        const counter = document.createElement('small');
        counter.className = 'clan-weekly-entry-counter clan-monthly-entry-counter';
        counter.textContent = 'To już ' + Number(entryCount || 0).toLocaleString('pl-PL') + ' wpis ' + (item.playerName || 'Nieznany gracz') + ' do dropa tygodnia!';
        weeklyDrop.append(details, counter);
    }

    function createDropHover(amount, details, ariaLabel, emptyText) {
        const hover = document.createElement('div');
        hover.className = 'clan-weekly-total-hover';
        hover.tabIndex = 0;
        hover.setAttribute('role', 'group');
        hover.setAttribute('aria-label', ariaLabel);
        const trigger = document.createElement('div');
        appendCoinsValue(trigger, amount);
        trigger.classList.add('clan-weekly-total-trigger');
        const tooltip = document.createElement('div');
        tooltip.className = 'clan-weekly-total-tooltip';
        tooltip.setAttribute('role', 'region');
        tooltip.setAttribute('aria-label', ariaLabel);
        const entries = Array.isArray(details) ? details : [];
        if (!entries.length) {
            const empty = document.createElement('p');
            empty.className = 'clan-weekly-total-empty';
            empty.textContent = emptyText;
            tooltip.append(empty);
        } else {
            for (const drop of entries) {
                const row = document.createElement('div');
                row.className = 'clan-weekly-total-entry';
                const nick = document.createElement('span');
                nick.className = 'clan-weekly-total-entry-player';
                nick.textContent = drop.playerName || 'Nieznany gracz';
                const value = document.createElement('span');
                value.className = 'clan-weekly-drop-value clan-weekly-total-entry-value';
                appendCoinsValue(value, drop.valueGp);
                const date = document.createElement('time');
                date.className = 'clan-weekly-total-entry-date';
                const timestamp = Number(drop.createdAt) || 0;
                if (timestamp > 0) date.dateTime = new Date(timestamp).toISOString();
                date.textContent = formatDate(drop.createdAt);
                row.append(nick, value, date);
                tooltip.append(row);
            }
        }
        hover.append(trigger, tooltip);
        return hover;
    }

    function renderWeeklyStats(stats, details, record) {
        if (!weeklyStats) return;
        const data = stats || {};
        const total = Number(data.totalValueGp) || 0;
        const count = Number(data.dropCount) || 0;
        weeklyStats.replaceChildren();
        const card = document.createElement('div');
        card.className = 'clan-weekly-stat clan-weekly-stat-total';
        const hover = createDropHover(total, details, 'Szczegoly dropow skladajacych sie na laczna wartosc tygodnia', 'Brak dropow w tym tygodniu.');
        const countLabel = document.createElement('span');
        countLabel.className = 'clan-weekly-drop-count clan-weekly-entry-counter clan-monthly-entry-counter';
        countLabel.textContent = 'Liczba dropow: ' + count.toLocaleString('pl-PL');
        card.append(hover, countLabel);
        weeklyStats.append(card);

        if (weeklyRecord) {
            weeklyRecord.replaceChildren();
            const recordCard = document.createElement('div');
            recordCard.className = 'clan-weekly-record-card';
            const recordHover = createDropHover(
                Number(record?.totalValueGp || 0),
                record?.details || [],
                'Dropy skladajace sie na historyczny rekord tygodniowy',
                'Brak zapisanych dropow dla rekordu.'
            );
            recordHover.classList.add('clan-weekly-record-hover');
            const trigger = recordHover.querySelector('.clan-weekly-total-trigger');
            const value = document.createElement('span');
            value.className = 'clan-weekly-record-value';
            appendCoinsValue(value, Number(record?.totalValueGp || 0));
            const recordWeek = getIsoWeekNumber(record?.weekStart);
            const weekLabel = document.createElement('small');
            weekLabel.className = 'clan-weekly-entry-counter clan-monthly-entry-counter clan-weekly-record-week';
            weekLabel.textContent = recordWeek ? 'Tydzień #' + recordWeek : 'Tydzień #—';
            const recordLine = document.createElement('div');
            recordLine.className = 'clan-weekly-record-line';
            recordLine.append(value, weekLabel);
            trigger.replaceChildren(recordLine);
            trigger.classList.add('clan-weekly-record-trigger');
            recordCard.append(recordHover);
            weeklyRecord.append(recordCard);
        }
    }

    function renderMonthlyTop(item, details, entryCount) {
        if (!monthlyTop) return;
        monthlyTop.replaceChildren();
        if (!item || Number(item.totalValueGp) <= 0) {
            state(monthlyTop, 'W tym miesiacu nie zapisano jeszcze dropow z wartoscia GP.');
            return;
        }
        const player = createPlayerHover(item.playerName, window.__clanGzPlayerTotals || {});
        const hover = createDropHover(item.totalValueGp, details, 'Dropy gracza skladajace sie na zarobek miesiaca', 'Brak dropow tego gracza w tym miesiacu.');
        hover.classList.add('clan-monthly-total-hover');
        const totalLabel = document.createElement('span');
        totalLabel.className = 'clan-weekly-drop-item';
        totalLabel.textContent = 'ŁĄCZNIE W MIESIĄCU';
        const content = document.createElement('div');
        content.className = 'clan-weekly-drop-details clan-monthly-top-details';
        content.append(player, totalLabel, hover);
        const counter = document.createElement('small');
        counter.className = 'clan-weekly-entry-counter clan-monthly-entry-counter';
        counter.textContent = 'To już ' + Number(entryCount || 0).toLocaleString('pl-PL') + ' wpis ' + (item.playerName || 'Nieznany gracz') + ' do zarobasa miesiąca!';
        monthlyTop.append(content, counter);
    }

    function setRankingTab() {
        if (weeklyDrop) weeklyDrop.hidden = false;
        if (monthlyTop) monthlyTop.hidden = false;
    }

    function attachGalleryImagePreview(link, image) {
        let preview = null;
        link.addEventListener('pointerenter', event => {
            if (event.pointerType === 'touch' || !image.naturalWidth) return;
            const rect = image.getBoundingClientRect();
            const floating = document.createElement('div');
            floating.className = 'discord-event-floating-preview';
            const enlarged = document.createElement('img');
            enlarged.src = image.currentSrc || image.src;
            enlarged.alt = image.alt || '';
            const width = Math.min(rect.width * 3, window.innerWidth - 32);
            enlarged.style.width = width + 'px';
            enlarged.style.maxWidth = (window.innerWidth - 32) + 'px';
            enlarged.style.maxHeight = (window.innerHeight - 32) + 'px';
            floating.appendChild(enlarged);
            document.body.appendChild(floating);
            const height = Math.min(rect.height * 3, window.innerHeight - 32);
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

    function renderAchievements(items, gzVoteCounts, gzPlayerTotals) {
        list.replaceChildren();
        if (!items.length) {
            state(list, 'Brak zapisanych osiagniec.');
            return;
        }
        for (const item of items) {
            const card = document.createElement('article');
            card.className = 'clan-achievement-card';
            const main = document.createElement('div');
            main.className = 'clan-achievement-copy';
            const heading = document.createElement('h4');
            if (item.category === 'DROP' && item.player_name) {
                heading.className = 'clan-weekly-drop-player';
                heading.textContent = item.player_name;
            } else {
                heading.textContent = categoryLabels[item.category] || 'WYDARZENIE KLANU';
            }
            const summary = document.createElement('p');
            if (item.player_name && item.category !== 'DROP') summary.append(createPlayerHover(item.player_name, gzPlayerTotals));
            if (item.item_name) {
                if (item.player_name && item.category !== 'DROP') summary.append(document.createTextNode(' - '));
                const itemName = document.createElement('span');
                itemName.className = 'clan-drop-item-highlight';
                itemName.textContent = item.item_name;
                summary.append(itemName);
            }
            if (Number(item.value_gp) > 0) {
                if (item.item_name || item.player_name) summary.append(document.createTextNode(' - '));
                const amount = document.createElement('span');
                amount.className = 'clan-drop-value-text';
                amount.textContent = Number(item.value_gp).toLocaleString('en-US');
                const gp = document.createElement('span');
                gp.className = 'clan-drop-gp-text';
                gp.textContent = ' GP';
                summary.append(amount, gp);
            }
            if (!item.player_name && !item.item_name && !(Number(item.value_gp) > 0)) summary.textContent = item.raw_message || 'Wydarzenie klanu';
            const meta = document.createElement('small');
            const sourceName = String(item.source_name || '').trim();
            const knownSource = sourceName && !/^unknown source$/i.test(sourceName) ? sourceName : '';
            meta.textContent = [knownSource, formatDate(item.created_at)].filter(Boolean).join(' | ');
            main.append(heading, summary, meta);
            card.append(main);
            if (['DROP', 'RAID_DROP', 'PET_DROP'].includes(item.category)) card.append(createGzButton(item.id, gzVoteCounts[String(item.id)] || 0));
            const remove = makeDeleteButton(item.id);
            if (remove) card.append(remove);
            list.append(card);
        }
    }

    function renderGallery(items, gzVoteCounts, gzPlayerTotals) {
        gallery.replaceChildren();
        if (!items.length) {
            state(gallery, 'Nie udostepniono jeszcze zadnych screenshotow dropow.');
            return;
        }
        for (const item of items.slice(0, 10)) {
            const card = document.createElement('article');
            card.className = 'clan-drop-card';
            const imageLink = document.createElement('a');
            imageLink.href = item.imageUrl;
            imageLink.target = '_blank';
            imageLink.rel = 'noopener noreferrer';
            imageLink.className = 'clan-drop-image-link';
            const image = document.createElement('img');
            image.src = item.imageUrl;
            image.alt = 'Screenshot dropu: ' + (item.itemName || 'drop');
            image.loading = 'lazy';
            imageLink.append(image);
            attachGalleryImagePreview(imageLink, image);
            const copy = document.createElement('div');
            copy.className = 'clan-drop-copy';
            const headingRow = document.createElement('div');
            headingRow.className = 'clan-drop-heading-row';
            const headingText = document.createElement('div');
            headingText.className = 'clan-drop-heading-text';
            const heading = document.createElement('div');
            heading.className = 'clan-drop-heading';
            const owner = document.createElement('span');
            owner.className = 'clan-drop-owner';
            owner.append(createPlayerHover(item.playerName, gzPlayerTotals));
            const title = document.createElement('span');
            title.className = 'clan-drop-item-highlight';
            title.textContent = item.itemName || 'Drop';
            heading.append(owner, title);
            headingText.append(heading);
            const meta = document.createElement('div');
            meta.className = 'clan-drop-meta';
            if (Number(item.valueGp) > 0) {
                const amount = document.createElement('span');
                amount.className = 'clan-drop-value-text';
                amount.textContent = Number(item.valueGp).toLocaleString('en-US');
                const gp = document.createElement('span');
                gp.className = 'clan-drop-gp-text';
                gp.textContent = ' GP';
                meta.append(amount, gp);
            }
            const sourceDate = document.createElement('small');
            sourceDate.className = 'clan-drop-source-date';
            sourceDate.textContent = [item.sourceName, formatDate(item.sharedAt)].filter(Boolean).join(' | ');
            headingText.append(meta, sourceDate);
            const gz = createGzButton(item.achievementId, gzVoteCounts[String(item.achievementId)] || 0);
            gz.classList.add('clan-gallery-gz');
            headingRow.append(headingText, gz);
            copy.append(headingRow);
            card.append(imageLink, copy);
            const remove = makeDeleteButton(item.achievementId);
            if (remove) card.append(remove);
            gallery.append(card);
        }
    }

    async function load() {
        if (loading) return;
        loading = true;
        refreshButton.disabled = true;
        try {
            const [statusResponse, dataResponse] = await Promise.all([
                fetch('/api/admin/status', { cache: 'no-store' }),
                fetch('/api/clan/achievements', { cache: 'no-store' })
            ]);
            if (statusResponse.ok) {
                const status = await statusResponse.json();
                isAdmin = status.isAdmin === true;
            } else {
                isAdmin = false;
            }
            const data = await dataResponse.json();
            if (!dataResponse.ok) throw new Error(data.error || 'Nie udalo sie pobrac danych.');
            const gzVoteCounts = data.gzVoteCounts || {};
            const gzPlayerTotals = data.gzPlayerTotals || {};
            window.__clanGzPlayerTotals = gzPlayerTotals;
            renderWeeklyDrop(data.weeklyBestDrop || null, data.weeklyBestEntryCount || 0, gzPlayerTotals);
            renderWeeklyStats(data.weeklyDropStats || null, data.weeklyDropDetails || [], data.weeklyAggregateRecord || null);
            renderMonthlyTop(data.monthlyTopDropper || null, data.monthlyDropDetails || [], data.monthlyTopEntryCount || 0);
            renderAchievements(Array.isArray(data.achievements) ? data.achievements : [], gzVoteCounts, gzPlayerTotals);
            renderGallery(Array.isArray(data.drops) ? data.drops : [], gzVoteCounts, gzPlayerTotals);
        } catch (error) {
            state(weeklyDrop, 'Nie udalo sie pobrac Dropu tygodnia.', true);
            state(list, error.message || 'Nie udalo sie pobrac osiagniec.', true);
            state(gallery, 'Galeria jest chwilowo niedostepna.', true);
        } finally {
            loading = false;
            refreshButton.disabled = false;
        }
    }

    setRankingTab();
    refreshButton.addEventListener('click', load);
    load();
})();
