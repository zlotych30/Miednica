/* ==========================================================================
 * OSRS TABS — registry and isolated logic for all calculator/reference tabs.
 *
 * Responsibility: news, prayer, herblore, herbs, farming, Miscellania,
 * smithing, lunars, crafting, runecraft, fletching and cooking panels.
 * DOM: #panel-* roots and their documented table/search IDs.
 * Dependency: OSRS_CORE from site.js (must load first).
 * Public API: immutable global lexical binding OSRS_TABS; news module methods
 * are also used by chat.js for admin authentication.
 * Initialization: site.js calls each module's init() after DOMContentLoaded.
 * Do not put chat, radio, popup or background effects in this file.
 * ========================================================================== */
'use strict';

// =========================================================================
        // REJESTR NIEZALEZNYCH ZAKLADEK (OSRS_TABS)
        // =========================================================================
        const OSRS_TABS_REGISTRY = {};

        // -------------------------------------------------------------------------
        // MODUL 1: NEWSY
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.news = OSRS_CORE.safeModule('news', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-news');
            const STORAGE_POSTS_KEY = 'mennica_osrs_news_posts_v1';
            const STORAGE_PASS_KEY = 'mennica_osrs_news_admin_pass_v1';
            const DEFAULT_ADMIN_PASS = 'osrsadmin123';
            const ADMIN_DISCORD_IDS = [];

            let isAdminUnlocked = false;
            let selectedImageData = '';
            let postsList = [];

            function hasHttpBackend() {
                return /^https?:$/i.test(window.location.protocol);
            }

            function getSavedAdminPass() {
                try {
                    return localStorage.getItem(STORAGE_PASS_KEY) || DEFAULT_ADMIN_PASS;
                } catch (e) {
                    return DEFAULT_ADMIN_PASS;
                }
            }

            function saveLocalPosts(list) {
                try {
                    localStorage.setItem(STORAGE_POSTS_KEY, JSON.stringify(list));
                } catch (e) {}
            }

            function loadLocalPosts() {
                try {
                    const parsed = JSON.parse(localStorage.getItem(STORAGE_POSTS_KEY) || '[]');
                    return Array.isArray(parsed) ? parsed : [];
                } catch (e) {
                    return [];
                }
            }

            function checkDiscordAdminAccess() {
                try {
                    const savedUser = JSON.parse(localStorage.getItem('osrsDiscordUser') || 'null');
                    if (savedUser && savedUser.id && ADMIN_DISCORD_IDS.includes(String(savedUser.id))) {
                        isAdminUnlocked = true;
                    }
                } catch (e) {}
            }

            function updateAdminUi() {
                checkDiscordAdminAccess();
                const loginBox = dom.byId('newsAdminLoginBox');
                const editorBox = dom.byId('newsAdminEditorBox');
                const toggleBtn = dom.byId('btnToggleNewsAdmin');
                const wrapper = dom.byId('newsAdminWrapper');
                if (toggleBtn) {
                    toggleBtn.style.display = isAdminUnlocked ? 'inline-block' : 'none';
                }
                if (wrapper && !isAdminUnlocked) {
                    wrapper.style.display = 'none';
                }
                if (loginBox && editorBox) {
                    if (isAdminUnlocked) {
                        loginBox.style.display = 'none';
                        editorBox.style.display = 'block';
                    } else {
                        loginBox.style.display = 'flex';
                        editorBox.style.display = 'none';
                    }
                }
                if (window.OSRS_AUTH_CHAT && typeof window.OSRS_AUTH_CHAT.setAdminChatAccess === 'function') {
                    window.OSRS_AUTH_CHAT.setAdminChatAccess(isAdminUnlocked);
                }
                renderPosts();
            }

            function toggleAdminBar() {
                if (!isAdminUnlocked) {
                    OSRS_CORE.showToast('Wpisz haslo admina na czacie w lewym dolnym rogu!');
                    return;
                }
                const wrapper = dom.byId('newsAdminWrapper');
                if (!wrapper) return;
                const willShow = wrapper.style.display === 'none';
                wrapper.style.display = willShow ? 'block' : 'none';
                if (willShow) updateAdminUi();
            }

            async function verifyPassword(rawPassword) {
                const typed = String(rawPassword || '').trim();
                if (!typed) return false;

                if (hasHttpBackend()) {
                    try {
                        const response = await fetch('/api/admin/login', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ password: typed })
                        });
                        if (response.ok) {
                            isAdminUnlocked = true;
                            updateAdminUi();
                            return true;
                        }
                    } catch (e) {}
                }

                if (typed === getSavedAdminPass()) {
                    isAdminUnlocked = true;
                    updateAdminUi();
                    return true;
                }
                return false;
            }

            async function unlockAdmin() {
                const input = dom.byId('newsAdminPasswordInput');
                if (!input) return;
                const typed = input.value.trim();
                if (!typed) {
                    OSRS_CORE.showToast('Wpisz haslo administratora!');
                    return;
                }

                const ok = await verifyPassword(typed);
                if (ok) {
                    input.value = '';
                    OSRS_CORE.showToast('Zalogowano jako administrator oraz DJ radia! Możesz pauzować i pomijać utwory.');
                } else {
                    OSRS_CORE.showToast('Nieprawidlowe haslo administratora!');
                }
            }

            async function lockAdmin() {
                try {
                    const response = await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
                    if (!response.ok) throw new Error('Nie udało się unieważnić sesji administratora.');
                } catch (error) {
                    OSRS_CORE.showToast(error.message || 'Błąd wylogowania. Spróbuj ponownie.');
                    return false;
                }
                isAdminUnlocked = false;
                updateAdminUi();
                OSRS_CORE.showToast('Wylogowano z panelu administratora, czatu i DJ radia.');
                return true;
            }

            function changeAdminPassword() {
                if (!isAdminUnlocked) return;
                const candidate = dom.byId('newsPostTitleInput')?.value.trim();
                if (candidate && candidate.length >= 4) {
                    try {
                        localStorage.setItem(STORAGE_PASS_KEY, candidate);
                    } catch (e) {}
                    dom.byId('newsPostTitleInput').value = '';
                    OSRS_CORE.showToast('Zapisano nowe haslo administratora!');
                } else {
                    OSRS_CORE.showToast('Wpisz nowe haslo (min. 4 znaki) w pole Tytul i kliknij Zmien haslo.');
                }
            }

            function compressImageToDataUrl(file) {
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onerror = () => reject(new Error('Blad odczytu pliku'));
                    reader.onload = ev => {
                        const img = new Image();
                        img.onerror = () => reject(new Error('Nieprawidlowy format obrazu'));
                        img.onload = () => {
                            const maxDim = 960;
                            let w = img.width;
                            let h = img.height;
                            if (w > maxDim || h > maxDim) {
                                if (w > h) {
                                    h = Math.round((h * maxDim) / w);
                                    w = maxDim;
                                } else {
                                    w = Math.round((w * maxDim) / h);
                                    h = maxDim;
                                }
                            }
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            ctx.drawImage(img, 0, 0, w, h);
                            resolve(canvas.toDataURL('image/jpeg', 0.82));
                        };
                        img.src = ev.target.result;
                    };
                    reader.readAsDataURL(file);
                });
            }

            async function handleImageFileSelect(event) {
                const file = event?.target?.files?.[0];
                if (!file) return;
                try {
                    const dataUrl = await compressImageToDataUrl(file);
                    selectedImageData = dataUrl;
                    const urlInput = dom.byId('newsPostUrlInput');
                    if (urlInput) urlInput.value = '';
                    const preview = dom.byId('newsPostPreviewImg');
                    if (preview) {
                        preview.src = dataUrl;
                        preview.style.display = 'block';
                    }
                    OSRS_CORE.showToast('Zaladowano zdjecie z dysku!');
                } catch (err) {
                    OSRS_CORE.showToast('Nie udalo sie wczytac zdjecia.');
                }
            }

            function handleImageUrlInput(event) {
                const url = (event?.target?.value || '').trim();
                selectedImageData = url;
                const preview = dom.byId('newsPostPreviewImg');
                if (!preview) return;
                if (url) {
                    preview.src = url;
                    preview.style.display = 'block';
                } else {
                    preview.style.display = 'none';
                    preview.removeAttribute('src');
                }
            }

            function resetForm() {
                const titleEl = dom.byId('newsPostTitleInput');
                const fileEl = dom.byId('newsPostFileInput');
                const urlEl = dom.byId('newsPostUrlInput');
                const capEl = dom.byId('newsPostCaptionInput');
                const preview = dom.byId('newsPostPreviewImg');
                if (titleEl) titleEl.value = '';
                if (fileEl) fileEl.value = '';
                if (urlEl) urlEl.value = '';
                if (capEl) capEl.value = '';
                selectedImageData = '';
                if (preview) {
                    preview.style.display = 'none';
                    preview.removeAttribute('src');
                }
            }

            function renderPosts() {
                const listEl = dom.byId('newsListContainer');
                const statusEl = dom.byId('newsSyncStatus');
                if (!listEl) return;

                if (statusEl) {
                    statusEl.textContent = `Wpisy: ${postsList.length}`;
                }

                if (!postsList || postsList.length === 0) {
                    listEl.innerHTML = `
                        <article class="news-glass-card no-image is-empty">
                            <div class="news-glass-content">
                                <h3 class="news-glass-title">Brak wpisow</h3>
                                <p class="news-glass-body">Kliknij "Panel Admina" u gory, aby dodac pierwsze zdjecie z podpisem.</p>
                            </div>
                        </article>
                    `;
                    return;
                }

                const sorted = [...postsList].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
                listEl.innerHTML = sorted.map(post => {
                    const displayTitle = OSRS_CORE.stripPolishDiacritics(post.title || '');
                    const hasImage = Boolean(post.imageUrl);
                    const imgHtml = hasImage
                        ? `<div class="news-glass-media">
                               <img src="${OSRS_CORE.escapeHtml(post.imageUrl)}" loading="lazy" onerror="this.onerror=null;this.src='https://placehold.co/800x500/2b241b/c2b29b?text=Brak+zdjecia';" alt="${OSRS_CORE.escapeHtml(displayTitle || 'Zdjecie')}">
                           </div>`
                        : '';
                    const titleHtml = displayTitle
                        ? `<h3 class="news-glass-title">${OSRS_CORE.escapeHtml(displayTitle)}</h3>`
                        : '';
                    const deleteBtnHtml = isAdminUnlocked
                        ? `<button type="button" class="news-glass-delete" onclick="OSRS_TABS.news.deletePost('${OSRS_CORE.escapeHtml(post.id)}')">Usun</button>`
                        : '';

                    return `
                        <article class="news-glass-card${hasImage ? '' : ' no-image'}">
                            ${imgHtml}
                            <div class="news-glass-content">
                                <div class="news-glass-meta">
                                    <span class="news-glass-date">${OSRS_CORE.escapeHtml(post.dateLabel || '')}</span>
                                    ${deleteBtnHtml}
                                </div>
                                ${titleHtml}
                                <p class="news-glass-body">${OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(post.caption || ''))}</p>
                            </div>
                        </article>
                    `;
                }).join('');
            }

            async function publishPost(event) {
                event.preventDefault();
                if (!isAdminUnlocked) {
                    OSRS_CORE.showToast('Brak uprawnien administratora!');
                    return;
                }

                const title = (dom.byId('newsPostTitleInput')?.value || '').trim();
                const caption = (dom.byId('newsPostCaptionInput')?.value || '').trim();
                const imageUrl = (selectedImageData || dom.byId('newsPostUrlInput')?.value || '').trim();

                if (!imageUrl) {
                    OSRS_CORE.showToast('Wybierz zdjecie z dysku lub podaj link URL!');
                    return;
                }
                if (!caption) {
                    OSRS_CORE.showToast('Wpisz podpis pod zdjeciem!');
                    return;
                }

                const now = new Date();
                const dateLabel = now.toLocaleDateString('pl-PL', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                });

                const newPost = {
                    id: 'post_' + Date.now(),
                    title,
                    caption,
                    imageUrl,
                    dateLabel,
                    createdAt: Date.now()
                };

                const btn = dom.byId('btnPublishNewsPost');
                if (btn) btn.disabled = true;

                try {
                    if (hasHttpBackend()) {
                        try {
                            const res = await fetch('/api/admin/news', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(newPost)
                            });
                            if (res.ok) {
                                await loadPosts();
                                resetForm();
                                OSRS_CORE.showToast('Opublikowano zdjecie z podpisem!');
                                return;
                            }
                        } catch (e) {}
                    }

                    postsList.unshift(newPost);
                    saveLocalPosts(postsList);
                    renderPosts();
                    resetForm();
                    OSRS_CORE.showToast('Opublikowano i zapisano zdjecie z podpisem!');
                } finally {
                    if (btn) btn.disabled = false;
                }
            }

            async function deletePost(postId) {
                if (!isAdminUnlocked || !postId) return;

                if (hasHttpBackend()) {
                    try {
                        const res = await fetch('/api/admin/news', {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ id: postId })
                        });
                        if (res.ok) {
                            await loadPosts();
                            OSRS_CORE.showToast('Usunieto wpis z zakladki Newsy.');
                            return;
                        }
                    } catch (e) {}
                }

                postsList = postsList.filter(p => p.id !== postId);
                saveLocalPosts(postsList);
                renderPosts();
                OSRS_CORE.showToast('Usunieto wpis z zakladki Newsy.');
            }

            async function loadPosts() {
                if (hasHttpBackend()) {
                    try {
                        const response = await fetch('/api/news', { cache: 'no-store' });
                        if (response.ok) {
                            const remote = await response.json();
                            if (Array.isArray(remote)) {
                                postsList = remote;
                                renderPosts();
                                return;
                            }
                        }
                    } catch (e) {}
                }
                postsList = loadLocalPosts();
                renderPosts();
            }

            async function initStorage() {
                checkDiscordAdminAccess();
                updateAdminUi();
                await loadPosts();
            }

            return {
                init: initStorage,
                isUnlocked: () => isAdminUnlocked,
                verifyPassword,
                toggleAdminBar,
                unlockAdmin,
                lockAdmin,
                changeAdminPassword,
                handleImageFileSelect,
                handleImageUrlInput,
                resetForm,
                publishPost,
                deletePost
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 2: PRAYER
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.prayer = OSRS_CORE.safeModule('prayer', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-prayer');
            const state = {
                headers: [],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('prayerSheetSearch')?.value || '').toLowerCase().trim();
                    const filtered = q ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : this.rows;
                    OSRS_CORE.renderInteractiveOsrsTable('prayerSheetThead', 'prayerSheetTbody', this.headers, filtered, this, dom);
                }
            };

            async function load(manual = false) {
                const tbody = dom.byId('prayerSheetTbody');
                if (tbody && state.rows.length === 0) {
                    tbody.innerHTML = `<tr><td style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Prayer...</td></tr>`;
                }
                try {
                    let rows = null;
                    const prayerGid = await OSRS_CORE.discoverSheetGidByName(['prayer']);
                    if (prayerGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Prayer', prayerGid, manual);
                            if (res && res.length > 3) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Prayer', 'Prayer ']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 3) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Prayer');

                    let headerIdx = -1;
                    let headTypeColIdx = -1;
                    for (let r = 0; r < rows.length; r++) {
                        const colIdx = rows[r].findIndex(c => /head\s*type/i.test(String(c || '').trim()));
                        if (colIdx !== -1) {
                            headerIdx = r;
                            headTypeColIdx = colIdx;
                            break;
                        }
                    }

                    if (headerIdx === -1 || headTypeColIdx === -1) {
                        throw new Error('Nie znaleziono tabeli Head Type w arkuszu Prayer');
                    }

                    const headerRow = rows[headerIdx];
                    const defaultHeaders = ['Head Type', 'Cost', 'Experience', 'Gp/xp', 'XP/H (no cannon)', 'XP/H (cannon)'];

                    const findColAfter = (regex, fallbackOffset) => {
                        for (let c = headTypeColIdx; c < Math.min(headerRow.length, headTypeColIdx + 12); c++) {
                            if (regex.test(String(headerRow[c] || '').trim())) return c;
                        }
                        return headTypeColIdx + fallbackOffset;
                    };

                    let lvlColIdx = -1;
                    for (let c = Math.max(0, headTypeColIdx - 2); c < Math.min(headerRow.length, headTypeColIdx + 12); c++) {
                        if (/^(level|lvl)$/i.test(String(headerRow[c] || '').trim())) {
                            lvlColIdx = c;
                            break;
                        }
                    }

                    const finalCols = [
                        headTypeColIdx,
                        findColAfter(/^cost$/i, 1),
                        findColAfter(/^(experience|exp|xp)$/i, 2),
                        findColAfter(/gp\s*\/\s*(xp|exp)/i, 3),
                        findColAfter(/no\s*cannon/i, 4),
                        findColAfter(/(^|[^a-z])cannon/i, 5)
                    ];

                    if (lvlColIdx !== -1) {
                        finalCols.unshift(lvlColIdx);
                        state.headers = ['LVL', ...defaultHeaders];
                    } else {
                        state.headers = defaultHeaders;
                    }

                    const parsedRows = [];
                    for (let r = headerIdx + 1; r < rows.length; r++) {
                        const row = rows[r];
                        if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                        const headName = String(row[headTypeColIdx] || '').trim();
                        if (!headName) {
                            if (parsedRows.length > 0) break;
                            continue;
                        }
                        if (/^(head\s*type|bone|ashes|method|prayer|level|target|starting|current|difference|total|required|hours)/i.test(headName)) {
                            break;
                        }

                        const extracted = finalCols.map(c => String(row[c] || '').trim());
                        const checkSlice = lvlColIdx !== -1 ? extracted.slice(2) : extracted.slice(1);
                        if (checkSlice.some(v => v && v !== '-')) {
                            parsedRows.push(extracted);
                        }
                    }

                    state.rows = parsedRows;
                    state.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Prayer!');
                } catch (err) {
                    dom.renderError('prayerSheetTbody', 7, 'Blad pobierania arkusza Prayer. Kliknij Odswiez lub otworz Arkusz.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => state.render()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 3: HERBLORE
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.herblore = OSRS_CORE.safeModule('herblore', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-herblore');
            const state = {
                headers: ['LVL', 'Potion', 'Primary (unf pot)', 'Secondary', 'Profit', 'XP', 'GP/XP', 'XP/Hour'],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('herbloreSheetSearch')?.value || '').toLowerCase().trim();
                    const filtered = q
                        ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : this.rows;
                    renderHerbloreTable(filtered);
                }
            };

            function formatCombinedIngredient(name, price) {
                const cleanName = OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(name || ''));
                const cleanPrice = OSRS_CORE.stripPolishDiacritics(price || '').trim();
                if (!cleanPrice || cleanPrice === '-') return cleanName;
                const zeroStyle = cleanPrice === '0' ? ' style="color: #ff4d4d;"' : '';
                return `${cleanName}<span class="osrs-cell-subprice"${zeroStyle}>${OSRS_CORE.escapeHtml(cleanPrice)}</span>`;
            }

            function renderHerbloreTable(rowsToShow) {
                const thead = dom.byId('herbloreSheetThead');
                const tbody = dom.byId('herbloreSheetTbody');
                if (!thead || !tbody) return;

                thead.innerHTML = `<tr>${state.headers.map((h, idx) => {
                    const arrow = state.sortCol === idx ? (state.sortAsc ? ' ▲' : ' ▼') : '';
                    const divider = idx === 3 ? ' class="osrs-col-divider"' : '';
                    return `<th data-col-idx="${idx}"${divider}>${OSRS_CORE.escapeHtml(h)}${arrow}</th>`;
                }).join('')}</tr>`;

                thead.querySelectorAll('th').forEach(th => {
                    th.addEventListener('click', () => {
                        const colIdx = Number(th.getAttribute('data-col-idx'));
                        if (state.sortCol === colIdx) {
                            state.sortAsc = !state.sortAsc;
                        } else {
                            state.sortCol = colIdx;
                            state.sortAsc = true;
                        }
                        state.render();
                    });
                });

                let displayRows = rowsToShow.map(r => r.slice());
                if (typeof state.sortCol === 'number' && state.sortCol >= 0) {
                    const col = state.sortCol;
                    const asc = state.sortAsc ? 1 : -1;
                    displayRows.sort((a, b) => {
                        const va = a[col] || '';
                        const vb = b[col] || '';
                        const na = OSRS_CORE.parseNumericValue(va);
                        const nb = OSRS_CORE.parseNumericValue(vb);
                        if (!isNaN(na) && !isNaN(nb)) {
                            return (na - nb) * asc;
                        }
                        return String(va).localeCompare(String(vb)) * asc;
                    });
                }

                if (displayRows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color: var(--osrs-orange); padding: 12px;">Brak pasujacych mikstur.</td></tr>`;
                    return;
                }

                let maxGpXp = -Infinity;
                displayRows.forEach(r => {
                    const val = OSRS_CORE.parseNumericValue(r[6]);
                    if (!isNaN(val) && val > maxGpXp) maxGpXp = val;
                });

                tbody.innerHTML = displayRows.map(r => {
                    const lvl = OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(r[0] || ''));
                    const potionHtml = formatCombinedIngredient(r[1], r[8]);
                    const primaryHtml = formatCombinedIngredient(r[2], r[9]);
                    const secondaryHtml = formatCombinedIngredient(r[3], r[10]);

                    const profitClean = OSRS_CORE.stripPolishDiacritics(r[4] || '');
                    const profitNum = OSRS_CORE.parseNumericValue(profitClean);
                    const profitStyle = (!isNaN(profitNum) && profitNum < 0) ? ' style="color: #ff4d4d !important;"' : '';

                    const xpClean = OSRS_CORE.stripPolishDiacritics(r[5] || '');

                    const gpXpClean = OSRS_CORE.stripPolishDiacritics(r[6] || '');
                    const gpXpNum = OSRS_CORE.parseNumericValue(gpXpClean);
                    const isTopGpXp = !isNaN(gpXpNum) && gpXpNum === maxGpXp && maxGpXp > -Infinity;
                    const gpXpClass = isTopGpXp ? 'osrs-cell-num osrs-cell-top-profit' : 'osrs-cell-num';
                    const gpXpStyle = (!isTopGpXp && !isNaN(gpXpNum) && gpXpNum < 0) ? ' style="color: #ff4d4d !important;"' : '';

                    const xpHourClean = OSRS_CORE.stripPolishDiacritics(r[7] || '');

                    return `
                        <tr>
                            <td class="osrs-cell-num" style="text-align: center; color: var(--osrs-cyan) !important;">${lvl}</td>
                            <td class="osrs-cell-highlight">${potionHtml}</td>
                            <td>${primaryHtml}</td>
                            <td class="osrs-col-divider">${secondaryHtml}</td>
                            <td class="osrs-cell-num"${profitStyle}>${OSRS_CORE.escapeHtml(profitClean)}</td>
                            <td class="osrs-cell-num">${OSRS_CORE.escapeHtml(xpClean)}</td>
                            <td class="${gpXpClass}"${gpXpStyle}>${OSRS_CORE.escapeHtml(gpXpClean)}</td>
                            <td class="osrs-cell-num">${OSRS_CORE.escapeHtml(xpHourClean)}</td>
                        </tr>
                    `;
                }).join('');
            }

            async function load(manual = false) {
                const tbody = dom.byId('herbloreSheetTbody');
                if (tbody && state.rows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="8" style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Herblore...</td></tr>`;
                }

                try {
                    let rows = null;
                    const herbloreGid = await OSRS_CORE.discoverSheetGidByName(['herblore']);
                    if (herbloreGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Herblore', herbloreGid, manual);
                            if (res && res.length > 3) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Herblore', 'Herblore ']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 3 && res.some(r => r.some(c => /^potion$/i.test(String(c || '').trim())))) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Herblore');

                    let headerIdx = -1;
                    let levelColIdx = -1;
                    let potionColIdx = -1;

                    for (let r = 0; r < rows.length; r++) {
                        const row = rows[r];
                        const pIdx = row.findIndex(c => /^potion$/i.test(String(c || '').trim()));
                        if (pIdx !== -1) {
                            headerIdx = r;
                            potionColIdx = pIdx;
                            for (let c = Math.max(0, pIdx - 2); c < pIdx; c++) {
                                if (/^(level|lvl)$/i.test(String(row[c] || '').trim())) {
                                    levelColIdx = c;
                                    break;
                                }
                            }
                            if (levelColIdx === -1 && pIdx > 0) levelColIdx = pIdx - 1;
                            break;
                        }
                    }

                    if (headerIdx === -1 || potionColIdx === -1) {
                        throw new Error('Nie znaleziono naglowkow tabeli Herblore');
                    }

                    const headerRow = rows[headerIdx];
                    const findCol = (regex, fallback) => {
                        for (let c = potionColIdx; c < headerRow.length; c++) {
                            if (regex.test(String(headerRow[c] || '').trim())) return c;
                        }
                        return fallback;
                    };

                    const primaryColIdx = findCol(/^primary/i, potionColIdx + 2);
                    const secondaryColIdx = findCol(/^secondary/i, potionColIdx + 4);
                    const profitColIdx = findCol(/^profit$/i, potionColIdx + 6);
                    const xpColIdx = findCol(/^xp$/i, potionColIdx + 7);
                    const gpXpColIdx = findCol(/gp\s*\/\s*xp/i, potionColIdx + 8);
                    const xpHourColIdx = findCol(/xp\s*\/\s*(hour|hr)/i, potionColIdx + 9);

                    const parsed = [];
                    for (let r = headerIdx + 1; r < rows.length; r++) {
                        const row = rows[r];
                        if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                        const lvlStr = String(row[levelColIdx] || '').trim();
                        const potionName = String(row[potionColIdx] || '').trim();
                        if (!potionName) {
                            if (parsed.length > 0) break;
                            continue;
                        }
                        if (/^(level|potion|cleaning|grimy|unfinished|tar|herb)/i.test(potionName)) {
                            if (parsed.length > 0) break;
                            continue;
                        }
                        if (!OSRS_CORE.isNumericLike(lvlStr)) continue;

                        const potionPrice = (potionColIdx + 1 < primaryColIdx) ? String(row[potionColIdx + 1] || '').trim() : '';
                        const primaryName = String(row[primaryColIdx] || '').trim();
                        const primaryPrice = (primaryColIdx + 1 < secondaryColIdx) ? String(row[primaryColIdx + 1] || '').trim() : '';
                        const secondaryName = String(row[secondaryColIdx] || '').trim();
                        const secondaryPrice = (secondaryColIdx + 1 < profitColIdx) ? String(row[secondaryColIdx + 1] || '').trim() : '';

                        const profit = String(row[profitColIdx] || '').trim();
                        const xp = String(row[xpColIdx] || '').trim();
                        const gpXp = String(row[gpXpColIdx] || '').trim();
                        const xpHour = String(row[xpHourColIdx] || '').trim();

                        parsed.push([
                            lvlStr,
                            potionName,
                            primaryName,
                            secondaryName,
                            profit,
                            xp,
                            gpXp,
                            xpHour,
                            potionPrice,
                            primaryPrice,
                            secondaryPrice
                        ]);
                    }

                    state.rows = parsed;
                    state.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Herblore!');
                } catch (err) {
                    dom.renderError('herbloreSheetTbody', 8, 'Blad pobierania arkusza Herblore. Kliknij Odswiez lub otworz Arkusz.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => state.render()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 4: HERBY
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.herby = OSRS_CORE.safeModule('herby', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-herby');
            const grimyState = {
                headers: [],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('grimyHerbsSearch')?.value || '').toLowerCase().trim();
                    const filtered = q ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : this.rows;
                    renderGroupedTable('grimyHerbsThead', 'grimyHerbsTbody', 'Grimy Herb', this.headers, filtered, this);
                }
            };

            const cleanState = {
                headers: [],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('cleanHerbsSearch')?.value || '').toLowerCase().trim();
                    const filtered = q ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : this.rows;
                    renderGroupedTable('cleanHerbsThead', 'cleanHerbsTbody', 'Clean Herbs', this.headers, filtered, this);
                }
            };

            function renderGroupedTable(theadId, tbodyId, herbColLabel, subHeaders, rows, stateObj) {
                const thead = dom.byId(theadId);
                const tbody = dom.byId(tbodyId);
                if (!thead || !tbody) return;

                const defaultSubHeaders = ['Herb', 'Seed', '8 Seeds', '52', '56', '60', '64', '68', '72', '76', '6', '7', '8', '9', '10'];
                const resolvedSubHeaders = defaultSubHeaders.map((defLabel, i) => {
                    const candidate = subHeaders && subHeaders[i] !== undefined ? String(subHeaders[i]).trim() : '';
                    return candidate || defLabel;
                });

                const HERB_FARMING_LEVELS = {
                    'guam leaf': '9',
                    'marrentill': '14',
                    'tarromin': '19',
                    'harralander': '26',
                    'ranarr weed': '32',
                    'toadflax': '38',
                    'irit leaf': '44',
                    'avantoe': '50',
                    'kwuarm': '56',
                    'snapdragon': '62',
                    'cadantine': '67',
                    'lantadyme': '73',
                    'dwarf weed': '79',
                    'torstol': '85'
                };

                const headers = ['LVL', herbColLabel, ...resolvedSubHeaders];

                thead.innerHTML = `
                    <tr>
                        <th rowspan="2" data-col-idx="0" style="vertical-align: middle; text-align: center;">LVL${stateObj.sortCol === 0 ? (stateObj.sortAsc ? ' ▲' : ' ▼') : ''}</th>
                        <th rowspan="2" data-col-idx="1" class="osrs-col-divider" style="vertical-align: middle;">${OSRS_CORE.escapeHtml(herbColLabel)}${stateObj.sortCol === 1 ? (stateObj.sortAsc ? ' ▲' : ' ▼') : ''}</th>
                        <th colspan="3" class="osrs-th-group osrs-col-divider" style="cursor: default;">Price</th>
                        <th colspan="7" class="osrs-th-group osrs-col-divider" style="cursor: default;">Per Run Profit (8 Patches)</th>
                        <th colspan="5" class="osrs-th-group" style="cursor: default;">Per Seed Profit</th>
                    </tr>
                    <tr>
                        ${headers.slice(2).map((h, i) => {
                            const colIdx = i + 2;
                            const arrow = stateObj.sortCol === colIdx ? (stateObj.sortAsc ? ' ▲' : ' ▼') : '';
                            const divider = (colIdx === 4 || colIdx === 11) ? ' class="osrs-col-divider"' : '';
                            return `<th data-col-idx="${colIdx}"${divider} style="min-width: 34px; text-align: center;">${OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(String(h)))}${arrow}</th>`;
                        }).join('')}
                    </tr>
                `;

                thead.querySelectorAll('th[data-col-idx]').forEach(th => {
                    th.addEventListener('click', () => {
                        const colIdx = Number(th.getAttribute('data-col-idx'));
                        if (stateObj.sortCol === colIdx) {
                            stateObj.sortAsc = !stateObj.sortAsc;
                        } else {
                            stateObj.sortCol = colIdx;
                            stateObj.sortAsc = true;
                        }
                        stateObj.render();
                    });
                });

                let displayRows = rows.map(r => {
                    const base = Array.isArray(r) ? r.slice() : [];
                    const herbNameLower = String(base[0] || '').toLowerCase();
                    const matchedKey = Object.keys(HERB_FARMING_LEVELS).find(k => herbNameLower.includes(k));
                    const lvlVal = matchedKey ? HERB_FARMING_LEVELS[matchedKey] : '';
                    return [lvlVal, ...base];
                });

                if (typeof stateObj.sortCol === 'number' && stateObj.sortCol >= 0) {
                    const col = stateObj.sortCol;
                    const asc = stateObj.sortAsc ? 1 : -1;
                    displayRows.sort((a, b) => {
                        const va = a[col] || '';
                        const vb = b[col] || '';
                        const na = OSRS_CORE.parseNumericValue(va);
                        const nb = OSRS_CORE.parseNumericValue(vb);
                        if (!isNaN(na) && !isNaN(nb)) {
                            return (na - nb) * asc;
                        }
                        return String(va).localeCompare(String(vb)) * asc;
                    });
                }

                if (displayRows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="17" style="text-align:center; color: var(--osrs-orange); padding: 12px;">Brak pasujacych wierszy.</td></tr>`;
                    return;
                }

                const maxPerCol = {};
                for (let col = 5; col <= 11; col++) {
                    let maxVal = -Infinity;
                    displayRows.forEach(r => {
                        const num = OSRS_CORE.parseNumericValue(r[col]);
                        if (!isNaN(num) && num > maxVal) {
                            maxVal = num;
                        }
                    });
                    if (maxVal > -Infinity) {
                        maxPerCol[col] = maxVal;
                    }
                }

                tbody.innerHTML = displayRows.map(r => {
                    const cells = Array.from({ length: 17 }, (_, idx) => {
                        const raw = r[idx] !== undefined ? String(r[idx]) : '';
                        const clean = OSRS_CORE.stripPolishDiacritics(raw);
                        const dividerClass = (idx === 1 || idx === 4 || idx === 11) ? ' osrs-col-divider' : '';
                        if (idx === 0) {
                            return `<td class="osrs-cell-num" style="text-align: center; color: var(--osrs-cyan) !important;">${OSRS_CORE.escapeHtml(clean)}</td>`;
                        }
                        if (idx === 1) {
                            return `<td class="osrs-cell-highlight${dividerClass}">${OSRS_CORE.escapeHtml(clean)}</td>`;
                        }
                        if (OSRS_CORE.isNumericLike(clean)) {
                            const numVal = OSRS_CORE.parseNumericValue(clean);
                            const isTopProfit = (idx >= 5 && idx <= 11 && maxPerCol[idx] !== undefined && numVal === maxPerCol[idx]);
                            const topClass = isTopProfit ? ' osrs-cell-top-profit' : '';
                            const negStyle = (!isTopProfit && numVal < 0) ? ' style="color: #ff4d4d !important;"' : '';
                            return `<td class="osrs-cell-num${topClass}${dividerClass}"${negStyle}>${OSRS_CORE.escapeHtml(clean)}</td>`;
                        }
                        return `<td class="${dividerClass.trim()}">${OSRS_CORE.escapeHtml(clean)}</td>`;
                    }).join('');
                    return `<tr>${cells}</tr>`;
                }).join('');
            }

            async function load(manual = false) {
                const grimyBody = dom.byId('grimyHerbsTbody');
                if (grimyBody && grimyState.rows.length === 0) {
                    grimyBody.innerHTML = `<tr><td colspan="17" style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Farming Herbs...</td></tr>`;
                }
                try {
                    const sheetCandidates = ['Farming Herbs', 'Farming Herbs ', 'Farming herbs'];
                    let rows = null;
                    for (const name of sheetCandidates) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                            if (res && res.length > 3 && res.some(r => r.some(c => /grimy|guam|ranarr|torstol/i.test(c))) && !res.some(r => r.some(c => /^potion$/i.test(String(c || '').trim())))) {
                                rows = res;
                                break;
                            }
                        } catch (e) {}
                    }

                    if (!rows) {
                        const farmingHerbsGid = await OSRS_CORE.discoverSheetGidByName(['farming herb']);
                        if (farmingHerbsGid) {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Farming Herbs', farmingHerbsGid, manual);
                            if (res && res.length > 3) rows = res;
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Farming Herbs');

                    const herbNamesOrder = [
                        'guam leaf', 'marrentill', 'tarromin', 'harralander', 'ranarr weed',
                        'toadflax', 'irit leaf', 'avantoe', 'kwuarm', 'snapdragon',
                        'cadantine', 'lantadyme', 'dwarf weed', 'torstol'
                    ];

                    let subHeaderIdx = rows.findIndex(r =>
                        r.some(c => /^herb$/i.test(String(c || '').trim())) &&
                        r.some(c => /^seed$/i.test(String(c || '').trim()))
                    );
                    if (subHeaderIdx === -1) {
                        subHeaderIdx = rows.findIndex(r => r.some(c => /8\s*seeds/i.test(String(c || '').trim())));
                    }

                    const subRow = subHeaderIdx !== -1 ? rows[subHeaderIdx] : [];
                    const blockStarts = [];
                    for (let c = 0; c < subRow.length; c++) {
                        if (/^herb$/i.test(String(subRow[c] || '').trim()) && c > 0) {
                            blockStarts.push(c - 1);
                        }
                    }
                    if (blockStarts.length === 0) blockStarts.push(0);

                    const extract16ColSection = (startRowIdx, startCol) => {
                        const out = [];
                        const seen = new Set();
                        const subRowRef = subHeaderIdx !== -1 ? rows[subHeaderIdx] : [];
                        const firstRunCol = (() => {
                            for (let offset = 4; offset <= 7; offset++) {
                                if (/^52$/.test(String(subRowRef[startCol + offset] || '').trim())) {
                                    return offset;
                                }
                            }
                            return 5;
                        })();
                        const firstSeedCol = (() => {
                            for (let offset = firstRunCol + 6; offset <= firstRunCol + 9; offset++) {
                                if (/^6$/.test(String(subRowRef[startCol + offset] || '').trim())) {
                                    return offset;
                                }
                            }
                            return firstRunCol + 7;
                        })();

                        const colOffsets = [
                            0, 1, 2, 3,
                            firstRunCol, firstRunCol + 1, firstRunCol + 2, firstRunCol + 3, firstRunCol + 4, firstRunCol + 5, firstRunCol + 6,
                            firstSeedCol, firstSeedCol + 1, firstSeedCol + 2, firstSeedCol + 3, firstSeedCol + 4
                        ];

                        for (let r = startRowIdx; r < rows.length; r++) {
                            const row = rows[r];
                            const name = String(row[startCol] || '').trim();
                            if (!name) continue;
                            const lower = name.toLowerCase();
                            const matchedHerb = herbNamesOrder.find(h => lower === h || lower.includes(h));
                            if (!matchedHerb || seen.has(matchedHerb)) continue;

                            const slice = colOffsets.map(off => String(row[startCol + off] || '').trim());
                            if (slice.slice(1).some(v => v && v !== '-')) {
                                seen.add(matchedHerb);
                                out.push(slice);
                            }
                            if (matchedHerb === 'torstol') break;
                        }
                        return out;
                    };

                    const extractSubHeaders = (subRowSource, startCol) => {
                        const firstRunCol = (() => {
                            for (let offset = 4; offset <= 7; offset++) {
                                if (/^52$/.test(String(subRowSource[startCol + offset] || '').trim())) {
                                    return offset;
                                }
                            }
                            return 5;
                        })();
                        const firstSeedCol = (() => {
                            for (let offset = firstRunCol + 6; offset <= firstRunCol + 9; offset++) {
                                if (/^6$/.test(String(subRowSource[startCol + offset] || '').trim())) {
                                    return offset;
                                }
                            }
                            return firstRunCol + 7;
                        })();
                        const offsets = [
                            1, 2, 3,
                            firstRunCol, firstRunCol + 1, firstRunCol + 2, firstRunCol + 3, firstRunCol + 4, firstRunCol + 5, firstRunCol + 6,
                            firstSeedCol, firstSeedCol + 1, firstSeedCol + 2, firstSeedCol + 3, firstSeedCol + 4
                        ];
                        return offsets.map(off => String(subRowSource[startCol + off] || '').trim());
                    };

                    const dataStartRow = subHeaderIdx !== -1 ? subHeaderIdx + 1 : 0;
                    const grimyCol = blockStarts[0];
                    grimyState.headers = extractSubHeaders(subRow, grimyCol);
                    grimyState.rows = extract16ColSection(dataStartRow, grimyCol);

                    if (blockStarts.length >= 2) {
                        const cleanCol = blockStarts[1];
                        cleanState.headers = extractSubHeaders(subRow, cleanCol);
                        cleanState.rows = extract16ColSection(dataStartRow, cleanCol);
                    } else {
                        const secondSubHeaderIdx = rows.findIndex((r, idx) =>
                            idx > dataStartRow + 10 &&
                            r.some(c => /^herb$/i.test(String(c || '').trim())) &&
                            r.some(c => /^seed$/i.test(String(c || '').trim()))
                        );
                        if (secondSubHeaderIdx !== -1) {
                            const subRow2 = rows[secondSubHeaderIdx];
                            const c2 = Math.max(0, subRow2.findIndex(c => /^herb$/i.test(String(c || '').trim())) - 1);
                            cleanState.headers = extractSubHeaders(subRow2, c2);
                            cleanState.rows = extract16ColSection(secondSubHeaderIdx + 1, c2);
                        } else {
                            cleanState.headers = [...grimyState.headers];
                            cleanState.rows = grimyState.rows.map(r => r.slice());
                        }
                    }

                    grimyState.render();
                    cleanState.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Farming Herbs!');
                } catch (err) {
                    dom.renderError('grimyHerbsTbody', 17, 'Blad pobierania arkusza Farming Herbs.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filterGrimy: () => grimyState.render(),
                filterClean: () => cleanState.render()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 5: FARMING TREES
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.trees = OSRS_CORE.safeModule('trees', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-trees');
            const woodState = { headers: [], rows: [], sortCol: -1, sortAsc: true, render() { renderFiltered(); } };
            const fruitState = { headers: [], rows: [], sortCol: -1, sortAsc: true, render() { renderFiltered(); } };
            const specialState = { headers: [], rows: [], sortCol: -1, sortAsc: true, render() { renderFiltered(); } };

            function renderFiltered() {
                const q = (dom.byId('farmingTreesSearch')?.value || '').toLowerCase().trim();
                const filterFn = list => q ? list.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : list;

                OSRS_CORE.renderInteractiveOsrsTable('woodTreesThead', 'woodTreesTbody', woodState.headers, filterFn(woodState.rows), woodState, dom);
                OSRS_CORE.renderInteractiveOsrsTable('fruitTreesThead', 'fruitTreesTbody', fruitState.headers, filterFn(fruitState.rows), fruitState, dom);
                OSRS_CORE.renderInteractiveOsrsTable('specialTreesThead', 'specialTreesTbody', specialState.headers, filterFn(specialState.rows), specialState, dom);
            }

            async function load(manual = false) {
                const tbody = dom.byId('woodTreesTbody');
                if (tbody && woodState.rows.length === 0) {
                    tbody.innerHTML = `<tr><td style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Farming Trees...</td></tr>`;
                }
                try {
                    const sheetCandidates = ['Farming Trees', 'Farming Trees ', 'Farming trees'];
                    let rows = null;
                    for (const name of sheetCandidates) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                            if (res && res.length > 3 && res.some(r => r.some(c => /\b(oak|willow|maple|yew|magic|apple|papaya|dragonfruit|teak|mahogany|redwood)\b/i.test(c)))) {
                                rows = res;
                                break;
                            }
                        } catch (e) {}
                    }

                    if (!rows) {
                        const treesGid = await OSRS_CORE.discoverSheetGidByName(['farming tree']);
                        if (treesGid) {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Farming Trees', treesGid, manual);
                            if (res && res.length > 3) rows = res;
                        }
                    }

                    if (!rows) throw new Error('Brak danych Farming Trees');

                    let headerIdx = rows.findIndex(r => r.some(c => /^(tree|seed|sapling|crop)/i.test(String(c || '').trim())) && r.some(c => /(xp|exp|cost|gp|level|pay)/i.test(String(c || '').trim())));
                    if (headerIdx === -1) headerIdx = rows.findIndex(r => r.filter(Boolean).length >= 4);
                    const rawHeaders = rows[headerIdx] || [];
                    const validCols = rawHeaders.map((h, i) => h ? i : -1).filter(i => i !== -1).slice(0, 8);
                    let headers = validCols.map(i => rawHeaders[i]);

                    const normalizeTreeCell = (val, colHeader) => {
                        let s = String(val || '').trim();
                        if (!s || s === '-' || s === '—') return s;
                        const headerLower = String(colHeader || '').toLowerCase();
                        const isGpXpCol = /gp\s*\/\s*xp/.test(headerLower);
                        if (/^-?[\d,]+\.$/.test(s)) {
                            s = s.slice(0, -1);
                        }
                        if (isGpXpCol && OSRS_CORE.isNumericLike(s)) {
                            const num = OSRS_CORE.parseNumericValue(s);
                            if (!isNaN(num)) {
                                return num.toFixed(2);
                            }
                        }
                        return s;
                    };

                    let allTreeRows = rows.slice(headerIdx + 1)
                        .filter(r => !OSRS_CORE.isDescriptiveParagraphRow(r))
                        .map(r => validCols.map((i, colPos) => normalizeTreeCell(r[i], headers[colPos])))
                        .filter(r => r[0] && r.slice(1).some(v => v && v !== '-'));

                    const TREE_FARMING_LEVELS = {
                        'oak': '15',
                        'willow': '30',
                        'maple': '45',
                        'yew': '60',
                        'magic': '75',
                        'apple': '27',
                        'banana': '33',
                        'orange': '39',
                        'curry': '42',
                        'pineapple': '51',
                        'papaya': '57',
                        'palm': '68',
                        'dragonfruit': '81',
                        'teak': '35',
                        'mahogany': '55',
                        'celastrus': '85',
                        'redwood': '90'
                    };

                    const lvlIdx = headers.findIndex(h => /^(level|lvl)$/i.test(String(h || '').trim()));
                    if (lvlIdx !== -1) {
                        const reorderedIndices = [lvlIdx, ...headers.map((_, i) => i).filter(i => i !== lvlIdx)];
                        headers = reorderedIndices.map((i, pos) => (pos === 0 ? 'LVL' : headers[i]));
                        allTreeRows = allTreeRows.map(r => reorderedIndices.map(i => r[i] || ''));
                    } else {
                        headers = ['LVL', ...headers];
                        allTreeRows = allTreeRows.map(r => {
                            const treeNameLower = String(r[0] || '').toLowerCase();
                            const matchedKey = Object.keys(TREE_FARMING_LEVELS).find(k => treeNameLower.includes(k));
                            const lvlVal = matchedKey ? TREE_FARMING_LEVELS[matchedKey] : '-';
                            return [lvlVal, ...r];
                        });
                    }

                    const woodNames = ['oak', 'willow', 'maple', 'yew', 'magic'];
                    const fruitNames = ['apple', 'banana', 'orange', 'curry', 'pineapple', 'papaya', 'palm', 'dragonfruit'];
                    const specialNames = ['teak', 'mahogany', 'celastrus', 'redwood'];

                    const nameColAfterReorder = 1;
                    const pickAndSortByOrder = (orderList) => {
                        const matched = [];
                        orderList.forEach(key => {
                            const found = allTreeRows.find(r => String(r[nameColAfterReorder] || '').toLowerCase().includes(key) && !matched.includes(r));
                            if (found) matched.push(found.slice());
                        });
                        return matched;
                    };

                    woodState.headers = headers.slice();
                    fruitState.headers = headers.slice();
                    specialState.headers = headers.slice();

                    woodState.sortCol = -1;
                    fruitState.sortCol = -1;
                    specialState.sortCol = -1;

                    woodState.rows = pickAndSortByOrder(woodNames);
                    fruitState.rows = pickAndSortByOrder(fruitNames);
                    specialState.rows = pickAndSortByOrder(specialNames);

                    renderFiltered();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Farming Trees!');
                } catch (err) {
                    dom.renderError('woodTreesTbody', 8, 'Blad pobierania arkusza Farming Trees.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => renderFiltered()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 6: MISCELLANIA
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.miscallenia = OSRS_CORE.safeModule('miscallenia', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-miscallenia');

            function extractBest(rows) {
                if (!rows || rows.length === 0) return null;

                let activityCol = -1;
                let incomeCol = -1;
                let startRow = 0;

                for (let r = 0; r < Math.min(rows.length, 25); r++) {
                    const row = rows[r];
                    const actIdx = row.findIndex(c => /^activity$/i.test(String(c || '').trim()));
                    if (actIdx !== -1) {
                        activityCol = actIdx;
                        for (let c = actIdx + 1; c < row.length; c++) {
                            if (/income|profit|daily|gp/i.test(String(row[c] || '').trim())) {
                                incomeCol = c;
                                break;
                            }
                        }
                        if (incomeCol === -1) incomeCol = actIdx + 1;
                        startRow = r + 1;
                        break;
                    }
                }

                const entries = [];
                if (activityCol !== -1) {
                    for (let r = startRow; r < rows.length; r++) {
                        const row = rows[r];
                        const name = String(row[activityCol] || '').trim();
                        if (!name) continue;
                        if (/max\s*daily\s*income|total|coffer|approval|activity/i.test(name)) break;

                        const rawIncome = String(row[incomeCol] || '').trim();
                        const val = OSRS_CORE.parseNumericValue(rawIncome);
                        if (!isNaN(val)) {
                            entries.push({ name, val, formatted: rawIncome });
                        }
                    }
                }

                if (entries.length > 0) {
                    entries.sort((a, b) => b.val - a.val);
                    return { first: entries[0], second: entries[1] || null };
                }
                return null;
            }

            async function load(manual = false) {
                const actEl = dom.byId('miscalleniaBestActivity');
                const incEl = dom.byId('miscalleniaBestIncome');
                const secActEl = dom.byId('miscalleniaSecondActivity');
                const secIncEl = dom.byId('miscalleniaSecondIncome');
                try {
                    let result = null;
                    const candidateNames = ['Miscellania', 'Miscellania ', 'Miscallenia', 'Miscalenia'];
                    for (const name of candidateNames) {
                        try {
                            const rows = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                            result = extractBest(rows);
                            if (result) break;
                        } catch (e) {}
                    }

                    if (!result) {
                        const catalog = await OSRS_CORE.getSheetGidCatalog();
                        const miscTab = catalog.find(t => t.name.includes('misc'));
                        const candidateGids = miscTab ? [miscTab.gid] : catalog.map(t => t.gid);
                        for (const gid of candidateGids) {
                            try {
                                const rows = await OSRS_CORE.fetchGoogleSheetCsv('Miscellania', gid, manual);
                                result = extractBest(rows);
                                if (result) break;
                            } catch (e) {}
                        }
                    }

                    if (result && result.first) {
                        if (actEl) actEl.textContent = OSRS_CORE.stripPolishDiacritics(result.first.name);
                        if (incEl) incEl.textContent = `${OSRS_CORE.stripPolishDiacritics(result.first.formatted)} gp`;

                        if (result.second) {
                            if (secActEl) secActEl.textContent = OSRS_CORE.stripPolishDiacritics(result.second.name);
                            if (secIncEl) secIncEl.textContent = `${OSRS_CORE.stripPolishDiacritics(result.second.formatted)} gp`;
                        } else {
                            if (secActEl) secActEl.textContent = '-';
                            if (secIncEl) secIncEl.textContent = '-';
                        }
                    } else {
                        if (actEl) actEl.textContent = 'Nie znaleziono danych Activity';
                        if (incEl) incEl.textContent = 'Sprawdz zakladke Miscellania w arkuszu';
                        if (secActEl) secActEl.textContent = '-';
                        if (secIncEl) secIncEl.textContent = '-';
                    }
                    if (manual) OSRS_CORE.showToast('Odswiezono dane Miscellania!');
                } catch (err) {
                    if (actEl) actEl.textContent = 'Blad polaczenia z arkuszem';
                    if (incEl) incEl.textContent = 'Sprobuj odswiezyc';
                    if (secActEl) secActEl.textContent = '-';
                    if (secIncEl) secIncEl.textContent = '-';
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true)
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 7: SMITHING
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.smithing = OSRS_CORE.safeModule('smithing', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-smithing');
            const bfState = {
                headers: [],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('blastFurnaceSearch')?.value || '').toLowerCase().trim();
                    const filtered = q ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : this.rows;
                    OSRS_CORE.renderInteractiveOsrsTable('blastFurnaceThead', 'blastFurnaceTbody', this.headers, filtered, this, dom);
                }
            };

            const itemsState = {
                headers: [],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('smithingItemsSearch')?.value || '').toLowerCase().trim();
                    const filtered = q ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q))) : this.rows;
                    OSRS_CORE.renderInteractiveOsrsTable('smithingItemsThead', 'smithingItemsTbody', this.headers, filtered, this, dom);
                }
            };

            async function load(manual = false) {
                const bfBody = dom.byId('blastFurnaceTbody');
                if (bfBody && bfState.rows.length === 0) {
                    bfBody.innerHTML = `<tr><td style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Smithing...</td></tr>`;
                }

                try {
                    let rows = null;
                    for (const name of ['Smithing', 'Smithing ']) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                            if (res && res.length > 3) {
                                rows = res;
                                break;
                            }
                        } catch (e) {}
                    }

                    if (!rows) {
                        const smithingGid = await OSRS_CORE.discoverSheetGidByName(['smithing']);
                        if (smithingGid) {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Smithing', smithingGid, manual);
                            if (res && res.length > 3) rows = res;
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Smithing');

                    const extract7ColsFromHeader = (headerRow, startCol) => {
                        const cols = [];
                        for (let c = startCol; c < headerRow.length; c++) {
                            const cell = String(headerRow[c] || '').trim();
                            if (cell && cols.length < 7) cols.push(c);
                        }
                        return cols;
                    };

                    const parseSectionTable = (headerRowIdx, headerColIdx, endRowIdx, fallbackHeaders) => {
                        const headerRow = rows[headerRowIdx] || [];
                        const cols = extract7ColsFromHeader(headerRow, headerColIdx);
                        const headers = cols.length >= 7
                            ? cols.map((c, idx) => String(headerRow[c] || '').trim() || fallbackHeaders[idx])
                            : fallbackHeaders.slice();

                        const dataRows = [];
                        for (let r = headerRowIdx + 1; r < endRowIdx; r++) {
                            const row = rows[r];
                            if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;
                            const name = String(row[headerColIdx] || '').trim();
                            if (!name || /^(blast\s*furnace|smithing)$/i.test(name)) continue;
                            if (/^(target\s*(lvl|level)|current\s*(lvl|level)|starting\s*(lvl|level)|target\s*(xp|exp)|current\s*(xp|exp)|starting\s*(xp|exp)|(xp|exp)\s*(needed|remaining|left)|difference)$/i.test(name)) continue;

                            const extracted = cols.length >= 7
                                ? cols.map(c => String(row[c] || '').trim())
                                : [3, 4, 5, 7, 8, 9, 10].map(c => String(row[c] || '').trim());

                            if (extracted.slice(1).some(v => v && v !== '-')) {
                                dataRows.push(extracted);
                            }
                        }
                        return { headers, rows: dataRows };
                    };

                    let bfHeaderPos = null;
                    let smHeaderPos = null;

                    for (let r = 0; r < rows.length; r++) {
                        for (let c = 0; c < rows[r].length; c++) {
                            const cell = String(rows[r][c] || '').trim();
                            if (!bfHeaderPos && /^blast\s*furnace$/i.test(cell)) {
                                bfHeaderPos = { r, c };
                            } else if (!smHeaderPos && /^smithing$/i.test(cell)) {
                                smHeaderPos = { r, c };
                            }
                        }
                    }

                    const defaultBfHeaders = ['Blast Furnace', 'Bar Profit', 'XP', 'Bars/Hr*', 'Profit/Hr', 'Xp/Hr', 'GP/XP'];
                    const defaultSmHeaders = ['Smithing', 'Profit', 'XP', 'Items/Hr', 'Profit/Hr', 'XP/Hr', 'GP/XP'];

                    if (bfHeaderPos && smHeaderPos) {
                        const bfParsed = parseSectionTable(bfHeaderPos.r, bfHeaderPos.c, smHeaderPos.r, defaultBfHeaders);
                        const smParsed = parseSectionTable(smHeaderPos.r, smHeaderPos.c, rows.length, defaultSmHeaders);

                        bfState.headers = bfParsed.headers;
                        bfState.rows = bfParsed.rows;

                        itemsState.headers = smParsed.headers;
                        itemsState.rows = smParsed.rows;
                    }

                    bfState.render();
                    itemsState.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Blast Furnace i Smithing!');
                } catch (err) {
                    dom.renderError('blastFurnaceTbody', 7, 'Blad pobierania arkusza Smithing.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filterBlastFurnace: () => bfState.render(),
                filterSmithingItems: () => itemsState.render()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 8: LUNARS (BEZ SUPERGLASS I BEZ KOLUMNY REQUIRED)
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.lunars = OSRS_CORE.safeModule('lunars', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-lunars');
            let groupedData = [];

            function renderSeparatedTables() {
                const container = dom.byId('lunarsSeparatedContainer');
                if (!container) return;

                const q = (dom.byId('lunarsSheetSearch')?.value || '').toLowerCase().trim();
                container.innerHTML = '';

                groupedData.forEach((group, gIdx) => {
                    if (/superglass/i.test(group.spellName)) return;

                    const filteredRows = q
                        ? group.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : group.rows;

                    if (filteredRows.length === 0 && q) return;

                    const section = document.createElement('div');
                    section.className = 'prayer-sheet-section';
                    const theadId = `lunarsThead_${gIdx}`;
                    const tbodyId = `lunarsTbody_${gIdx}`;

                    section.innerHTML = `
                        <div class="prayer-sheet-header">
                            <div class="prayer-sheet-title osrs-text">
                                <span>${OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(group.spellName))}</span>
                            </div>
                        </div>
                        <div class="prayer-table-wrapper">
                            <table class="osrs-data-table">
                                <thead id="${theadId}"></thead>
                                <tbody id="${tbodyId}"></tbody>
                            </table>
                        </div>
                    `;
                    container.appendChild(section);

                    OSRS_CORE.renderInteractiveOsrsTable(theadId, tbodyId, group.headers, filteredRows, group.sortState, dom);
                });

                if (container.children.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Brak danych w zakladce Lunars.</div>`;
                }
            }

            async function load(manual = false) {
                const container = dom.byId('lunarsSeparatedContainer');
                if (container && groupedData.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Ladowanie danych z arkusza Lunars...</div>`;
                }

                try {
                    const rows = await OSRS_CORE.fetchGoogleSheetCsv('Lunars', null, manual);
                    let headerIdx = rows.findIndex(r => r.some(c => /^spell$/i.test(c)) && r.some(c => /^material$/i.test(c)));
                    if (headerIdx === -1) headerIdx = rows.findIndex(r => r.filter(Boolean).length >= 6);
                    if (headerIdx === -1) throw new Error('Nie znaleziono naglowkow Lunars');

                    const rawHeaders = rows[headerIdx].slice(0, 12);
                    const keepColIndices = [];
                    let lvlColIndex = -1;

                    rawHeaders.forEach((h, idx) => {
                        if (idx === 0) return;
                        const label = String(h || '').trim();
                        if (/^(level|lvl)$/i.test(label)) {
                            lvlColIndex = idx;
                            return;
                        }
                        if (/spell\s*(cost|price)/i.test(label)) return;
                        if (/^required$/i.test(label)) return;
                        if (label) keepColIndices.push(idx);
                    });

                    if (lvlColIndex !== -1) {
                        keepColIndices.unshift(lvlColIndex);
                    }

                    const cleanHeaders = keepColIndices.map((i, pos) =>
                        (lvlColIndex !== -1 && pos === 0) ? 'LVL' : rawHeaders[i]
                    );
                    const groupsMap = new Map();
                    let currentSpell = 'Lunars';

                    for (let rIdx = headerIdx + 1; rIdx < rows.length; rIdx++) {
                        const row = rows[rIdx];
                        if (OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                        const spellCell = (row[0] || '').trim();
                        if (spellCell) currentSpell = spellCell;

                        if (/superglass/i.test(currentSpell)) continue;

                        const materialCell = (row[1] || '').trim();
                        if (!materialCell || /^material$/i.test(materialCell)) continue;

                        const extracted = keepColIndices.map(i => row[i] || '');
                        const checkSlice = lvlColIndex !== -1 ? extracted.slice(2) : extracted.slice(1);
                        if (!checkSlice.some(v => v && v !== '-')) continue;

                        if (/spin\s*flax/i.test(currentSpell) && extracted.some(cell => String(cell).trim() === '1,100')) continue;
                        if (/plank\s*make/i.test(currentSpell) && extracted.some(cell => String(cell).trim() === '1,850')) continue;
                        if (/tan\s*leather/i.test(currentSpell) && extracted.some(cell => String(cell).trim() === '1,600')) continue;

                        if (!groupsMap.has(currentSpell)) {
                            groupsMap.set(currentSpell, {
                                spellName: currentSpell,
                                headers: cleanHeaders.slice(),
                                rows: [],
                                sortState: {
                                    sortCol: -1,
                                    sortAsc: true,
                                    render() { renderSeparatedTables(); }
                                }
                            });
                        }
                        groupsMap.get(currentSpell).rows.push(extracted);
                    }

                    groupedData = Array.from(groupsMap.values());
                    renderSeparatedTables();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Lunars!');
                } catch (err) {
                    if (container) {
                        container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: #ff6666; font-family: var(--font-ui); font-size: 0.82rem;">Blad pobierania arkusza Lunars.</div>`;
                    }
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => renderSeparatedTables()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 9: CRAFTING
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.crafting = OSRS_CORE.safeModule('crafting', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-crafting');
            let sectionsData = [];

            const SECTION_SPECS = Object.freeze([
                {
                    key: 'battlestaves',
                    title: 'Battlestaves',
                    headerRegex: /^battlestaves$/i,
                    itemRegex: /^(water|earth|fire|air)$/i,
                    defaultHeaders: ['LVL', 'Battlestaves', 'XP', 'Profit (Sell)', 'Profit (Alch)', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                },
                {
                    key: 'gems',
                    title: 'Gems',
                    headerRegex: /^gems$/i,
                    itemRegex: /^(sapphire|emerald|ruby|diamond|dragonstone)$/i,
                    defaultHeaders: ['LVL', 'Gems', 'XP', 'Profit', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                },
                {
                    key: 'dragonhide',
                    title: 'Dragonhide',
                    headerRegex: /^dragonhide$/i,
                    itemRegex: /^(green|blue|red|black)\s*body$/i,
                    defaultHeaders: ['LVL', 'Dragonhide', 'XP', 'Profit (Sell)', 'Profit (Alch)', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                },
                {
                    key: 'glassblowing',
                    title: 'Glass Blowing',
                    headerRegex: /^glass\s*blowing/i,
                    itemRegex: /^(unpow\.?\s*orb|lantern\s*lens|light\s*orb)$/i,
                    defaultHeaders: ['LVL', 'Glass Blowing', 'XP', 'Profit', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                },
                {
                    key: 'amethyst',
                    title: 'Amethyst',
                    headerRegex: /^amethyst$/i,
                    itemRegex: /^(15\s*bolt\s*tips|15\s*arrowtips|5\s*jav\s*heads|8\s*dart\s*tips)$/i,
                    defaultHeaders: ['LVL', 'Amethyst', 'XP', 'Profit', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                },
                {
                    key: 'birdhouses',
                    title: 'Bird Houses',
                    headerRegex: /^bird\s*houses?$/i,
                    itemRegex: /^(regular|oak|willow|teak|maple|mahogany|yew|magic|redwood)$/i,
                    defaultHeaders: ['LVL', 'Bird Houses', 'XP', 'Profit', 'XP/Hr', 'Profit/Hr', 'GP/XP']
                }
            ]);

            function renderSections() {
                const container = dom.byId('craftingSeparatedContainer');
                if (!container) return;

                const q = (dom.byId('craftingSheetSearch')?.value || '').toLowerCase().trim();
                container.innerHTML = '';

                sectionsData.forEach((sec, idx) => {
                    const filteredRows = q
                        ? sec.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : sec.rows;

                    if (filteredRows.length === 0 && q) return;

                    const box = document.createElement('div');
                    box.className = 'prayer-sheet-section';
                    const theadId = `craftingThead_${idx}`;
                    const tbodyId = `craftingTbody_${idx}`;

                    box.innerHTML = `
                        <div class="prayer-sheet-header">
                            <div class="prayer-sheet-title osrs-text">
                                <span>${OSRS_CORE.escapeHtml(sec.title)}</span>
                            </div>
                        </div>
                        <div class="prayer-table-wrapper">
                            <table class="osrs-data-table">
                                <thead id="${theadId}"></thead>
                                <tbody id="${tbodyId}"></tbody>
                            </table>
                        </div>
                    `;
                    container.appendChild(box);

                    OSRS_CORE.renderInteractiveOsrsTable(theadId, tbodyId, sec.headers, filteredRows, sec.sortState, dom);
                });

                if (container.children.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Brak pasujacych danych w zakladce Crafting.</div>`;
                }
            }

            function parseCraftingSheet(rows) {
                const results = [];

                SECTION_SPECS.forEach(spec => {
                    let headerRowIdx = -1;
                    let levelColIdx = -1;
                    let nameColIdx = -1;

                    for (let r = 0; r < rows.length; r++) {
                        const row = rows[r];
                        for (let c = 0; c < row.length; c++) {
                            const rawCell = String(row[c] || '').replace(/\s+/g, ' ').trim();
                            const strippedCell = rawCell.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
                            if (spec.headerRegex.test(rawCell) || spec.headerRegex.test(strippedCell)) {
                                for (let lc = c + 1; lc <= Math.min(row.length - 1, c + 5); lc++) {
                                    const hCell = String(row[lc] || '').trim();
                                    if (/^(level|lvl)$/i.test(hCell)) {
                                        headerRowIdx = r;
                                        nameColIdx = c;
                                        levelColIdx = lc;
                                        break;
                                    }
                                }
                                if (headerRowIdx === -1 && r + 1 < rows.length) {
                                    const nextRow = rows[r + 1];
                                    for (let lc = c + 1; lc <= Math.min(nextRow.length - 1, c + 5); lc++) {
                                        if (/^(level|lvl)$/i.test(String(nextRow[lc] || '').trim())) {
                                            headerRowIdx = r + 1;
                                            nameColIdx = c;
                                            levelColIdx = lc;
                                            break;
                                        }
                                    }
                                }
                                if (headerRowIdx === -1 && r + 1 < rows.length) {
                                    const nextRow = rows[r + 1];
                                    const candName = String(nextRow[c] || '').replace(/\s+/g, ' ').trim();
                                    if (spec.itemRegex.test(candName)) {
                                        headerRowIdx = r;
                                        nameColIdx = c;
                                        levelColIdx = c + 1;
                                    }
                                }
                            }
                            if (headerRowIdx !== -1) break;
                        }
                        if (headerRowIdx !== -1) break;
                    }

                    if (headerRowIdx === -1) {
                        for (let r = 1; r < rows.length; r++) {
                            const row = rows[r];
                            for (let c = 0; c < row.length; c++) {
                                const candName = String(row[c] || '').replace(/\s+/g, ' ').trim();
                                if (spec.itemRegex.test(candName)) {
                                    for (let up = 1; up <= 2 && r - up >= 0; up++) {
                                        const upRow = rows[r - up];
                                        for (let lc = c + 1; lc <= Math.min(upRow.length - 1, c + 4); lc++) {
                                            if (/^(level|lvl)$/i.test(String(upRow[lc] || '').trim())) {
                                                headerRowIdx = r - up;
                                                nameColIdx = c;
                                                levelColIdx = lc;
                                                break;
                                            }
                                        }
                                        if (headerRowIdx !== -1) break;
                                    }
                                    if (headerRowIdx === -1) {
                                        headerRowIdx = r - 1;
                                        nameColIdx = c;
                                        levelColIdx = c + 1;
                                    }
                                    break;
                                }
                            }
                            if (headerRowIdx !== -1) break;
                        }
                    }

                    const parsedRows = [];
                    let resolvedHeaders = [...spec.defaultHeaders];

                    if (headerRowIdx !== -1 && levelColIdx !== -1) {
                        const headerRow = rows[headerRowIdx] || [];
                        const keepCols = [levelColIdx, nameColIdx];
                        const dynamicHeaders = ['LVL', spec.title];

                        for (let c = levelColIdx + 1; c < headerRow.length; c++) {
                            const hText = String(headerRow[c] || '').replace(/\s+/g, ' ').trim();
                            if (!hText) continue;
                            if (/^(required|hours|total\s*cost|opp\.?\s*cost)$/i.test(hText)) break;
                            keepCols.push(c);
                            dynamicHeaders.push(hText);
                        }

                        if (dynamicHeaders.length >= 6) {
                            resolvedHeaders = dynamicHeaders;
                        } else {
                            keepCols.length = 2;
                            for (let offset = 1; offset < spec.defaultHeaders.length - 1; offset++) {
                                keepCols.push(levelColIdx + offset);
                            }
                            resolvedHeaders = ['LVL', spec.title, ...spec.defaultHeaders.slice(2)];
                        }

                        let emptyStreak = 0;
                        for (let r = headerRowIdx + 1; r < rows.length; r++) {
                            const row = rows[r];
                            if (!row) continue;

                            let itemName = String(row[nameColIdx] || '').replace(/\s+/g, ' ').trim();
                            if (!itemName) {
                                for (let c = Math.max(0, levelColIdx - 3); c < levelColIdx; c++) {
                                    const candidate = String(row[c] || '').replace(/\s+/g, ' ').trim();
                                    if (candidate) {
                                        itemName = candidate;
                                        break;
                                    }
                                }
                            }

                            if (!itemName) {
                                emptyStreak++;
                                if (parsedRows.length > 0 && emptyStreak >= 2) break;
                                continue;
                            }
                            emptyStreak = 0;

                            const cleanItemName = itemName.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
                            if (/^(battlestaves|gems|dragonhide|glass\s*blowing|amethyst|bird\s*houses?|level|target|starting|current|difference)$/i.test(cleanItemName)) {
                                break;
                            }

                            const lvlVal = String(row[levelColIdx] || '').trim();
                            if (!OSRS_CORE.isNumericLike(lvlVal)) {
                                if (parsedRows.length > 0) break;
                                continue;
                            }

                            const extracted = keepCols.map((colIdx, idx) => {
                                if (idx === 0) return lvlVal;
                                if (idx === 1) return itemName;
                                return String(row[colIdx] || '').trim();
                            });

                            if (extracted.slice(2).some(v => v && v !== '-')) {
                                parsedRows.push(extracted);
                            }
                        }
                    }

                    results.push({
                        title: spec.title,
                        headers: resolvedHeaders,
                        rows: parsedRows,
                        sortState: {
                            sortCol: -1,
                            sortAsc: true,
                            render() { renderSections(); }
                        }
                    });
                });

                return results;
            }

            async function load(manual = false) {
                const container = dom.byId('craftingSeparatedContainer');
                if (container && sectionsData.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Ladowanie danych z arkusza Crafting...</div>`;
                }

                try {
                    let rows = null;
                    const craftingGid = await OSRS_CORE.discoverSheetGidByName(['crafting']);
                    if (craftingGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Crafting', craftingGid, manual);
                            if (res && res.length > 3) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Crafting', 'Crafting ']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 3) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Crafting');

                    sectionsData = parseCraftingSheet(rows);
                    renderSections();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Crafting!');
                } catch (err) {
                    if (container) {
                        container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: #ff6666; font-family: var(--font-ui); font-size: 0.82rem;">Blad pobierania arkusza Crafting. Kliknij Odswiez lub otworz Arkusz.</div>`;
                    }
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => renderSections()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 10: RUNECRAFT
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.runecraft = OSRS_CORE.safeModule('runecraft', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-runecraft');
            const state = {
                headers: ['LVL', 'Rune', 'XP/Essence', 'Profit', 'Essence/Hr', 'Profit/Hr', 'XP/Hr', 'GP/XP'],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('runecraftSheetSearch')?.value || '').toLowerCase().trim();
                    const filtered = q
                        ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : this.rows;
                    OSRS_CORE.renderInteractiveOsrsTable('runecraftSheetThead', 'runecraftSheetTbody', this.headers, filtered, this, dom);
                }
            };

            function normalizeRunecraftCell(val) {
                let s = String(val || '').trim();
                if (!s || s === '-' || s === '—') return s;
                if (/^-?[\d,]+\.$/.test(s)) {
                    s = s.slice(0, -1);
                }
                return s;
            }

            async function load(manual = false) {
                const tbody = dom.byId('runecraftSheetTbody');
                if (tbody && state.rows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="8" style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Runecraft...</td></tr>`;
                }

                try {
                    let rows = null;
                    const rcGid = await OSRS_CORE.discoverSheetGidByName(['runecraft']);
                    if (rcGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Runecraft', rcGid, manual);
                            if (res && res.length > 3) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Runecraft', 'Runecraft ', 'Runecrafting']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 3 && res.some(r => r.some(c => /^rune$/i.test(String(c || '').trim())))) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Runecraft');

                    let headerIdx = -1;
                    let runeColIdx = -1;
                    let levelColIdx = -1;

                    for (let r = 0; r < rows.length; r++) {
                        const row = rows[r];
                        const rIdx = row.findIndex(c => /^rune$/i.test(String(c || '').trim()));
                        if (rIdx !== -1) {
                            headerIdx = r;
                            runeColIdx = rIdx;
                            for (let c = Math.max(0, rIdx - 2); c < rIdx; c++) {
                                if (/^(level|lvl)$/i.test(String(row[c] || '').trim())) {
                                    levelColIdx = c;
                                    break;
                                }
                            }
                            if (levelColIdx === -1 && rIdx > 0) levelColIdx = rIdx - 1;
                            break;
                        }
                    }

                    if (headerIdx === -1 || runeColIdx === -1) {
                        throw new Error('Nie znaleziono naglowkow tabeli Runecraft');
                    }

                    const headerRow = rows[headerIdx];
                    const findCol = (regex, fallback) => {
                        for (let c = runeColIdx + 1; c < headerRow.length; c++) {
                            if (regex.test(String(headerRow[c] || '').trim())) return c;
                        }
                        return fallback;
                    };

                    const colIndices = [
                        levelColIdx,
                        runeColIdx,
                        findCol(/xp\s*\/\s*ess/i, runeColIdx + 1),
                        findCol(/^profit$/i, runeColIdx + 2),
                        findCol(/ess.*\/\s*h/i, runeColIdx + 3),
                        findCol(/profit\s*\/\s*h/i, runeColIdx + 4),
                        findCol(/xp\s*\/\s*h/i, runeColIdx + 5),
                        findCol(/gp\s*\/\s*xp/i, runeColIdx + 6)
                    ];

                    const parsed = [];
                    for (let r = headerIdx + 1; r < rows.length; r++) {
                        const row = rows[r];
                        if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                        const lvlStr = String(row[levelColIdx] || '').trim();
                        const runeName = String(row[runeColIdx] || '').trim();

                        if (!runeName) {
                            if (parsed.length > 0) break;
                            continue;
                        }
                        if (/^(level|rune|blood\s*essence|pouch|ourania|zmi|gotr|guardians|target|starting|current|difference)/i.test(runeName) && !OSRS_CORE.isNumericLike(lvlStr)) {
                            if (parsed.length > 0) break;
                            continue;
                        }
                        if (!OSRS_CORE.isNumericLike(lvlStr)) continue;

                        const extracted = colIndices.map((colIdx, pos) => {
                            const val = normalizeRunecraftCell(row[colIdx]);
                            return pos === 0 ? lvlStr : val;
                        });

                        if (extracted.slice(2).some(v => v && v !== '-')) {
                            parsed.push(extracted);
                        }
                    }

                    state.rows = parsed;
                    state.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Runecraft!');
                } catch (err) {
                    dom.renderError('runecraftSheetTbody', 8, 'Blad pobierania arkusza Runecraft. Kliknij Odswiez lub otworz Arkusz.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => state.render()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 11: FLETCHING
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.fletching = OSRS_CORE.safeModule('fletching', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-fletching');
            let sectionsData = [];

            function normalizeFletchCell(val) {
                let s = String(val || '').trim();
                if (!s || s === '-' || s === '—') return s;
                if (/^-?[\d,]+\.$/.test(s)) {
                    s = s.slice(0, -1);
                }
                return s;
            }

            function renderSections() {
                const container = dom.byId('fletchingSeparatedContainer');
                if (!container) return;

                const q = (dom.byId('fletchingSheetSearch')?.value || '').toLowerCase().trim();
                container.innerHTML = '';

                sectionsData.forEach((sec, idx) => {
                    const filteredRows = q
                        ? sec.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : sec.rows;

                    if (filteredRows.length === 0 && q) return;

                    const box = document.createElement('div');
                    box.className = 'prayer-sheet-section';
                    const theadId = `fletchingThead_${idx}`;
                    const tbodyId = `fletchingTbody_${idx}`;

                    box.innerHTML = `
                        <div class="prayer-sheet-header">
                            <div class="prayer-sheet-title osrs-text">
                                <span>${OSRS_CORE.escapeHtml(sec.title)}</span>
                            </div>
                        </div>
                        <div class="prayer-table-wrapper" style="max-height: none; overflow-y: visible;">
                            <table class="osrs-data-table">
                                <thead id="${theadId}"></thead>
                                <tbody id="${tbodyId}"></tbody>
                            </table>
                        </div>
                    `;
                    container.appendChild(box);

                    OSRS_CORE.renderInteractiveOsrsTable(theadId, tbodyId, sec.headers, filteredRows, sec.sortState, dom);

                    if (sec.title === 'Bows') {
                        const tbody = dom.byId(tbodyId);
                        if (tbody) {
                            [4, 5].forEach(colIdx => {
                                let maxVal = -Infinity;
                                const cellPairs = [];
                                Array.from(tbody.querySelectorAll('tr')).forEach(tr => {
                                    const td = tr.children[colIdx];
                                    if (!td) return;
                                    const num = OSRS_CORE.parseNumericValue(td.textContent);
                                    if (!isNaN(num)) {
                                        if (num > maxVal) maxVal = num;
                                        cellPairs.push({ td, num });
                                    }
                                });
                                if (maxVal > -Infinity) {
                                    cellPairs.forEach(({ td, num }) => {
                                        if (num === maxVal) {
                                            td.classList.add('osrs-cell-top-profit');
                                        }
                                    });
                                }
                            });
                        }
                    }
                });

                if (container.children.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Brak pasujacych danych w zakladce Fletching.</div>`;
                }
            }

            function parseBowSection(rows) {
                let headerRowIdx = -1;
                let bowColIdx = -1;
                let levelColIdx = -1;

                for (let r = 0; r < rows.length; r++) {
                    const row = rows[r];
                    const bIdx = row.findIndex(c => /^bow$/i.test(String(c || '').trim()));
                    if (bIdx !== -1) {
                        for (let lc = bIdx + 1; lc <= Math.min(row.length - 1, bIdx + 5); lc++) {
                            if (/^(level|lvl)$/i.test(String(row[lc] || '').trim())) {
                                headerRowIdx = r;
                                bowColIdx = bIdx;
                                levelColIdx = lc;
                                break;
                            }
                        }
                    }
                    if (headerRowIdx !== -1) break;
                }

                if (headerRowIdx === -1 || bowColIdx === -1 || levelColIdx === -1) return null;

                const headerRow = rows[headerRowIdx];
                const findCol = (regex, fallback) => {
                    for (let c = levelColIdx + 1; c < headerRow.length; c++) {
                        if (regex.test(String(headerRow[c] || '').trim())) return c;
                    }
                    return fallback;
                };

                const xpCol = findCol(/^xp$/i, levelColIdx + 1);
                const profitCol = findCol(/^profit$/i, levelColIdx + 2);
                const xpHrCol = findCol(/xp\s*\/\s*(hr|hour)/i, levelColIdx + 3);
                const profitHrCol = findCol(/profit\s*\/\s*(hr|hour)/i, levelColIdx + 4);

                const parsedRows = [];
                let currentWood = '';
                let currentType = '';
                let currentLvl = '';

                for (let r = headerRowIdx + 1; r < rows.length; r++) {
                    const row = rows[r];
                    if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                    const c0 = String(row[bowColIdx] || '').trim();
                    const c1 = (bowColIdx + 1 < levelColIdx) ? String(row[bowColIdx + 1] || '').trim() : '';
                    const c2 = (bowColIdx + 2 < levelColIdx) ? String(row[bowColIdx + 2] || '').trim() : '';

                    if (/^(darts|bolts|arrows|bow|level|target|starting|current|difference)/i.test(c0)) {
                        if (parsedRows.length > 0) break;
                        continue;
                    }

                    if (c0) currentWood = c0;
                    if (c1) currentType = c1;
                    const methodVal = c2 || (levelColIdx - bowColIdx === 2 ? c1 : '');
                    if (!methodVal && !c0 && !c1) {
                        if (parsedRows.length > 0) break;
                        continue;
                    }

                    const rawLvl = String(row[levelColIdx] || '').trim();
                    if (OSRS_CORE.isNumericLike(rawLvl)) {
                        currentLvl = rawLvl;
                    }

                    const xpVal = normalizeFletchCell(row[xpCol]);
                    const profitVal = normalizeFletchCell(row[profitCol]);
                    const xpHrVal = normalizeFletchCell(row[xpHrCol]);
                    const profitHrVal = normalizeFletchCell(row[profitHrCol]);

                    if (!xpVal && !profitVal && !xpHrVal && !profitHrVal) {
                        if (parsedRows.length > 0) break;
                        continue;
                    }

                    const labelParts = [currentWood];
                    if (currentType && currentType !== methodVal) labelParts.push(currentType);
                    if (methodVal) labelParts.push(`(${methodVal})`);

                    parsedRows.push([
                        currentLvl || '-',
                        labelParts.join(' '),
                        xpVal,
                        profitVal,
                        xpHrVal,
                        profitHrVal
                    ]);
                }

                return {
                    title: 'Bows',
                    headers: ['LVL', 'Bow', 'XP', 'Profit', 'XP/Hr', 'Profit/Hr'],
                    rows: parsedRows,
                    sortState: {
                        sortCol: -1,
                        sortAsc: true,
                        render() { renderSections(); }
                    }
                };
            }

            function parseSimpleSection(rows, sectionTitle, headerRegex, itemHintRegex, fallbackHeaders) {
                let headerRowIdx = -1;
                let nameColIdx = -1;
                let levelColIdx = -1;

                for (let r = 0; r < rows.length; r++) {
                    const row = rows[r];
                    for (let c = 0; c < row.length; c++) {
                        const rawCell = String(row[c] || '').replace(/\s+/g, ' ').trim();
                        const cleanCell = rawCell.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
                        if (headerRegex.test(rawCell) || headerRegex.test(cleanCell)) {
                            for (let lc = c + 1; lc <= Math.min(row.length - 1, c + 4); lc++) {
                                if (/^(level|lvl)$/i.test(String(row[lc] || '').trim())) {
                                    headerRowIdx = r;
                                    nameColIdx = c;
                                    levelColIdx = lc;
                                    break;
                                }
                            }
                            if (headerRowIdx === -1 && r + 1 < rows.length) {
                                const nextRow = rows[r + 1];
                                for (let lc = c + 1; lc <= Math.min(nextRow.length - 1, c + 4); lc++) {
                                    if (/^(level|lvl)$/i.test(String(nextRow[lc] || '').trim())) {
                                        headerRowIdx = r + 1;
                                        nameColIdx = c;
                                        levelColIdx = lc;
                                        break;
                                    }
                                }
                            }
                        }
                        if (headerRowIdx !== -1) break;
                    }
                    if (headerRowIdx !== -1) break;
                }

                if (headerRowIdx === -1 && itemHintRegex) {
                    for (let r = 1; r < rows.length; r++) {
                        const row = rows[r];
                        for (let c = 0; c < row.length; c++) {
                            const cand = String(row[c] || '').trim();
                            if (itemHintRegex.test(cand)) {
                                for (let up = 1; up <= 2 && r - up >= 0; up++) {
                                    const upRow = rows[r - up];
                                    for (let lc = c + 1; lc <= Math.min(upRow.length - 1, c + 3); lc++) {
                                        if (/^(level|lvl)$/i.test(String(upRow[lc] || '').trim())) {
                                            headerRowIdx = r - up;
                                            nameColIdx = c;
                                            levelColIdx = lc;
                                            break;
                                        }
                                    }
                                    if (headerRowIdx !== -1) break;
                                }
                            }
                            if (headerRowIdx !== -1) break;
                        }
                        if (headerRowIdx !== -1) break;
                    }
                }

                if (headerRowIdx === -1 || nameColIdx === -1 || levelColIdx === -1) return null;

                const headerRow = rows[headerRowIdx];
                const extraCols = [];
                const extraHeaders = [];

                for (let c = levelColIdx + 1; c < headerRow.length; c++) {
                    const h = String(headerRow[c] || '').replace(/\s+/g, ' ').trim();
                    if (!h) continue;
                    if (/^(bow|darts|bolts|arrows|level|lvl|required|hours|total)/i.test(h)) break;
                    extraCols.push(c);
                    extraHeaders.push(h);
                    if (extraCols.length >= fallbackHeaders.length) break;
                }

                let resolvedExtraHeaders = extraHeaders.length >= fallbackHeaders.length
                    ? extraHeaders.slice(0, fallbackHeaders.length)
                    : fallbackHeaders.slice();

                let resolvedExtraCols = extraCols.slice();
                if (resolvedExtraCols.length < fallbackHeaders.length && headerRowIdx + 1 < rows.length) {
                    const sampleRow = rows[headerRowIdx + 1] || [];
                    const numericColsAfterLvl = [];
                    for (let c = levelColIdx + 1; c < sampleRow.length; c++) {
                        const cellVal = String(sampleRow[c] || '').trim();
                        if (cellVal && OSRS_CORE.isNumericLike(cellVal)) {
                            numericColsAfterLvl.push(c);
                            if (numericColsAfterLvl.length >= fallbackHeaders.length) break;
                        }
                    }
                    if (numericColsAfterLvl.length >= fallbackHeaders.length) {
                        resolvedExtraCols = numericColsAfterLvl;
                    }
                }

                if (resolvedExtraCols.length < fallbackHeaders.length) {
                    resolvedExtraCols = fallbackHeaders.map((_, i) => levelColIdx + 1 + i);
                }

                const parsedRows = [];
                let emptyStreak = 0;
                for (let r = headerRowIdx + 1; r < rows.length; r++) {
                    const row = rows[r];
                    if (!row) continue;

                    const itemName = String(row[nameColIdx] || '').replace(/\s+/g, ' ').trim();
                    const lvlVal = String(row[levelColIdx] || '').trim();

                    if (!itemName && !lvlVal) {
                        emptyStreak++;
                        if (parsedRows.length > 0 && emptyStreak >= 2) break;
                        continue;
                    }
                    emptyStreak = 0;

                    if (!itemName) continue;
                    const cleanItemName = itemName.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
                    if (/^(bow|darts|bolts|arrows|level|lvl|target|starting|current|difference)/i.test(cleanItemName)) {
                        if (parsedRows.length > 0) break;
                        continue;
                    }
                    if (!OSRS_CORE.isNumericLike(lvlVal)) {
                        if (parsedRows.length > 0) break;
                        continue;
                    }

                    const values = resolvedExtraCols.map(c => normalizeFletchCell(row[c]));
                    if (values.some(v => v && v !== '-')) {
                        parsedRows.push([lvlVal, itemName, ...values]);
                    }
                }

                return {
                    title: sectionTitle,
                    headers: ['LVL', sectionTitle, ...resolvedExtraHeaders],
                    rows: parsedRows,
                    sortState: {
                        sortCol: -1,
                        sortAsc: true,
                        render() { renderSections(); }
                    }
                };
            }

            async function load(manual = false) {
                const container = dom.byId('fletchingSeparatedContainer');
                if (container && sectionsData.length === 0) {
                    container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: var(--osrs-orange); font-family: var(--font-ui); font-size: 0.82rem;">Ladowanie danych z arkusza Fletching...</div>`;
                }

                try {
                    let rows = null;
                    const fletchGid = await OSRS_CORE.discoverSheetGidByName(['fletching']);
                    if (fletchGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Fletching', fletchGid, manual);
                            if (res && res.length > 3) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Fletching', 'Fletching ']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 3) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Fletching');

                    const builtSections = [];
                    const bowSec = parseBowSection(rows);
                    if (bowSec && bowSec.rows.length > 0) builtSections.push(bowSec);

                    const dartsSec = parseSimpleSection(rows, 'Darts', /^darts$/i, null, ['XP/Action', 'XP', 'Profit', 'GP/XP']);
                    if (dartsSec && dartsSec.rows.length > 0) builtSections.push(dartsSec);

                    const boltsSec = parseSimpleSection(rows, 'Bolts', /^bolts$/i, /^broad$/i, ['XP/Action', 'XP', 'Profit', 'GP/XP']);
                    if (boltsSec && boltsSec.rows.length > 0) builtSections.push(boltsSec);

                    const arrowsSec = parseSimpleSection(rows, 'Arrows', /^arrows$/i, /^amethyst$/i, ['XP/Action', 'XP', 'Profit', 'GP/XP', 'XP/Hr', 'Profit/Hr']);
                    if (arrowsSec && arrowsSec.rows.length > 0) builtSections.push(arrowsSec);

                    sectionsData = builtSections;
                    renderSections();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Fletching!');
                } catch (err) {
                    if (container) {
                        container.innerHTML = `<div class="prayer-sheet-section" style="padding: 12px; color: #ff6666; font-family: var(--font-ui); font-size: 0.82rem;">Blad pobierania arkusza Fletching. Kliknij Odswiez lub otworz Arkusz.</div>`;
                    }
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => renderSections()
            };
        })());

        // -------------------------------------------------------------------------
        // MODUL 12: COOKING
        // -------------------------------------------------------------------------
        OSRS_TABS_REGISTRY.cooking = OSRS_CORE.safeModule('cooking', (() => {
            const dom = OSRS_CORE.createPanelScope('panel-cooking');
            const state = {
                headers: ['Food', 'XP', 'Raw', 'Cooked', 'Profit', 'XP/Hr', 'GP/Hr'],
                rows: [],
                sortCol: -1,
                sortAsc: true,
                render() {
                    const q = (dom.byId('cookingSheetSearch')?.value || '').toLowerCase().trim();
                    const filtered = q
                        ? this.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
                        : this.rows;
                    OSRS_CORE.renderInteractiveOsrsTable('cookingSheetThead', 'cookingSheetTbody', this.headers, filtered, this, dom);
                }
            };

            function normalizeCookingCell(val) {
                let s = String(val || '').trim();
                if (!s || s === '-' || s === '—') return s;
                if (/^-?[\d,]+\.$/.test(s)) {
                    s = s.slice(0, -1);
                }
                return s;
            }

            async function load(manual = false) {
                const tbody = dom.byId('cookingSheetTbody');
                if (tbody && state.rows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="7" style="padding:10px; color: var(--osrs-orange);">Ladowanie danych z arkusza Cooking...</td></tr>`;
                }

                try {
                    let rows = null;
                    const cookGid = await OSRS_CORE.discoverSheetGidByName(['cooking']);
                    if (cookGid) {
                        try {
                            const res = await OSRS_CORE.fetchGoogleSheetCsv('Cooking', cookGid, manual);
                            if (res && res.length > 2) rows = res;
                        } catch (e) {}
                    }

                    if (!rows) {
                        for (const name of ['Cooking', 'Cooking ']) {
                            try {
                                const res = await OSRS_CORE.fetchGoogleSheetCsv(name, null, manual);
                                if (res && res.length > 2 && res.some(r => r.some(c => /^food$/i.test(String(c || '').trim())))) {
                                    rows = res;
                                    break;
                                }
                            } catch (e) {}
                        }
                    }

                    if (!rows) throw new Error('Nie znaleziono arkusza Cooking');

                    let headerIdx = -1;
                    let foodColIdx = -1;

                    for (let r = 0; r < rows.length; r++) {
                        const row = rows[r];
                        const fIdx = row.findIndex(c => /^food$/i.test(String(c || '').trim()));
                        if (fIdx !== -1) {
                            headerIdx = r;
                            foodColIdx = fIdx;
                            break;
                        }
                    }

                    if (headerIdx === -1 || foodColIdx === -1) {
                        throw new Error('Nie znaleziono naglowkow tabeli Cooking');
                    }

                    const headerRow = rows[headerIdx];
                    const findCol = (regex, fallback) => {
                        for (let c = foodColIdx + 1; c < headerRow.length; c++) {
                            if (regex.test(String(headerRow[c] || '').trim())) return c;
                        }
                        return fallback;
                    };

                    const colIndices = [
                        foodColIdx,
                        findCol(/^xp$/i, foodColIdx + 1),
                        findCol(/^raw$/i, foodColIdx + 2),
                        findCol(/^cooked$/i, foodColIdx + 3),
                        findCol(/^profit$/i, foodColIdx + 4),
                        findCol(/xp\s*\/\s*(hr|hour)/i, foodColIdx + 5),
                        findCol(/(gp|profit)\s*\/\s*(hr|hour)/i, foodColIdx + 6)
                    ];

                    const parsed = [];
                    for (let r = headerIdx + 1; r < rows.length; r++) {
                        const row = rows[r];
                        if (!row || OSRS_CORE.isDescriptiveParagraphRow(row)) continue;

                        const foodName = String(row[foodColIdx] || '').trim();
                        if (!foodName) {
                            if (parsed.length > 0) break;
                            continue;
                        }
                        if (/^(food|level|target|starting|current|difference|xp|raw|cooked|profit)/i.test(foodName)) {
                            if (parsed.length > 0) break;
                            continue;
                        }

                        const extracted = colIndices.map((colIdx, pos) => {
                            const val = normalizeCookingCell(row[colIdx]);
                            return pos === 0 ? foodName : val;
                        });

                        if (extracted.slice(1).some(v => v && v !== '-')) {
                            parsed.push(extracted);
                        }
                    }

                    state.rows = parsed;
                    state.render();
                    if (manual) OSRS_CORE.showToast('Odswiezono tabele Cooking!');
                } catch (err) {
                    dom.renderError('cookingSheetTbody', 7, 'Blad pobierania arkusza Cooking. Kliknij Odswiez lub otworz Arkusz.');
                }
            }

            return {
                init: () => load(false),
                refresh: () => load(true),
                filter: () => state.render()
            };
        })());

        const OSRS_TABS = Object.freeze(OSRS_TABS_REGISTRY);
