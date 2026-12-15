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
    const weeklyStats = root.querySelector('#clanWeeklyDropStats');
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
        text.textContent = Number(amount || 0).toLocaleString('en-US') + suffix;
        wrap.append(image, text);
        container.append(wrap);
    }

    function renderWeeklyDrop(item, entryCount) {
        weeklyDrop.replaceChildren();
        if (!item || Number(item.valueGp) <= 0) {
            state(weeklyDrop, 'W tym tygodniu nie zapisano jeszcze dropu z wartoscia GP.');
            return;
        }
        const player = document.createElement('strong');
        player.className = 'clan-weekly-drop-player';
        player.textContent = item.playerName || 'Nieznany gracz';
        const itemName = document.createElement('span');
        itemName.className = 'clan-weekly-drop-item';
        itemName.textContent = item.itemName || 'Nieznany przedmiot';
        const value = document.createElement('span');
        value.className = 'clan-weekly-drop-value';
        appendCoinsValue(value, item.valueGp);
        const details = document.createElement('div');
        details.className = 'clan-weekly-drop-details';
        details.append(player, itemName, value);
        const counter = document.createElement('small');
        counter.className = 'clan-weekly-entry-counter';
        counter.textContent = 'To już ' + Number(entryCount || 0).toLocaleString('pl-PL') + ' wpis ' + (item.playerName || 'Nieznany gracz') + ' do dropa tygodnia!';
        weeklyDrop.append(details, counter);
    }

    function renderWeeklyStats(stats, details) {
        if (!weeklyStats) return;
        const data = stats || {};
        const total = Number(data.totalValueGp) || 0;
        const count = Number(data.dropCount) || 0;
        weeklyStats.replaceChildren();
        const card = document.createElement('div');
        card.className = 'clan-weekly-stat clan-weekly-stat-total';
        const hover = document.createElement('div');
        hover.className = 'clan-weekly-total-hover';
        hover.tabIndex = 0;
        hover.setAttribute('role', 'group');
        hover.setAttribute('aria-label', 'Szczegoly dropow skladajacych sie na laczna wartosc tygodnia');
        const amount = document.createElement('div');
        appendCoinsValue(amount, total);
        amount.classList.add('clan-weekly-total-trigger');
        const tooltip = document.createElement('div');
        tooltip.className = 'clan-weekly-total-tooltip';
        tooltip.setAttribute('role', 'region');
        tooltip.setAttribute('aria-label', 'Dropy wliczone do lacznej wartosci');
        const entries = Array.isArray(details) ? details : [];
        if (!entries.length) {
            const empty = document.createElement('p');
            empty.className = 'clan-weekly-total-empty';
            empty.textContent = 'Brak dropow w tym tygodniu.';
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
                appendCoinsValue(value, drop.valueGp, '');
                const date = document.createElement('time');
                date.className = 'clan-weekly-total-entry-date';
                date.dateTime = new Date(Number(drop.createdAt) || 0).toISOString();
                date.textContent = formatDate(drop.createdAt);
                row.append(nick, value, date);
                tooltip.append(row);
            }
        }
        hover.append(amount, tooltip);
        const countLabel = document.createElement('span');
        countLabel.className = 'clan-weekly-drop-count';
        countLabel.textContent = 'Liczba dropow: ' + count.toLocaleString('pl-PL');
        card.append(hover, countLabel);
        weeklyStats.append(card);
    }

    function renderAchievements(items) {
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
            heading.textContent = categoryLabels[item.category] || 'WYDARZENIE KLANU';
            const summary = document.createElement('p');
            const details = [];
            if (item.player_name) details.push(item.player_name);
            if (item.item_name) details.push(item.item_name);
            if (Number(item.value_gp) > 0) details.push(Number(item.value_gp).toLocaleString('en-US') + ' GP');
            summary.textContent = details.length ? details.join(' - ') : (item.raw_message || 'Wydarzenie klanu');
            const meta = document.createElement('small');
            meta.textContent = [item.source_name, formatDate(item.created_at)].filter(Boolean).join(' | ');
            main.append(heading, summary, meta);
            card.append(main);
            const remove = makeDeleteButton(item.id);
            if (remove) card.append(remove);
            list.append(card);
        }
    }

    function renderGallery(items) {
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
            const copy = document.createElement('div');
            copy.className = 'clan-drop-copy';
            const title = document.createElement('h4');
            title.textContent = item.itemName || 'Drop';
            const owner = document.createElement('p');
            owner.textContent = item.playerName || 'Nieznany gracz';
            const meta = document.createElement('small');
            const parts = [];
            if (Number(item.valueGp) > 0) parts.push(Number(item.valueGp).toLocaleString('en-US') + ' GP');
            if (item.sourceName) parts.push(item.sourceName);
            parts.push(formatDate(item.sharedAt));
            meta.textContent = parts.join(' | ');
            copy.append(title, owner, meta);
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
            renderWeeklyDrop(data.weeklyBestDrop || null, data.weeklyBestEntryCount || 0);
            renderWeeklyStats(data.weeklyDropStats || null, data.weeklyDropDetails || []);
            renderAchievements(Array.isArray(data.achievements) ? data.achievements : []);
            renderGallery(Array.isArray(data.drops) ? data.drops : []);
        } catch (error) {
            state(weeklyDrop, 'Nie udalo sie pobrac Dropu tygodnia.', true);
            state(list, error.message || 'Nie udalo sie pobrac osiagniec.', true);
            state(gallery, 'Galeria jest chwilowo niedostepna.', true);
        } finally {
            loading = false;
            refreshButton.disabled = false;
        }
    }

    refreshButton.addEventListener('click', load);
    load();
})();
