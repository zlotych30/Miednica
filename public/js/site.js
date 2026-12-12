'use strict';

        // =========================================================================
        // INTERAKTYWNE POSTACIE OSRS W NAGLOWKU
        // =========================================================================
        const OSRS_HEADER_ACTORS = (() => {
            const leftActions = [
                { xp: '+684 XP', color: '#00cc44' },
                { xp: '+336 XP', color: '#00cc44' },
                { xp: '+25,200 XP', color: '#8c8c8c' },
                { xp: '+1,200 XP', color: '#ffd700' }
            ];
            const dragonActions = [
                { xp: '+352 XP', color: '#cc2222' },
                { xp: '+20,000 XP', color: '#ff981f' },
                { xp: '+180 XP', color: '#8c8c8c' },
                { xp: '+88 XP', color: '#00ff00' }
            ];
            const runeActions = [
                { xp: '+240 XP', color: '#38a8c7' },
                { xp: '+18,650 XP', color: '#38a8c7' },
                { xp: '+75 XP', color: '#b8a892' },
                { xp: '+320 XP', color: '#cc2222' }
            ];
            const rightActions = [
                { xp: '+210 XP', color: '#a855f7' },
                { xp: '+65 XP', color: '#3b82f6' },
                { xp: '+303 XP', color: '#ff981f' },
                { xp: '+1,250 XP', color: '#00ffff' }
            ];
            let leftIdx = 0;
            let dragonIdx = 0;
            let runeIdx = 0;
            let rightIdx = 0;

            function cycle(side) {
                let list, idx, xpEl;
                if (side === 'left') {
                    leftIdx = (leftIdx + 1) % leftActions.length;
                    list = leftActions; idx = leftIdx;
                    xpEl = document.getElementById('leftActorXp');
                } else if (side === 'dragon') {
                    dragonIdx = (dragonIdx + 1) % dragonActions.length;
                    list = dragonActions; idx = dragonIdx;
                    xpEl = document.getElementById('leftDragonXp');
                } else if (side === 'rune') {
                    runeIdx = (runeIdx + 1) % runeActions.length;
                    list = runeActions; idx = runeIdx;
                    xpEl = document.getElementById('rightRuneXp');
                } else {
                    rightIdx = (rightIdx + 1) % rightActions.length;
                    list = rightActions; idx = rightIdx;
                    xpEl = document.getElementById('rightActorXp');
                }
                const item = list[idx];
                if (xpEl) {
                    xpEl.style.animation = 'none';
                    void xpEl.offsetWidth;
                    xpEl.style.animation = '';
                    xpEl.innerHTML = `<span class="osrs-xp-drop-dot" style="background:${item.color};"></span>${item.xp}`;
                }
            }

            window.cycleHeaderActor = cycle;
            return Object.freeze({ cycle });
        })();

        // =========================================================================
        // RDZEN WSPOLNYCH NARZEDZI (NIEMUTOWALNY + SCOPED DOM + DEFENSIVE CLONING)
        // =========================================================================
        const OSRS_CORE = (() => {
            const MAIN_SHEET_ID = '1SlxbHJokMGsPGqIHcY4SXvzouuYdbZ8TYHYCbFRTWXA';
            let cachedSheetGidMap = null;
            const sheetCsvCache = new Map();

            function deepCloneRows(rows) {
                if (!Array.isArray(rows)) return [];
                return rows.map(r => (Array.isArray(r) ? r.slice() : []));
            }

            function createPanelScope(panelId) {
                const getRoot = () => document.getElementById(panelId);
                return Object.freeze({
                    byId(id) {
                        const root = getRoot();
                        if (!root) return null;
                        return root.querySelector(`#${CSS.escape(id)}`);
                    },
                    query(selector) {
                        const root = getRoot();
                        return root ? root.querySelector(selector) : null;
                    },
                    queryAll(selector) {
                        const root = getRoot();
                        return root ? Array.from(root.querySelectorAll(selector)) : [];
                    },
                    renderError(tbodyId, colSpan, message) {
                        const tbody = this.byId(tbodyId);
                        if (tbody) {
                            tbody.innerHTML = `<tr><td colspan="${Math.max(1, colSpan)}" style="padding:10px; color:#ff6666;">${escapeHtml(message)}</td></tr>`;
                        }
                    }
                });
            }

            function stripPolishDiacritics(str) {
                if (!str) return '';
                const map = {
                    'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z',
                    'Ą': 'A', 'Ć': 'C', 'Ę': 'E', 'Ł': 'L', 'Ń': 'N', 'Ó': 'O', 'Ś': 'S', 'Ź': 'Z', 'Ż': 'Z'
                };
                return String(str).replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, ch => map[ch] || ch);
            }

            function escapeHtml(text) {
                const div = document.createElement('div');
                div.textContent = text == null ? '' : String(text);
                return div.innerHTML;
            }

            function showToast(msg) {
                const toast = document.getElementById('osrsToast');
                if (!toast) return;
                toast.textContent = stripPolishDiacritics(msg);
                toast.style.display = 'block';
                clearTimeout(window._toastTimer);
                window._toastTimer = setTimeout(() => {
                    toast.style.display = 'none';
                }, 3000);
            }

            function isDescriptiveParagraphRow(row) {
                if (!row) return true;
                const nonEmpty = row.map(c => String(c || '').trim()).filter(Boolean);
                if (nonEmpty.length === 0) return true;
                if (nonEmpty.length === 1 && nonEmpty[0].length > 25) return true;
                if (nonEmpty.some(cell => cell.length > 65)) return true;
                const joined = nonEmpty.join(' ').toLowerCase();
                return (
                    joined.includes('over several hundred') ||
                    joined.includes('ultracompost update') ||
                    joined.includes('mean yield') ||
                    joined.includes('assuming') ||
                    joined.includes('approval') ||
                    joined.includes('coffer') ||
                    joined.includes('note:')
                );
            }

            async function fetchWithTimeout(url, options = {}, timeoutMs = 8500) {
                const controller = new AbortController();
                const id = setTimeout(() => controller.abort(), timeoutMs);
                try {
                    return await fetch(url, { ...options, signal: controller.signal });
                } finally {
                    clearTimeout(id);
                }
            }

            function parseCsvRows(csvText) {
                const rows = [];
                let row = [];
                let field = '';
                let inQuotes = false;

                for (let i = 0; i < csvText.length; i++) {
                    const ch = csvText[i];
                    const next = csvText[i + 1];

                    if (inQuotes) {
                        if (ch === '"' && next === '"') {
                            field += '"';
                            i++;
                        } else if (ch === '"') {
                            inQuotes = false;
                        } else {
                            field += ch;
                        }
                    } else {
                        if (ch === '"') {
                            inQuotes = true;
                        } else if (ch === ',') {
                            row.push(field.trim());
                            field = '';
                        } else if (ch === '\r' && next === '\n') {
                            row.push(field.trim());
                            rows.push(row);
                            row = [];
                            field = '';
                            i++;
                        } else if (ch === '\n' || ch === '\r') {
                            row.push(field.trim());
                            rows.push(row);
                            row = [];
                            field = '';
                        } else {
                            field += ch;
                        }
                    }
                }
                if (field.length > 0 || row.length > 0) {
                    row.push(field.trim());
                    rows.push(row);
                }
                return rows;
            }

            function isNumericLike(val) {
                if (val === null || val === undefined) return false;
                const s = String(val).trim().replace(/,/g, '').replace(/gp/gi, '').replace(/%/g, '');
                if (!s || s === '-' || s === '—') return false;
                return !isNaN(Number(s));
            }

            function parseNumericValue(val) {
                if (val === null || val === undefined) return NaN;
                const s = String(val).trim().replace(/,/g, '').replace(/gp/gi, '').replace(/%/g, '');
                if (!s || s === '-' || s === '—') return NaN;
                return Number(s);
            }

            async function getSheetGidCatalog() {
                if (cachedSheetGidMap) return cachedSheetGidMap.map(item => ({ ...item }));
                const htmlUrl = `https://docs.google.com/spreadsheets/d/${MAIN_SHEET_ID}/htmlview`;
                const endpoints = [
                    htmlUrl,
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(htmlUrl)}`,
                    `https://corsproxy.io/?${encodeURIComponent(htmlUrl)}`
                ];
                for (const url of endpoints) {
                    try {
                        const res = await fetchWithTimeout(url, {}, 7500);
                        if (!res.ok) continue;
                        const html = await res.text();
                        const regex = /name:\s*["']([^"']+)["'][^}]*?gid:\s*["'](\d+)["']/gi;
                        const map = [];
                        let match;
                        while ((match = regex.exec(html)) !== null) {
                            map.push(Object.freeze({ name: match[1].trim().toLowerCase(), gid: match[2] }));
                        }
                        if (map.length > 0) {
                            cachedSheetGidMap = Object.freeze(map);
                            return cachedSheetGidMap.map(item => ({ ...item }));
                        }
                    } catch (e) {}
                }
                return [];
            }

            async function discoverSheetGidByName(keywords) {
                const catalog = await getSheetGidCatalog();
                for (const item of catalog) {
                    if (keywords.some(kw => item.name.includes(kw.toLowerCase()))) {
                        return item.gid;
                    }
                }
                return null;
            }

            async function fetchGoogleSheetCsv(sheetName, gidOverride = null, forceRefresh = false) {
                const cacheKey = gidOverride !== null ? `gid:${gidOverride}` : `sheet:${sheetName}`;
                if (!forceRefresh && sheetCsvCache.has(cacheKey)) {
                    return deepCloneRows(sheetCsvCache.get(cacheKey));
                }

                const directUrl = gidOverride !== null
                    ? `https://docs.google.com/spreadsheets/d/${MAIN_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gidOverride)}`
                    : `https://docs.google.com/spreadsheets/d/${MAIN_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
                const endpoints = [
                    directUrl,
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(directUrl)}`,
                    `https://corsproxy.io/?${encodeURIComponent(directUrl)}`
                ];

                let lastErr = null;
                for (const url of endpoints) {
                    try {
                        const res = await fetchWithTimeout(url, {}, 9000);
                        if (!res.ok) continue;
                        const text = await res.text();
                        if (text && !text.trim().startsWith('<!DOCTYPE') && !text.trim().startsWith('<html')) {
                            const parsed = parseCsvRows(text);
                            if (parsed && parsed.length > 0) {
                                sheetCsvCache.set(cacheKey, deepCloneRows(parsed));
                                return deepCloneRows(parsed);
                            }
                        }
                    } catch (err) {
                        lastErr = err;
                    }
                }
                throw lastErr || new Error(`Nie udalo sie pobrac arkusza: ${sheetName}`);
            }

            function renderInteractiveOsrsTable(theadId, tbodyId, headers, rows, stateObj, scope = null) {
                const thead = scope ? scope.byId(theadId) : document.getElementById(theadId);
                const tbody = scope ? scope.byId(tbodyId) : document.getElementById(tbodyId);
                if (!thead || !tbody) return;

                thead.innerHTML = `<tr>${headers.map((h, idx) => {
                    let arrow = '';
                    if (stateObj && stateObj.sortCol === idx) {
                        arrow = stateObj.sortAsc ? ' ▲' : ' ▼';
                    }
                    return `<th data-col-idx="${idx}">${escapeHtml(stripPolishDiacritics(h || ''))}${arrow}</th>`;
                }).join('')}</tr>`;

                thead.querySelectorAll('th').forEach(th => {
                    th.addEventListener('click', () => {
                        const colIdx = Number(th.getAttribute('data-col-idx'));
                        if (stateObj) {
                            if (stateObj.sortCol === colIdx) {
                                stateObj.sortAsc = !stateObj.sortAsc;
                            } else {
                                stateObj.sortCol = colIdx;
                                stateObj.sortAsc = true;
                            }
                            stateObj.render();
                        }
                    });
                });

                let displayRows = rows.map(r => (Array.isArray(r) ? r.slice() : []));
                if (stateObj && typeof stateObj.sortCol === 'number' && stateObj.sortCol >= 0) {
                    const col = stateObj.sortCol;
                    const asc = stateObj.sortAsc ? 1 : -1;
                    displayRows.sort((a, b) => {
                        const va = a[col] || '';
                        const vb = b[col] || '';
                        const na = parseNumericValue(va);
                        const nb = parseNumericValue(vb);
                        if (!isNaN(na) && !isNaN(nb)) {
                            return (na - nb) * asc;
                        }
                        return String(va).localeCompare(String(vb)) * asc;
                    });
                }

                if (displayRows.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="${Math.max(1, headers.length)}" style="text-align:center; color: var(--osrs-orange); padding: 12px;">Brak pasujacych wierszy.</td></tr>`;
                    return;
                }

                const hasLvlFirstCol = String(headers[0] || '').trim().toUpperCase() === 'LVL';
                const gpXpMaxMap = {};
                headers.forEach((h, colIdx) => {
                    if (/gp\s*\/\s*(xp|hr|hour)/i.test(String(h || '').trim())) {
                        let maxVal = -Infinity;
                        displayRows.forEach(r => {
                            const num = parseNumericValue(r[colIdx]);
                            if (!isNaN(num) && num > maxVal) {
                                maxVal = num;
                            }
                        });
                        if (maxVal > -Infinity) {
                            gpXpMaxMap[colIdx] = maxVal;
                        }
                    }
                });

                tbody.innerHTML = displayRows.map(r => {
                    const cells = headers.map((_, idx) => {
                        const raw = r[idx] !== undefined ? String(r[idx]) : '';
                        const clean = stripPolishDiacritics(raw);
                        if (hasLvlFirstCol && idx === 0) {
                            return `<td class="osrs-cell-num" style="text-align: center; color: var(--osrs-cyan) !important;">${escapeHtml(clean)}</td>`;
                        }
                        if ((hasLvlFirstCol && idx === 1) || (!hasLvlFirstCol && idx === 0)) {
                            return `<td class="osrs-cell-highlight">${escapeHtml(clean)}</td>`;
                        }
                        if (isNumericLike(clean)) {
                            const numVal = parseNumericValue(clean);
                            const isTopGpXp = (gpXpMaxMap[idx] !== undefined && numVal === gpXpMaxMap[idx]);
                            const topClass = isTopGpXp ? ' osrs-cell-top-profit' : '';
                            const negStyle = (!isTopGpXp && numVal < 0) ? ' style="color: #ff4d4d !important;"' : '';
                            return `<td class="osrs-cell-num${topClass}"${negStyle}>${escapeHtml(clean)}</td>`;
                        }
                        return `<td>${escapeHtml(clean)}</td>`;
                    }).join('');
                    return `<tr>${cells}</tr>`;
                }).join('');
            }

            function safeModule(tabName, apiObj) {
                const wrapped = {};
                Object.entries(apiObj).forEach(([fnName, fn]) => {
                    if (typeof fn === 'function') {
                        wrapped[fnName] = (...args) => {
                            try {
                                return fn(...args);
                            } catch (err) {
                                console.error(`[OSRS_TABS.${tabName}.${fnName}] Blad izolowany:`, err);
                            }
                        };
                    }
                });
                return Object.freeze(wrapped);
            }

            return Object.freeze({
                createPanelScope,
                stripPolishDiacritics,
                escapeHtml,
                showToast,
                isDescriptiveParagraphRow,
                fetchWithTimeout,
                isNumericLike,
                parseNumericValue,
                getSheetGidCatalog,
                discoverSheetGidByName,
                fetchGoogleSheetCsv,
                renderInteractiveOsrsTable,
                safeModule
            });
        })();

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

        // =========================================================================
        // CZAT OSRS (LOGOWANIE HASLEM ADMINA BEZPOSREDNIO W OKNIE CZATU)
        // =========================================================================
        const OSRS_AUTH_CHAT = Object.freeze((() => {
            const CHAT_NICK = '30zl';
            let isChatUnlocked = false;
            const chatMessagesData = [];
            let chatRefreshTimer = null;
            let chatLoading = false;

            let isDJChatUnlocked = false;

            function renderAuth() {
                const chatInput = document.getElementById('chatInput');
                const chatSendBtn = document.getElementById('chatSendBtn');
                const chatUserLabel = document.getElementById('chatUserLabel');
                const chatLogoutBtn = document.getElementById('chatLogoutBtn');
                if (!chatInput || !chatSendBtn || !chatUserLabel) return;
                if (chatLogoutBtn) chatLogoutBtn.hidden = !(isChatUnlocked || isDJChatUnlocked);

                if (isChatUnlocked) {
                    chatUserLabel.textContent = `${CHAT_NICK}:`;
                    chatInput.type = 'text';
                    chatInput.disabled = false;
                    chatInput.placeholder = 'Napisz wiadomosc (np. wave:Super!)...';
                    chatSendBtn.disabled = false;
                    chatSendBtn.textContent = 'Wyslij';
                } else if (isDJChatUnlocked) {
                    chatUserLabel.textContent = 'DJ:';
                    chatInput.type = 'text';
                    chatInput.disabled = true;
                    chatInput.placeholder = 'Zalogowano jako DJ — dostęp tylko do radia';
                    chatSendBtn.disabled = true;
                    chatSendBtn.textContent = 'DJ';
                } else {
                    chatUserLabel.textContent = 'Haslo:';
                    chatInput.type = 'password';
                    chatInput.disabled = false;
                    chatInput.placeholder = 'Wpisz haslo admina lub DJ...';
                    chatSendBtn.disabled = false;
                    chatSendBtn.textContent = 'Zaloguj';
                }
            }

            function setAdminChatAccess(unlocked) {
                isChatUnlocked = Boolean(unlocked);
                if (isChatUnlocked) isDJChatUnlocked = false;
                renderAuth();
            }

            function setDJChatAccess(unlocked) {
                isDJChatUnlocked = Boolean(unlocked) && !isChatUnlocked;
                renderAuth();
            }

            function formatOsrsText(rawText) {
                let text = OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(rawText));
                let classes = ['chat-msg-text'];
                let inlineStyle = '';

                const prefixes = [
                    { prefix: 'wave:', className: 'osrs-wave' },
                    { prefix: 'flash1:', className: 'osrs-flash1' },
                    { prefix: 'glow1:', className: 'osrs-glow1' },
                    { prefix: 'red:', style: 'color: #cc0000;' },
                    { prefix: 'green:', style: 'color: #007a00;' },
                    { prefix: 'cyan:', style: 'color: #007a7a;' },
                    { prefix: 'purple:', style: 'color: #6a0dad;' }
                ];

                let changed = true;
                while (changed) {
                    changed = false;
                    for (const p of prefixes) {
                        if (text.toLowerCase().startsWith(p.prefix)) {
                            text = text.slice(p.prefix.length);
                            if (p.className) classes.push(p.className);
                            if (p.style) inlineStyle += p.style;
                            changed = true;
                        }
                    }
                }

                return `<span class="${classes.join(' ')}" style="${inlineStyle}">${text}</span>`;
            }

            function updateChatClock() {
                const clock = document.getElementById('chatClock');
                if (!clock) return;
                clock.textContent = new Intl.DateTimeFormat('pl-PL', {
                    hour: '2-digit',
                    minute: '2-digit'
                }).format(new Date());
            }

            function renderChatMessages() {
                const box = document.getElementById('chatMessages');
                if (!box) return;
                box.innerHTML = chatMessagesData.map(m => `
                    <div class="chat-line">
                        <span class="chat-user">${OSRS_CORE.escapeHtml(OSRS_CORE.stripPolishDiacritics(m.username || 'Guest'))}:</span> ${formatOsrsText(m.content || '')}
                        ${isChatUnlocked ? `<button type="button" class="chat-delete-btn" data-chat-delete="${Number(m.id)}" title="Usuń wiadomość" aria-label="Usuń wiadomość">X</button>` : ''}
                    </div>
                `).join('');
                box.querySelectorAll('[data-chat-delete]').forEach(button => {
                    button.addEventListener('click', () => deleteChatMessage(button.dataset.chatDelete));
                });
                box.scrollTop = box.scrollHeight;
                const clearBtn = document.getElementById('chatClearBtn');
                if (clearBtn) clearBtn.hidden = !isChatUnlocked;
            }

            async function loadChatMessages() {
                if (chatLoading) return;
                chatLoading = true;
                try {
                    const response = await fetch('/api/chat', {
                        method: 'GET',
                        cache: 'no-store',
                        credentials: 'same-origin'
                    });
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    const messages = await response.json();
                    if (!Array.isArray(messages)) throw new Error('Nieprawidłowa odpowiedź serwera.');
                    chatMessagesData.splice(0, chatMessagesData.length, ...messages);
                    renderChatMessages();
                } catch (error) {
                    const box = document.getElementById('chatMessages');
                    if (box && !chatMessagesData.length) {
                        box.innerHTML = '<div class="chat-line">Nie udało się połączyć z czatem. Spróbuj ponownie później.</div>';
                    }
                    console.error('OSRS chat load error:', error);
                } finally {
                    chatLoading = false;
                }
            }

            async function deleteChatMessage(id) {
                if (!isChatUnlocked || !id || !window.confirm('Usunąć tę wiadomość z czatu?')) return;
                try {
                    const response = await fetch('/api/chat', {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({ id: Number(id) })
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(result.error || 'Nie udało się usunąć wiadomości.');
                    await loadChatMessages();
                } catch (error) {
                    OSRS_CORE.showToast(error.message || 'Błąd usuwania wiadomości.');
                }
            }

            async function clearChatMessages() {
                if (!isChatUnlocked || !window.confirm('Usunąć WSZYSTKIE dotychczasowe wiadomości z czatu? Tej operacji nie można cofnąć.')) return;
                try {
                    const response = await fetch('/api/chat', {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({ all: true })
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(result.error || 'Nie udało się wyczyścić czatu.');
                    await loadChatMessages();
                    OSRS_CORE.showToast('Historia czatu została wyczyszczona.');
                } catch (error) {
                    OSRS_CORE.showToast(error.message || 'Błąd czyszczenia czatu.');
                }
            }

            async function sendChatMessage(event) {
                event.preventDefault();

                const input = document.getElementById('chatInput');
                if (!input) return;
                const content = input.value.trim();
                if (!content) return;

                if (!isChatUnlocked && !isDJChatUnlocked) {
                    input.value = '';
                    if (OSRS_TABS && OSRS_TABS.news && typeof OSRS_TABS.news.verifyPassword === 'function') {
                        const ok = await OSRS_TABS.news.verifyPassword(content);
                        if (ok) {
                            OSRS_CORE.showToast('Zalogowano jako administrator.');
                            return;
                        }
                    }
                    try {
                        const response = await fetch('/api/dj/login', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'same-origin',
                            body: JSON.stringify({ password: content })
                        });
                        const result = await response.json().catch(() => ({}));
                        if (!response.ok) throw new Error(result.error || 'Nieprawidłowe hasło administratora lub DJ.');
                        isDJChatUnlocked = true;
                        renderAuth();
                        OSRS_CORE.showToast('Zalogowano jako DJ. Dostęp wyłącznie do radia.');
                    } catch (error) {
                        OSRS_CORE.showToast(error.message || 'Nieprawidłowe hasło.');
                    }
                    return;
                }

                input.disabled = true;
                try {
                    const response = await fetch('/api/chat', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({ content: OSRS_CORE.stripPolishDiacritics(content) })
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) {
                        if (response.status === 401) {
                            isChatUnlocked = false;
                            renderAuth();
                        }
                        throw new Error(result.error || 'Nie udało się wysłać wiadomości.');
                    }
                    input.value = '';
                    await loadChatMessages();
                } catch (error) {
                    OSRS_CORE.showToast(error.message || 'Błąd wysyłania wiadomości.');
                } finally {
                    input.disabled = false;
                    input.focus();
                }
            }

            function toggleChat() {
                const chat = document.getElementById('osrsChat');
                const toggleText = document.getElementById('chatToggleText');
                const toggleButton = document.getElementById('chatToggleButton');
                if (!chat || !toggleText) return;
                chat.classList.toggle('minimized');
                const isMinimized = chat.classList.contains('minimized');
                toggleText.textContent = isMinimized ? '+' : '−';
                if (toggleButton) {
                    toggleButton.setAttribute('aria-expanded', String(!isMinimized));
                    toggleButton.setAttribute('aria-label', isMinimized ? 'Rozwiń czat' : 'Zwiń czat');
                }
                if (!isMinimized) {
                    const box = document.getElementById('chatMessages');
                    if (box) box.scrollTop = box.scrollHeight;
                }
            }

            function initChatResize() {
                const chat = document.getElementById('osrsChat');
                const handle = document.getElementById('chatResizeHandle');
                const body = document.getElementById('chatMessages');
                if (!chat || !handle || !body || handle.dataset.bound === '1') return;
                handle.dataset.bound = '1';

                let isResizing = false;
                let startX = 0;
                let startY = 0;
                let startWidth = 0;
                let startHeight = 0;

                const onStart = (clientX, clientY) => {
                    isResizing = true;
                    startX = clientX;
                    startY = clientY;
                    startWidth = chat.offsetWidth;
                    startHeight = body.offsetHeight;
                };

                const onMove = (clientX, clientY) => {
                    if (!isResizing) return;
                    const newWidth = Math.min(window.innerWidth - 28, Math.max(300, startWidth + (clientX - startX)));
                    const newHeight = Math.min(420, Math.max(70, startHeight + (startY - clientY)));
                    chat.style.width = newWidth + 'px';
                    body.style.height = newHeight + 'px';
                };

                const onEnd = () => {
                    isResizing = false;
                };

                handle.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onStart(e.clientX, e.clientY);
                });
                window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
                window.addEventListener('mouseup', onEnd);

                handle.addEventListener('touchstart', (e) => {
                    if (!e.touches.length) return;
                    e.stopPropagation();
                    onStart(e.touches[0].clientX, e.touches[0].clientY);
                }, { passive: true });
                window.addEventListener('touchmove', (e) => {
                    if (!isResizing || !e.touches.length) return;
                    onMove(e.touches[0].clientX, e.touches[0].clientY);
                }, { passive: true });
                window.addEventListener('touchend', onEnd);
            }

            window.toggleChat = toggleChat;
            window.sendChatMessage = sendChatMessage;
            window.clearChatMessages = clearChatMessages;
            window.logoutAdmin = async function() {
                if (isChatUnlocked) {
                    if (OSRS_TABS && OSRS_TABS.news && typeof OSRS_TABS.news.lockAdmin === 'function') {
                        await OSRS_TABS.news.lockAdmin();
                    }
                    return;
                }
                if (isDJChatUnlocked) {
                    try {
                        const response = await fetch('/api/dj/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
                        const result = await response.json().catch(() => ({}));
                        if (!response.ok) throw new Error(result.error || 'Nie udało się wylogować DJ.');
                        isDJChatUnlocked = false;
                        renderAuth();
                        OSRS_CORE.showToast('Wylogowano z konta DJ.');
                        if (window.OSRS_RADIO_AUTH_REFRESH) window.OSRS_RADIO_AUTH_REFRESH();
                    } catch (error) {
                        OSRS_CORE.showToast(error.message || 'Błąd wylogowania DJ.');
                    }
                }
            };

            const api = Object.freeze({
                setAdminChatAccess,
                setDJChatAccess,
                init() {
                    if (OSRS_TABS && OSRS_TABS.news && typeof OSRS_TABS.news.isUnlocked === 'function') {
                        isChatUnlocked = Boolean(OSRS_TABS.news.isUnlocked());
                    }
                    renderAuth();
                    loadChatMessages();
                    if (!chatRefreshTimer) {
                        chatRefreshTimer = window.setInterval(loadChatMessages, 10000);
                    }
                    updateChatClock();
                    if (!window.__osrsChatClockTimer) {
                        window.__osrsChatClockTimer = window.setInterval(updateChatClock, 1000);
                    }
                    initChatResize();
                }
            });
            window.OSRS_AUTH_CHAT = api;
            return api;
        })());

        // =========================================================================
        // PRZELACZANIE ZAKLADEK + EFEKTY WIZUALNE / DZWIEKOWE
        // =========================================================================
        function switchSideTab(tabName, evt) {
            document.querySelectorAll('.osrs-stone-tab').forEach(btn => btn.classList.remove('active'));
            document.querySelectorAll('.osrs-tab-panel').forEach(panel => panel.classList.remove('active'));

            const activeBtn = document.getElementById(`tabBtn-${tabName}`);
            const activePanel = document.getElementById(`panel-${tabName}`);
            if (activeBtn) activeBtn.classList.add('active');
            if (activePanel) activePanel.classList.add('active');

            try {
                if (tabName === 'trees') {
                    spawnWoodChopChips(evt);
                    playWoodChopSound();
                } else if (tabName === 'smithing') {
                    spawnSmithingSparks(evt);
                    playSmithingAnvilSound();
                } else if (tabName === 'prayer') {
                    spawnPrayerAmenFly(evt);
                }
            } catch (err) {}
        }
        window.switchSideTab = switchSideTab;

        function getClickOrigin(evt, fallbackBtnId) {
            if (evt && typeof evt.clientX === 'number' && typeof evt.clientY === 'number' && (evt.clientX !== 0 || evt.clientY !== 0)) {
                return { x: evt.clientX, y: evt.clientY };
            }
            const btn = document.getElementById(fallbackBtnId);
            if (btn) {
                const rect = btn.getBoundingClientRect();
                return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            }
            return { x: 110, y: 320 };
        }

        function playWoodChopSound() {
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                const ctx = new AudioCtx();
                const now = ctx.currentTime;

                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(165, now);
                osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
                gain.gain.setValueAtTime(0.32, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now);
                osc.stop(now + 0.14);

                const bufSize = Math.floor(ctx.sampleRate * 0.09);
                const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
                const data = buf.getChannelData(0);
                for (let i = 0; i < bufSize; i++) {
                    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.25));
                }
                const noise = ctx.createBufferSource();
                noise.buffer = buf;
                const filter = ctx.createBiquadFilter();
                filter.type = 'bandpass';
                filter.frequency.setValueAtTime(950, now);
                filter.Q.setValueAtTime(1.6, now);
                const nGain = ctx.createGain();
                nGain.gain.setValueAtTime(0.35, now);
                nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
                noise.connect(filter);
                filter.connect(nGain);
                nGain.connect(ctx.destination);
                noise.start(now);
            } catch (e) {}
        }

        function playSmithingAnvilSound() {
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                const ctx = new AudioCtx();
                const now = ctx.currentTime;

                [1180, 1760, 2640].forEach((freq, idx) => {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = idx === 0 ? 'triangle' : 'sine';
                    osc.frequency.setValueAtTime(freq, now);
                    osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 0.28);
                    gain.gain.setValueAtTime(idx === 0 ? 0.18 : 0.08, now);
                    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.3);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(now);
                    osc.stop(now + 0.31);
                });
            } catch (e) {}
        }

        function spawnWoodChopChips(evt) {
            const origin = getClickOrigin(evt, 'tabBtn-trees');
            const colors = ['#7a491e', '#593312', '#9c622b', '#b87a3d', '#3e220a'];
            const count = 22;

            for (let i = 0; i < count; i++) {
                const chip = document.createElement('div');
                chip.className = 'wood-chip-particle';
                const w = 4 + Math.floor(Math.random() * 6);
                const h = 3 + Math.floor(Math.random() * 4);
                chip.style.width = w + 'px';
                chip.style.height = h + 'px';
                chip.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
                chip.style.border = '1px solid #1d1005';
                chip.style.left = origin.x + 'px';
                chip.style.top = origin.y + 'px';
                document.body.appendChild(chip);

                let x = origin.x;
                let y = origin.y;
                let vx = (Math.random() - 0.35) * 7.5;
                let vy = -2.5 - Math.random() * 4.5;
                let rot = Math.random() * 360;
                let vrot = (Math.random() - 0.5) * 18;
                let alpha = 1;

                function step() {
                    vy += 0.32;
                    x += vx;
                    y += vy;
                    rot += vrot;
                    if (y > window.innerHeight - 60) {
                        alpha -= 0.04;
                    }
                    chip.style.transform = `translate3d(${x - origin.x}px, ${y - origin.y}px, 0) rotate(${rot}deg)`;
                    chip.style.opacity = Math.max(0, alpha);

                    if (y < window.innerHeight + 30 && alpha > 0) {
                        requestAnimationFrame(step);
                    } else {
                        chip.remove();
                    }
                }
                requestAnimationFrame(step);
            }
        }

        function spawnSmithingSparks(evt) {
            const origin = getClickOrigin(evt, 'tabBtn-smithing');
            const colors = ['#ffffff', '#ffff66', '#ffaa00', '#ff5500', '#ff2200'];
            const count = 26;

            for (let i = 0; i < count; i++) {
                const spark = document.createElement('div');
                spark.className = 'wood-chip-particle';
                const size = 2 + Math.floor(Math.random() * 3);
                spark.style.width = size + 'px';
                spark.style.height = size + 'px';
                spark.style.backgroundColor = colors[0];
                spark.style.boxShadow = '0 0 6px #ff981f';
                spark.style.left = origin.x + 'px';
                spark.style.top = origin.y + 'px';
                document.body.appendChild(spark);

                let x = origin.x;
                let y = origin.y;
                const angle = Math.random() * Math.PI * 2;
                const speed = 2.2 + Math.random() * 5.8;
                let vx = Math.cos(angle) * speed;
                let vy = Math.sin(angle) * speed - 1.5;
                let life = 0;
                const maxLife = 36 + Math.floor(Math.random() * 22);

                function step() {
                    life++;
                    vy += 0.24;
                    vx *= 0.98;
                    x += vx;
                    y += vy;
                    const colorIdx = Math.min(colors.length - 1, Math.floor((life / maxLife) * colors.length));
                    spark.style.backgroundColor = colors[colorIdx];
                    spark.style.opacity = Math.max(0, 1 - life / maxLife);
                    spark.style.transform = `translate3d(${x - origin.x}px, ${y - origin.y}px, 0)`;

                    if (life < maxLife) {
                        requestAnimationFrame(step);
                    } else {
                        spark.remove();
                    }
                }
                requestAnimationFrame(step);
            }
        }

        function spawnPrayerAmenFly(evt) {
            const origin = getClickOrigin(evt, 'tabBtn-prayer');
            const amen = document.createElement('div');
            amen.className = 'prayer-amen-fly';
            amen.textContent = 'Amen';
            amen.style.left = origin.x + 'px';
            amen.style.top = origin.y + 'px';
            document.body.appendChild(amen);

            let x = origin.x;
            let y = origin.y;
            let vx = 0.8 + Math.random() * 0.9;
            let vy = -0.8;
            let rot = -4;
            let alpha = 1;

            function step() {
                vy = Math.min(1.65, vy + 0.035);
                x += vx;
                y += vy;
                rot += 0.14;
                if (y > window.innerHeight - 110) {
                    alpha -= 0.025;
                }
                amen.style.transform = `translate3d(${x - origin.x}px, ${y - origin.y}px, 0) rotate(${rot}deg)`;
                amen.style.opacity = Math.max(0, alpha);

                if (y < window.innerHeight + 30 && alpha > 0) {
                    requestAnimationFrame(step);
                } else {
                    amen.remove();
                }
            }
            requestAnimationFrame(step);
        }

        // =========================================================================
        // DELIKATNIE PADAJACY SNIEG (#snowCanvas)
        // =========================================================================
        const OSRS_SNOW = Object.freeze((() => {
            function initSnow() {
                const canvas = document.getElementById('snowCanvas');
                if (!canvas || canvas.dataset.snowInit === '1') return;
                canvas.dataset.snowInit = '1';

                const ctx = canvas.getContext('2d');
                if (!ctx) return;

                let width = (canvas.width = window.innerWidth);
                let height = (canvas.height = window.innerHeight);

                const flakeCount = Math.min(65, Math.max(28, Math.floor((width * height) / 28000)));
                const flakes = Array.from({ length: flakeCount }, () => ({
                    x: Math.random() * width,
                    y: Math.random() * height,
                    r: 1.1 + Math.random() * 1.9,
                    vy: 0.28 + Math.random() * 0.55,
                    vx: (Math.random() - 0.5) * 0.25,
                    driftOffset: Math.random() * Math.PI * 2,
                    alpha: 0.22 + Math.random() * 0.35
                }));

                window.addEventListener('resize', () => {
                    width = canvas.width = window.innerWidth;
                    height = canvas.height = window.innerHeight;
                });

                let tick = 0;
                function animate() {
                    tick += 0.012;
                    ctx.clearRect(0, 0, width, height);

                    for (let i = 0; i < flakes.length; i++) {
                        const f = flakes[i];
                        f.y += f.vy;
                        f.x += f.vx + Math.sin(tick + f.driftOffset) * 0.22;

                        if (f.y > height + 6) {
                            f.y = -6;
                            f.x = Math.random() * width;
                        }
                        if (f.x > width + 6) f.x = -6;
                        if (f.x < -6) f.x = width + 6;

                        ctx.beginPath();
                        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                        ctx.fillStyle = `rgba(240, 246, 255, ${f.alpha})`;
                        ctx.fill();
                    }

                    requestAnimationFrame(animate);
                }
                requestAnimationFrame(animate);
            }

            return { init: initSnow };
        })());

        // =========================================================================
        // EPICKIE NISKOPOLIGONALNE TLO SWIATA GIELINOR (CANVAS LOW-POLY ENGINE)
        // =========================================================================
        const OSRS_WORLD_POLY_BG = Object.freeze((() => {
            function initWorldBg() {
                const canvas = document.getElementById('worldBgCanvas');
                if (!canvas || canvas.dataset.worldInit === '1') return;
                canvas.dataset.worldInit = '1';

                const ctx = canvas.getContext('2d');
                if (!ctx) return;

                let width = 0;
                let height = 0;
                let dpr = 1;
                let staticLayer = null;

                // Deterministyczny generator pseudo-losowy dla powtarzalnych faset
                function seeded(seed) {
                    let s = seed % 2147483647;
                    if (s <= 0) s += 2147483646;
                    return () => {
                        s = (s * 16807) % 2147483647;
                        return (s - 1) / 2147483646;
                    };
                }

                // Rysowanie pojedynczego fasetowanego trojkata low-poly z delikatnym obrysem
                function poly(targetCtx, pts, fill, stroke = null, lineWidth = 0.7) {
                    targetCtx.beginPath();
                    targetCtx.moveTo(pts[0][0], pts[0][1]);
                    for (let i = 1; i < pts.length; i++) {
                        targetCtx.lineTo(pts[i][0], pts[i][1]);
                    }
                    targetCtx.closePath();
                    targetCtx.fillStyle = fill;
                    targetCtx.fill();
                    if (stroke) {
                        targetCtx.strokeStyle = stroke;
                        targetCtx.lineWidth = lineWidth;
                        targetCtx.lineJoin = 'round';
                        targetCtx.stroke();
                    }
                }

                // Rysuje zloze rudy OSRS w stylu low-poly (Runite, Gold, Adamant, Mithril, Amethyst)
                function drawOreNode(targetCtx, cx, cy, scale, palette) {
                    targetCtx.save();
                    targetCtx.translate(cx, cy);
                    targetCtx.scale(scale, scale);

                    // Cien pod skala
                    poly(targetCtx, [[-34, 24], [36, 24], [44, 32], [-28, 32]], 'rgba(0,0,0,0.6)');

                    // Fasetowana skala bazowa
                    poly(targetCtx, [[-30, 24], [-36, 4], [-18, -22], [10, -26], [34, -6], [30, 24]], '#3b3530', '#120f0c', 1.4);
                    poly(targetCtx, [[-18, -22], [10, -26], [4, -4], [-22, -6]], '#574e47', '#120f0c', 0.9);
                    poly(targetCtx, [[10, -26], [34, -6], [16, 8], [4, -4]], '#47403a', '#120f0c', 0.9);
                    poly(targetCtx, [[-36, 4], [-18, -22], [-22, -6], [-30, 24]], '#4f4740', '#120f0c', 0.9);
                    poly(targetCtx, [[-22, -6], [4, -4], [16, 8], [30, 24], [-30, 24]], '#2d2824', '#120f0c', 0.9);

                    // Byszczace zyly rudy
                    poly(targetCtx, [[-15, -16], [-2, -18], [-6, -7], [-18, -9]], palette.bright, palette.dark, 0.9);
                    poly(targetCtx, [[12, -10], [26, -3], [20, 9], [9, 3]], palette.mid, palette.dark, 0.9);
                    poly(targetCtx, [[-22, 6], [-8, 4], [-11, 17], [-24, 15]], palette.bright, palette.dark, 0.9);
                    poly(targetCtx, [[2, 10], [16, 12], [12, 21], [-1, 19]], palette.mid, palette.dark, 0.9);

                    targetCtx.restore();
                }


                // =========================================================
                // 5 BIOMOW GOD WARS DUNGEON (W SAMYM NAGLOWKU)
                // =========================================================
                function drawGodWarsHeaderBiomes(c, w, topH) {
                    const glow = (x, y, rx, ry, color) => {
                        c.save();
                        c.translate(x, y);
                        c.scale(1, ry / Math.max(1, rx));
                        const g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
                        g.addColorStop(0, color);
                        g.addColorStop(0.55, color.replace(/[\d.]+\)$/, '0.08)'));
                        g.addColorStop(1, 'rgba(0,0,0,0)');
                        c.fillStyle = g;
                        c.beginPath();
                        c.arc(0, 0, rx, 0, Math.PI * 2);
                        c.fill();
                        c.restore();
                    };

                    const midX = [0.095, 0.295, 0.50, 0.705, 0.905].map(v => w * v);
                    const auraCols = [
                        'rgba(184, 134, 72, 0.24)',  // Bandos
                        'rgba(255, 68, 28, 0.24)',   // Zamorak
                        'rgba(168, 76, 255, 0.24)',  // Zaros / Nex
                        'rgba(235, 218, 175, 0.22)', // Armadyl
                        'rgba(78, 178, 255, 0.24)'   // Saradomin
                    ];
                    midX.forEach((cx, i) => glow(cx, topH * 0.45, w * 0.17, topH * 0.55, auraCols[i]));

                    // 1. BIOM BANDOSA (0% - 23%): lewy szczyt gorski naglowka
                    poly(c, [[0, topH], [0, topH * 0.22], [w * 0.055, topH * 0.14], [w * 0.125, topH * 0.30], [w * 0.22, topH * 0.52], [w * 0.24, topH]], 'rgba(74, 60, 44, 0.92)');
                    poly(c, [[0, topH * 0.22], [w * 0.055, topH * 0.14], [w * 0.085, topH * 0.62], [0, topH * 0.58]], 'rgba(99, 81, 60, 0.86)');
                    poly(c, [[w * 0.055, topH * 0.14], [w * 0.125, topH * 0.30], [w * 0.11, topH * 0.70], [w * 0.085, topH * 0.62]], 'rgba(59, 47, 34, 0.86)');
                    const bTotem = midX[0] - 42;
                    poly(c, [[bTotem - 4, topH * 0.44], [bTotem, topH * 0.12], [bTotem + 4, topH * 0.44]], '#382514', '#0f0904', 1);
                    poly(c, [[bTotem - 13, topH * 0.19], [bTotem + 13, topH * 0.19], [bTotem + 10, topH * 0.23], [bTotem - 10, topH * 0.23]], '#876846');

                    // 2. BIOM ZAMORAKA (14% - 42%): lewy wulkaniczny szczyt w gornej strefie naglowka
                    poly(c, [[w * 0.14, topH], [w * 0.17, topH * 0.46], [w * 0.25, topH * 0.18], [w * 0.33, topH * 0.34], [w * 0.42, topH * 0.54], [w * 0.42, topH]], 'rgba(43, 18, 18, 0.88)');
                    poly(c, [[w * 0.25, topH * 0.18], [w * 0.33, topH * 0.34], [w * 0.29, topH * 0.72], [w * 0.22, topH * 0.68]], 'rgba(69, 26, 26, 0.85)');
                    poly(c, [[w * 0.19, topH * 0.30], [w * 0.25, topH * 0.22], [w * 0.31, topH * 0.31], [w * 0.28, topH * 0.46], [w * 0.21, topH * 0.44]], 'rgba(255, 72, 18, 0.42)');

                    // 3. BIOM ZAROSA / ANCIENT PRISON (34% - 66%): gorny krystaliczny szczyt nad logo MENNICA
                    poly(c, [[w * 0.34, topH], [w * 0.38, topH * 0.48], [w * 0.50, topH * 0.17], [w * 0.62, topH * 0.48], [w * 0.66, topH]], 'rgba(35, 23, 51, 0.86)');
                    poly(c, [[w * 0.445, topH * 0.28], [w * 0.458, topH * 0.08], [w * 0.471, topH * 0.28]], 'rgba(143, 71, 235, 0.88)');
                    poly(c, [[w * 0.529, topH * 0.28], [w * 0.542, topH * 0.07], [w * 0.555, topH * 0.28]], 'rgba(179, 117, 255, 0.88)');

                    // 4. BIOM ARMADYLA (58% - 86%): prawy podniebny szczyt w gornej strefie naglowka
                    poly(c, [[w * 0.58, topH], [w * 0.60, topH * 0.52], [w * 0.70, topH * 0.28], [w * 0.755, topH * 0.18], [w * 0.85, topH * 0.46], [w * 0.86, topH]], 'rgba(92, 82, 66, 0.86)');
                    poly(c, [[w * 0.755, topH * 0.18], [w * 0.85, topH * 0.46], [w * 0.77, topH * 0.70], [w * 0.71, topH * 0.66]], 'rgba(133, 119, 97, 0.82)');
                    const aSpire = midX[3] + 44;
                    poly(c, [[aSpire - 7, topH * 0.34], [aSpire, topH * 0.10], [aSpire + 7, topH * 0.34]], 'rgba(223, 210, 181, 0.90)');

                    // 5. BIOM SARADOMINA (77% - 100%): prawy szczyt swiatynny naglowka
                    poly(c, [[w * 0.77, topH], [w * 0.79, topH * 0.52], [w * 0.89, topH * 0.30], [w * 0.945, topH * 0.16], [w, topH * 0.26], [w, topH]], 'rgba(38, 57, 77, 0.90)');
                    poly(c, [[w * 0.945, topH * 0.16], [w, topH * 0.26], [w, topH * 0.64], [w * 0.92, topH * 0.62]], 'rgba(60, 91, 122, 0.85)');
                    const sPillar = midX[4] + 38;
                    poly(c, [[sPillar - 6, topH * 0.32], [sPillar, topH * 0.10], [sPillar + 6, topH * 0.32]], 'rgba(203, 227, 247, 0.90)');

                    // Plynne mgly lacznikowe na granicach biomow GWD
                    [0.19, 0.39, 0.61, 0.81].forEach(bx => {
                        glow(w * bx, topH * 0.52, w * 0.085, topH * 0.48, 'rgba(28, 23, 18, 0.36)');
                    });

                    // Ciemna podstawa skalna naglowka
                    poly(c, [[0, topH], [0, topH * 0.82], [w * 0.25, topH * 0.78], [w * 0.50, topH * 0.84], [w * 0.75, topH * 0.78], [w, topH * 0.82], [w, topH]], 'rgba(18, 14, 10, 0.92)');
                }

                // =========================================================
                // PELNOEKRANOWE 5 BIOMOW RAIDOW I BOSSOW (GLOWNE TLO STRONY)
                // =========================================================
                function drawBossBiomes(c, w, h) {
                    const glow = (x, y, rx, ry, color) => {
                        c.save();
                        c.translate(x, y);
                        c.scale(1, ry / Math.max(1, rx));
                        const g = c.createRadialGradient(0, 0, 1, 0, 0, rx);
                        g.addColorStop(0, color);
                        g.addColorStop(0.55, color.replace(/[\d.]+\)$/, '0.07)'));
                        g.addColorStop(1, 'rgba(0,0,0,0)');
                        c.fillStyle = g;
                        c.beginPath();
                        c.arc(0, 0, rx, 0, Math.PI * 2);
                        c.fill();
                        c.restore();
                    };

                    const centers = [0.105, 0.30, 0.50, 0.70, 0.895];
                    const palettes = [
                        ['rgba(60,255,170,.24)', '#0d261f'],
                        ['rgba(0,225,164,.22)', '#092922'],
                        ['rgba(235,42,88,.22)', '#24111a'],
                        ['rgba(105,207,255,.24)', '#112738'],
                        ['rgba(244,184,99,.24)', '#2b2014']
                    ];

                    const ground = c.createLinearGradient(0, h * 0.12, 0, h);
                    ground.addColorStop(0, 'rgba(8,10,12,0)');
                    ground.addColorStop(0.35, 'rgba(8,10,12,.22)');
                    ground.addColorStop(1, 'rgba(5,7,9,.90)');
                    c.fillStyle = ground;
                    c.fillRect(0, h * 0.12, w, h * 0.88);

                    centers.forEach((v, i) => {
                        const x = w * v, r = w * 0.22;
                        glow(x, h * 0.56, r, h * 0.38, palettes[i][0]);
                        const g = c.createLinearGradient(0, h * 0.50, 0, h);
                        g.addColorStop(0, 'rgba(0,0,0,0)');
                        g.addColorStop(1, palettes[i][1]);
                        c.fillStyle = g;
                        c.fillRect(x - r, h * 0.50, r * 2, h * 0.50);
                    });
                    const X = centers.map(v => w * v);

                    // 1. CHAMBERS OF XERIC (0% - 24%): szmaragdowe skaly i krysztaly Olma
                    poly(c, [[0, h * 0.86], [0, h * 0.34], [X[0] - w * 0.05, h * 0.25], [X[0], h * 0.19], [X[0] + w * 0.06, h * 0.28], [X[0] + w * 0.145, h * 0.48], [X[0] + w * 0.15, h * 0.86]], 'rgba(23, 55, 45, 0.86)');
                    poly(c, [[0, h * 0.42], [X[0] - w * 0.03, h * 0.34], [X[0] + w * 0.04, h * 0.56], [0, h * 0.62]], 'rgba(49, 91, 72, 0.78)');
                    poly(c, [[X[0], h * 0.19], [X[0] + w * 0.06, h * 0.28], [X[0] + w * 0.135, h * 0.64], [X[0] + w * 0.02, h * 0.60]], 'rgba(36, 77, 59, 0.78)');
                    for (let i = -2; i <= 2; i++) {
                        const q = X[0] + i * w * 0.036;
                        poly(c, [[q - w * 0.012, h * 0.85], [q, h * (0.64 - Math.abs(i % 2) * 0.04)], [q + w * 0.014, h * 0.85]], i % 2 ? 'rgba(81, 233, 167, 0.85)' : 'rgba(155, 255, 213, 0.85)');
                    }

                    // 2. ZUL-ANDRA (17% - 43%): toksyczne moczary i mangrowce Zulraha
                    poly(c, [[X[1] - w * 0.135, h * 0.86], [X[1] - w * 0.09, h * 0.52], [X[1] - w * 0.03, h * 0.44], [X[1] + w * 0.04, h * 0.48], [X[1] + w * 0.13, h * 0.62], [X[1] + w * 0.135, h * 0.86]], 'rgba(18, 56, 45, 0.82)');
                    poly(c, [[X[1] - w * 0.13, h * 0.78], [X[1] - w * 0.05, h * 0.71], [X[1] + w * 0.03, h * 0.75], [X[1] + w * 0.13, h * 0.70], [X[1] + w * 0.135, h * 0.92], [X[1] - w * 0.135, h * 0.92]], 'rgba(22, 77, 61, 0.88)');
                    poly(c, [[X[1] - w * 0.11, h * 0.83], [X[1] - w * 0.03, h * 0.79], [X[1] + w * 0.04, h * 0.84], [X[1] + w * 0.11, h * 0.80]], 'rgba(42, 224, 158, 0.42)');
                    for (let i = -2; i <= 2; i++) {
                        const q = X[1] + i * w * 0.036;
                        poly(c, [[q, h * 0.82], [q - w * 0.009, h * 0.62], [q + w * 0.004, h * 0.69], [q + w * 0.015, h * 0.59], [q + w * 0.012, h * 0.84]], 'rgba(40, 109, 75, 0.86)');
                    }

                    // 3. THEATRE OF BLOOD (37% - 63%): krwawe niebo, gotyckie wieze i czerwony ksiezyc Verzik
                    glow(X[2], h * 0.44, w * 0.13, h * 0.24, 'rgba(255,45,79,.16)');
                    c.fillStyle = 'rgba(153,20,48,.22)';
                    c.beginPath();
                    c.arc(X[2], h * 0.36, w * 0.038, 0, Math.PI * 2);
                    c.fill();
                    for (let i = -2; i <= 2; i++) {
                        const q = X[2] + i * w * 0.045, hh = i === 0 ? 0.32 : (Math.abs(i) === 1 ? 0.24 : 0.18);
                        poly(c, [[q - w * 0.018, h * 0.85], [q - w * 0.018, h * (0.85 - hh)], [q, h * (0.85 - hh - 0.065)], [q + w * 0.018, h * (0.85 - hh)], [q + w * 0.018, h * 0.85]], i % 2 ? 'rgba(67, 32, 47, 0.88)' : 'rgba(48, 23, 36, 0.88)');
                    }
                    for (let i = -3; i <= 3; i++) {
                        const q = X[2] + i * w * 0.026;
                        poly(c, [[q - w * 0.006, h * 0.68], [q + w * 0.006, h * 0.68], [q + w * 0.006, h * 0.75], [q - w * 0.006, h * 0.75]], 'rgba(255,71,112,.76)');
                    }

                    // 4. UNGAEL (57% - 83%): lodowe urwiska i blekitne szczeliny Vorkatha
                    poly(c, [[X[3] - w * 0.135, h * 0.86], [X[3] - w * 0.09, h * 0.56], [X[3] - w * 0.05, h * 0.65], [X[3] - w * 0.01, h * 0.38], [X[3] + w * 0.035, h * 0.60], [X[3] + w * 0.08, h * 0.48], [X[3] + w * 0.135, h * 0.86]], 'rgba(49, 90, 117, 0.86)');
                    poly(c, [[X[3] - w * 0.01, h * 0.38], [X[3] + w * 0.035, h * 0.60], [X[3] + w * 0.055, h * 0.52]], 'rgba(216, 246, 255, 0.88)');
                    poly(c, [[X[3] - w * 0.09, h * 0.56], [X[3] - w * 0.05, h * 0.65], [X[3] - w * 0.03, h * 0.59]], 'rgba(168, 232, 247, 0.84)');
                    poly(c, [[X[3] - w * 0.13, h * 0.82], [X[3] - w * 0.04, h * 0.78], [X[3] + w * 0.04, h * 0.83], [X[3] + w * 0.13, h * 0.79], [X[3] + w * 0.135, h * 0.92], [X[3] - w * 0.135, h * 0.92]], 'rgba(107,185,219,.44)');

                    // 5. TOMBS OF AMASCUT (76% - 100%): zlote wydmy, obeliski i piramida Wardens
                    poly(c, [[X[4] - w * 0.145, h * 0.86], [X[4] - w * 0.08, h * 0.64], [X[4] - w * 0.02, h * 0.70], [X[4] + w * 0.03, h * 0.62], [X[4] + w * 0.09, h * 0.68], [w, h * 0.60], [w, h * 0.86]], 'rgba(118, 86, 50, 0.86)');
                    poly(c, [[X[4] - w * 0.075, h * 0.84], [X[4] - w * 0.045, h * 0.54], [X[4], h * 0.42], [X[4] + w * 0.045, h * 0.54], [X[4] + w * 0.075, h * 0.84]], 'rgba(155, 117, 69, 0.90)');
                    poly(c, [[X[4] - w * 0.045, h * 0.84], [X[4], h * 0.42], [X[4], h * 0.84]], 'rgba(209, 169, 107, 0.88)');
                    for (let i = -2; i <= 2; i++) {
                        const q = X[4] + i * w * 0.042;
                        poly(c, [[q - w * 0.009, h * 0.85], [q - w * 0.007, h * 0.62], [q, h * 0.56], [q + w * 0.007, h * 0.62], [q + w * 0.009, h * 0.85]], 'rgba(198, 155, 93, 0.86)');
                    }

                    // Szerokie, delikatne mgly laczace strefy pogranicza wszystkich 5 biomow
                    [0.20, 0.40, 0.60, 0.80].forEach(bx => {
                        glow(w * bx, h * 0.64, w * 0.11, h * 0.36, 'rgba(18, 22, 24, 0.46)');
                    });

                    // Ciemna ziemia u dolu ekranu pod bossami
                    const floorGrad = c.createLinearGradient(0, h * 0.78, 0, h);
                    floorGrad.addColorStop(0, 'rgba(8, 10, 12, 0)');
                    floorGrad.addColorStop(0.45, 'rgba(8, 10, 12, 0.72)');
                    floorGrad.addColorStop(1, 'rgba(5, 6, 8, 0.98)');
                    c.fillStyle = floorGrad;
                    c.fillRect(0, h * 0.78, w, h * 0.22);
                }

                // Buduje statyczna scene biomow dla obu plotien (naglowek + tlo strony)
                let headerCanvas = document.getElementById('headerBiomesCanvas');
                let headerCtx = headerCanvas ? headerCanvas.getContext('2d') : null;
                let headerW = 0;
                let headerH = 0;
                let headerStaticLayer = null;

                function rebuildHeaderStaticScene() {
                    if (!headerCanvas || !headerCtx) return;
                    const headerEl = headerCanvas.parentElement;
                    headerW = headerEl ? headerEl.clientWidth : width;
                    headerH = headerEl ? headerEl.clientHeight : 360;
                    headerCanvas.width = Math.max(1, Math.floor(headerW * dpr));
                    headerCanvas.height = Math.max(1, Math.floor(headerH * dpr));

                    const hoff = document.createElement('canvas');
                    hoff.width = Math.max(1, Math.floor(headerW * dpr));
                    hoff.height = Math.max(1, Math.floor(headerH * dpr));
                    const hoctx = hoff.getContext('2d');
                    hoctx.scale(dpr, dpr);

                    drawGodWarsHeaderBiomes(hoctx, headerW, headerH);
                    headerStaticLayer = hoff;
                }

                function rebuildStaticScene() {
                    const off = document.createElement('canvas');
                    off.width = Math.max(1, Math.floor(width * dpr));
                    off.height = Math.max(1, Math.floor(height * dpr));
                    const octx = off.getContext('2d');
                    octx.scale(dpr, dpr);

                    // 1. Glebokie epickie niebo Gielinor + promienista luna na horyzoncie
                    const sky = octx.createLinearGradient(0, 0, 0, height);
                    sky.addColorStop(0, '#090705');
                    sky.addColorStop(0.24, '#1b140d');
                    sky.addColorStop(0.55, '#15100b');
                    sky.addColorStop(0.85, '#100c08');
                    sky.addColorStop(1, '#080604');
                    octx.fillStyle = sky;
                    octx.fillRect(0, 0, width, height);

                    const sunGlow = octx.createRadialGradient(width * 0.5, height * 0.25, 10, width * 0.5, height * 0.25, Math.max(width, height) * 0.62);
                    sunGlow.addColorStop(0, 'rgba(255, 178, 64, 0.19)');
                    sunGlow.addColorStop(0.35, 'rgba(184, 92, 28, 0.09)');
                    sunGlow.addColorStop(0.7, 'rgba(58, 36, 18, 0.03)');
                    sunGlow.addColorStop(1, 'rgba(10, 8, 6, 0)');
                    octx.fillStyle = sunGlow;
                    octx.fillRect(0, 0, width, height);

                    // Subtelne gwiazdy na gornym niebie
                    const starRand = seeded(9001);
                    for (let i = 0; i < 95; i++) {
                        const sx = starRand() * width;
                        const sy = starRand() * (height * 0.36);
                        const sr = 0.6 + starRand() * 1.3;
                        octx.fillStyle = `rgba(255, 244, 214, ${0.15 + starRand() * 0.45})`;
                        octx.fillRect(sx, sy, sr, sr);
                    }

                    // 2. Pelnoekranowe 5 biomow raidow i bossow swiata (Chambers of Xeric, Zul-Andra, ToB, Ungael, ToA)
                    drawBossBiomes(octx, width, height);

                    // 3. Zloza rud OSRS wkomponowane w boczne klify
                    if (width >= 1180) {
                        const leftW = Math.min(430, width * 0.25);
                        const rightX = width - leftW;
                        drawOreNode(octx, leftW * 0.22, height * 0.56, 0.95, { bright: '#52ecff', mid: '#2eb5c9', dark: '#0c3b42' });
                        drawOreNode(octx, leftW * 0.46, height * 0.72, 0.88, { bright: '#ffe866', mid: '#e5b822', dark: '#5e4600' });
                        drawOreNode(octx, rightX + leftW * 0.78, height * 0.56, 0.95, { bright: '#66d96b', mid: '#3b8c3f', dark: '#113313' });
                        drawOreNode(octx, rightX + leftW * 0.54, height * 0.72, 0.88, { bright: '#6b9cff', mid: '#3b5fa8', dark: '#101d3b' });
                    }

                    // 4. Miekka, radialna winieta
                    const vig = octx.createRadialGradient(width * 0.5, height * 0.5, width * 0.24, width * 0.5, height * 0.5, width * 0.80);
                    vig.addColorStop(0, 'rgba(12, 9, 6, 0.14)');
                    vig.addColorStop(1, 'rgba(6, 5, 3, 0.46)');
                    octx.fillStyle = vig;
                    octx.fillRect(0, 0, width, height);

                    staticLayer = off;
                    rebuildHeaderStaticScene();
                }

                // =========================================================
                // RENDEROWANIE LEGENDARNYCH BOSSOW OSRS W STYLU LOW-POLY
                // =========================================================

                // BOSS GWD 1: GENERAL GRAARDOR (Bandos Stronghold)
                function drawGeneralGraardor(c, x, y, sc, t) {
                    const stomp = Math.sin(t * 2.0) * 2.5;
                    c.save();
                    c.translate(x, y);
                    c.scale(sc, sc);

                    const glow = c.createRadialGradient(0, -64, 8, 0, -64, 120);
                    glow.addColorStop(0, 'rgba(205, 148, 72, 0.28)');
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -64, 120, 0, Math.PI * 2);
                    c.fill();

                    poly(c, [[-62, 6], [62, 6], [74, 15], [-74, 15]], 'rgba(0,0,0,0.68)');
                    // Masywne nogi Ourga i Bandos tassets
                    poly(c, [[-44, -40], [-20, -40], [-26, 2], [-50, 2]], '#5c4e3c', '#140f0a', 1.4);
                    poly(c, [[20, -40], [44, -40], [50, 2], [26, 2]], '#473c2e', '#140f0a', 1.4);
                    poly(c, [[-50, -66 + stomp], [50, -66 + stomp], [56, -32], [-56, -32]], '#6b5a45', '#140f0a', 1.5);
                    poly(c, [[-44, -62 + stomp], [44, -62 + stomp], [42, -55 + stomp], [-42, -55 + stomp]], '#b88c46');

                    // Szeroki tors Bandosa
                    poly(c, [[-54, -114 + stomp], [54, -114 + stomp], [48, -64 + stomp], [-48, -64 + stomp]], '#73624d', '#140f0a', 1.6);
                    poly(c, [[-34, -104 + stomp], [0, -110 + stomp], [-4, -68 + stomp], [-30, -68 + stomp]], '#8f7b62');
                    poly(c, [[0, -110 + stomp], [34, -104 + stomp], [30, -68 + stomp], [-4, -68 + stomp]], '#5e4f3d');

                    // Kultowy wielki naramiennik z kolcami na lewym ramieniu
                    poly(c, [[-76, -118 + stomp], [-38, -124 + stomp], [-42, -84 + stomp], [-78, -90 + stomp]], '#8c7250', '#140f0a', 1.5);
                    poly(c, [[-68, -118 + stomp], [-78, -138 + stomp], [-56, -120 + stomp]], '#e8dec8', '#140f0a', 1.1);
                    poly(c, [[-52, -121 + stomp], [-56, -142 + stomp], [-42, -122 + stomp]], '#d4c7ae', '#140f0a', 1.1);
                    // Prawa reka i piesc
                    poly(c, [[48, -110 + stomp], [76, -104 + stomp], [82, -52 + stomp * 0.5], [54, -56 + stomp * 0.5]], '#635340', '#140f0a', 1.4);
                    poly(c, [[-78, -90 + stomp], [-54, -90 + stomp], [-58, -46 + stomp * 0.5], [-84, -50 + stomp * 0.5]], '#6e5d48', '#140f0a', 1.4);

                    // Glowa Ourga, szczeka i zolte oczy
                    poly(c, [[-26, -142 + stomp], [26, -142 + stomp], [32, -114 + stomp], [-32, -114 + stomp]], '#7d6b54', '#140f0a', 1.5);
                    poly(c, [[-18, -130 + stomp], [-7, -130 + stomp], [-8, -125 + stomp], [-17, -125 + stomp]], '#ffd700');
                    poly(c, [[7, -130 + stomp], [18, -130 + stomp], [17, -125 + stomp], [8, -125 + stomp]], '#ffd700');
                    // Kly
                    poly(c, [[-20, -120 + stomp], [-25, -130 + stomp], [-15, -120 + stomp]], '#f5efe2');
                    poly(c, [[20, -120 + stomp], [25, -130 + stomp], [15, -120 + stomp]], '#f5efe2');

                    c.restore();
                }

                // BOSS GWD 2: K'RIL TSUTSAROTH (Zamorak Fortress)
                function drawKrilTsutsaroth(c, x, y, sc, t) {
                    const flame = 0.76 + Math.sin(t * 4.0) * 0.24;
                    const bob = Math.sin(t * 2.2) * 3;
                    c.save();
                    c.translate(x, y);
                    c.scale(sc, sc);

                    const glow = c.createRadialGradient(0, -68, 8, 0, -68, 125);
                    glow.addColorStop(0, `rgba(255, 52, 20, ${0.32 * flame})`);
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -68, 125, 0, Math.PI * 2);
                    c.fill();

                    poly(c, [[-58, 6], [58, 6], [70, 14], [-70, 14]], 'rgba(0,0,0,0.68)');
                    // Nogi demona i kopyta
                    poly(c, [[-40, -44], [-18, -44], [-26, 2], [-48, 2]], '#590d0d', '#140303', 1.4);
                    poly(c, [[18, -44], [40, -44], [48, 2], [26, 2]], '#450909', '#140303', 1.4);

                    // Karmazynowy tors demona
                    poly(c, [[-48, -112 + bob], [48, -112 + bob], [38, -42], [-38, -42]], '#8c1414', '#140303', 1.6);
                    poly(c, [[-34, -102 + bob], [0, -108 + bob], [-4, -48], [-28, -48]], '#b31d1d');
                    poly(c, [[0, -108 + bob], [34, -102 + bob], [28, -48], [-4, -48]], '#6e0e0e');

                    // Cztery ramiona i ogniste miecze Zamoraka
                    poly(c, [[-74, -104 + bob], [-46, -108 + bob], [-52, -62 + bob], [-78, -66 + bob]], '#7a1010', '#140303', 1.3);
                    poly(c, [[46, -108 + bob], [74, -104 + bob], [78, -66 + bob], [52, -62 + bob]], '#610c0c', '#140303', 1.3);
                    // Scimitary ognia
                    poly(c, [[-78, -66 + bob], [-104, -116 + bob], [-94, -120 + bob], [-72, -68 + bob]], `rgba(255, 110, 20, ${flame})`, '#3b0808', 1);
                    poly(c, [[78, -66 + bob], [104, -116 + bob], [94, -120 + bob], [72, -68 + bob]], `rgba(255, 110, 20, ${flame})`, '#3b0808', 1);

                    // Glowa demona, wielkie zakrzywione rogi i zolta broda
                    poly(c, [[-26, -142 + bob], [26, -142 + bob], [30, -112 + bob], [-30, -112 + bob]], '#9e1717', '#140303', 1.5);
                    poly(c, [[-24, -140 + bob], [-54, -166 + bob], [-38, -134 + bob], [-16, -142 + bob]], '#2b1b17', '#0d0404', 1.2);
                    poly(c, [[24, -140 + bob], [54, -166 + bob], [38, -134 + bob], [16, -142 + bob]], '#1f1310', '#0d0404', 1.2);
                    poly(c, [[-17, -130 + bob], [-6, -130 + bob], [-8, -124 + bob], [-16, -124 + bob]], '#ffff00');
                    poly(c, [[6, -130 + bob], [17, -130 + bob], [16, -124 + bob], [8, -124 + bob]], '#ffff00');

                    c.restore();
                }

                // BOSS GWD 3: NEX (Ancient Prison / Zaros)
                function drawNex(c, x, y, sc, t) {
                    const hover = Math.sin(t * 2.4) * 5;
                    const wing = Math.sin(t * 3.0) * 7;
                    const pulse = 0.75 + Math.cos(t * 3.5) * 0.25;
                    c.save();
                    c.translate(x, y + hover);
                    c.scale(sc, sc);

                    const glow = c.createRadialGradient(0, -68, 8, 0, -68, 130);
                    glow.addColorStop(0, `rgba(176, 82, 255, ${0.32 * pulse})`);
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -68, 130, 0, Math.PI * 2);
                    c.fill();

                    // Antyczne purpurowe skrzydla Zarosa
                    poly(c, [[-24, -92], [-96, -136 + wing], [-78, -76 + wing * 0.5], [-30, -64]], '#4d1f7a', '#160726', 1.4);
                    poly(c, [[-96, -136 + wing], [-64, -108 + wing * 0.6], [-78, -76 + wing * 0.5]], '#8c42d6');
                    poly(c, [[24, -92], [96, -136 + wing], [78, -76 + wing * 0.5], [30, -64]], '#3b1661', '#160726', 1.4);
                    poly(c, [[96, -136 + wing], [64, -108 + wing * 0.6], [78, -76 + wing * 0.5]], '#7532b8');

                    // Smukla sylwetka w starozytnej zbroi Zarosa
                    poly(c, [[-28, -98], [28, -98], [34, -34], [0, -18], [-34, -34]], '#36224a', '#12081c', 1.5);
                    poly(c, [[-18, -92], [18, -92], [22, -42], [-22, -42]], '#643c8c');
                    // Symbol Zarosa na piersi
                    poly(c, [[0, -82], [10, -70], [0, -58], [-10, -70]], '#d580ff');

                    // Ramiona i krysztalowe pazury
                    poly(c, [[-46, -94], [-26, -98], [-32, -52], [-50, -56]], '#4a2b69', '#12081c', 1.2);
                    poly(c, [[26, -98], [46, -94], [50, -56], [32, -52]], '#381f52', '#12081c', 1.2);

                    // Glowa w masce, rogi i swiecace fioletowe oczy
                    poly(c, [[-18, -128], [18, -128], [22, -100], [-22, -100]], '#59357d', '#12081c', 1.4);
                    poly(c, [[-16, -126], [-32, -148], [-8, -128]], '#b366ff', '#12081c', 1.1);
                    poly(c, [[16, -126], [32, -148], [8, -128]], '#9933ff', '#12081c', 1.1);
                    poly(c, [[-12, -116], [-4, -116], [-5, -111], [-11, -111]], '#f0b3ff');
                    poly(c, [[4, -116], [12, -116], [11, -111], [5, -111]], '#f0b3ff');

                    c.restore();
                }

                // BOSS GWD 4: KREE'ARRA (Armadyl Eyrie)
                function drawKreeArra(c, x, y, sc, t) {
                    const hover = Math.sin(t * 2.1 + 0.8) * 4;
                    const wing = Math.sin(t * 2.8) * 8;
                    c.save();
                    c.translate(x, y + hover);
                    c.scale(sc, sc);

                    const glow = c.createRadialGradient(0, -70, 8, 0, -70, 130);
                    glow.addColorStop(0, 'rgba(235, 220, 185, 0.25)');
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -70, 130, 0, Math.PI * 2);
                    c.fill();

                    // Potezne bialo-zlote skrzydla Aviansie
                    poly(c, [[-32, -98], [-112, -144 + wing], [-92, -74 + wing * 0.5], [-40, -64]], '#e6dec8', '#292218', 1.5);
                    poly(c, [[-112, -144 + wing], [-76, -112 + wing * 0.6], [-92, -74 + wing * 0.5]], '#ffffff');
                    poly(c, [[32, -98], [112, -144 + wing], [92, -74 + wing * 0.5], [40, -64]], '#cfc4a8', '#292218', 1.5);
                    poly(c, [[112, -144 + wing], [76, -112 + wing * 0.6], [92, -74 + wing * 0.5]], '#f5f0e1');

                    // Szpony i nogi ptaka
                    poly(c, [[-34, -38], [-16, -38], [-24, 4], [-42, 4]], '#d4a024', '#292218', 1.3);
                    poly(c, [[16, -38], [34, -38], [42, 4], [24, 4]], '#b88618', '#292218', 1.3);

                    // Zbroja Armadyla na torsie
                    poly(c, [[-44, -108], [44, -108], [36, -36], [-36, -36]], '#bfb293', '#292218', 1.6);
                    poly(c, [[-28, -98], [28, -98], [22, -46], [-22, -46]], '#e8dec3');
                    poly(c, [[-14, -84], [14, -84], [0, -60]], '#e5b822');

                    // Orla glowa Kree'arry, dziob i helm
                    poly(c, [[-24, -140], [24, -140], [28, -108], [-28, -108]], '#f5f2eb', '#292218', 1.5);
                    poly(c, [[-10, -124], [10, -124], [0, -108]], '#f2b718', '#292218', 1.2);
                    poly(c, [[-16, -130], [-7, -130], [-8, -125], [-15, -125]], '#00ffff');
                    poly(c, [[7, -130], [16, -130], [15, -125], [8, -125]], '#00ffff');

                    c.restore();
                }

                // BOSS GWD 5: COMMANDER ZILYANA (Saradomin Encampment)
                function drawCommanderZilyana(c, x, y, sc, t) {
                    const hover = Math.sin(t * 2.3 + 1.5) * 3.5;
                    const wing = Math.sin(t * 2.9) * 5;
                    c.save();
                    c.translate(x, y + hover);
                    c.scale(sc, sc);

                    const glow = c.createRadialGradient(0, -66, 8, 0, -66, 120);
                    glow.addColorStop(0, 'rgba(72, 178, 255, 0.28)');
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -66, 120, 0, Math.PI * 2);
                    c.fill();

                    // Anielskie skrzydla Icyene
                    poly(c, [[-22, -94], [-82, -132 + wing], [-66, -74 + wing * 0.5], [-26, -66]], '#e6f3ff', '#162c42', 1.4);
                    poly(c, [[22, -94], [82, -132 + wing], [66, -74 + wing * 0.5], [26, -66]], '#cce6ff', '#162c42', 1.4);

                    // Bialo-niebieska zbroja Saradomina
                    poly(c, [[-26, -96], [26, -96], [34, -22], [-34, -22]], '#f0f7ff', '#162c42', 1.5);
                    poly(c, [[-18, -90], [18, -90], [22, -36], [-22, -36]], '#2b7de0');
                    // Gwiazda Saradomina
                    poly(c, [[0, -82], [6, -68], [0, -54], [-6, -68]], '#ffd700');
                    poly(c, [[-12, -68], [12, -68], [0, -64]], '#ffd700');

                    // Saradomin Sword w prawej rece i tarcza w lewej
                    poly(c, [[-44, -92], [-48, -148], [-40, -148], [-38, -92]], '#99e6ff', '#0f2b45', 1.1);
                    poly(c, [[28, -86], [52, -86], [52, -56], [40, -42], [28, -56]], '#2b7de0', '#0f2b45', 1.3);
                    poly(c, [[40, -80], [44, -64], [40, -48], [36, -64]], '#ffd700');

                    // Glowa i zlote wlosy
                    poly(c, [[-16, -124], [16, -124], [18, -98], [-18, -98]], '#ffe0bd', '#162c42', 1.3);
                    poly(c, [[-19, -128], [19, -128], [22, -104], [16, -116], [-16, -116], [-22, -104]], '#ffd700', '#162c42', 1.1);

                    c.restore();
                }

                // BOSS: VERZIK VITUR — pajecza krolowa Theatre of Blood
                function drawVerzik(c, x, y, sc, t) {
                    const pulse = .72 + Math.sin(t*3.1)*.18;
                    const wing = Math.sin(t*2.2)*9;
                    c.save(); c.translate(x,y); c.scale(sc,sc);
                    const aura=c.createRadialGradient(0,-86,8,0,-86,145);
                    aura.addColorStop(0,`rgba(225,35,83,${.30*pulse})`); aura.addColorStop(1,'rgba(0,0,0,0)');
                    c.fillStyle=aura; c.beginPath(); c.arc(0,-86,145,0,Math.PI*2); c.fill();
                    poly(c,[[-70,8],[-35,3],[0,9],[38,3],[72,8],[54,18],[-54,18]],'rgba(0,0,0,.62)');
                    // pajecze konczyny
                    poly(c,[[-34,-70],[-62,-48],[-112,-20],[-106,-12],[-55,-35],[-20,-42]],'#4b1729','#160710',2);
                    poly(c,[[34,-70],[62,-48],[112,-20],[106,-12],[55,-35],[20,-42]],'#64182e','#160710',2);
                    poly(c,[[-42,-45],[-78,-25],[-94,16],[-84,18],[-60,-12],[-20,-24]],'#351321','#160710',2);
                    poly(c,[[42,-45],[78,-25],[94,16],[84,18],[60,-12],[20,-24]],'#4a1427','#160710',2);
                    // skrzydla nietoperza
                    poly(c,[[-30,-105],[-104,-155+wing],[-84,-89+wing*.4],[-44,-67]],'#5a1b37','#1a0710',1.5);
                    poly(c,[[-104,-155+wing],[-65,-120+wing*.5],[-84,-89+wing*.4]],'#a52c50');
                    poly(c,[[30,-105],[104,-155-wing],[84,-89-wing*.4],[44,-67]],'#3d1429','#1a0710',1.5);
                    poly(c,[[104,-155-wing],[65,-120-wing*.5],[84,-89-wing*.4]],'#8e2346');
                    // korpus i suknia
                    poly(c,[[-39,-108],[39,-108],[49,-42],[67,7],[-67,7],[-49,-42]],'#701d37','#1b0811',1.8);
                    poly(c,[[-36,-100],[0,-112],[0,-40],[-42,-38]],'#b83255','#35101e',1);
                    poly(c,[[0,-112],[36,-100],[42,-38],[0,-40]],'#4b152b','#1b0811',1);
                    // twarz i korona
                    poly(c,[[-25,-145],[25,-145],[31,-111],[0,-98],[-31,-111]],'#d6a5a0','#3d1821',1.4);
                    poly(c,[[-27,-144],[-42,-169],[-12,-153],[0,-178],[13,-153],[42,-169],[27,-144]],'#9c3150','#3b1020',1.2);
                    poly(c,[[-17,-130],[-5,-130],[-7,-124],[-16,-124]],'#ff3b77');
                    poly(c,[[5,-130],[17,-130],[16,-124],[7,-124]],'#ff3b77');
                    poly(c,[[-10,-111],[10,-111],[0,-103]],'#4b152b');
                    // swiecace czerwone serce
                    poly(c,[[-12,-78],[0,-91],[12,-78],[0,-60]],`rgba(255,54,102,${pulse})`,'#ff9bb5',.8);
                    c.restore();
                }

                // BOSS: WARDENS — kamienny straznik Tombs of Amascut
                function drawWardens(c, x, y, sc, t) {
                    const pulse=.68+Math.sin(t*2.7)*.25, rise=Math.sin(t*1.4)*2.5;
                    c.save(); c.translate(x,y); c.scale(sc,sc);
                    const aura=c.createRadialGradient(0,-78,8,0,-78,150);
                    aura.addColorStop(0,`rgba(239,174,79,${.24*pulse})`); aura.addColorStop(.55,'rgba(34,174,190,.08)'); aura.addColorStop(1,'rgba(0,0,0,0)');
                    c.fillStyle=aura; c.beginPath(); c.arc(0,-78,150,0,Math.PI*2); c.fill();
                    poly(c,[[-72,8],[-42,0],[42,0],[72,8],[52,19],[-52,19]],'rgba(0,0,0,.65)');
                    // nogi i masywne kamienne stopy
                    poly(c,[[-38,-40],[-8,-40],[-13,3],[-48,8],[-58,-2]],'#65513a','#21180f',1.7);
                    poly(c,[[8,-40],[38,-40],[58,-2],[48,8],[13,3]],'#493b2c','#21180f',1.7);
                    poly(c,[[-52,-3],[-16,-5],[-12,8],[-62,11]],'#a17c4d','#21180f',1);
                    poly(c,[[16,-5],[52,-3],[62,11],[12,8]],'#80613d','#21180f',1);
                    // tulow jak monumentalny posag
                    poly(c,[[-47,-112+rise],[47,-112+rise],[58,-42],[34,-25],[-34,-25],[-58,-42]],'#80613f','#21180f',2);
                    poly(c,[[-42,-105+rise],[0,-115+rise],[0,-37],[-35,-32]],'#b18b52','#342515',1);
                    poly(c,[[0,-115+rise],[42,-105+rise],[35,-32],[0,-37]],'#59452f','#21180f',1);
                    // naramienniki i ramiona
                    poly(c,[[-49,-102+rise],[-78,-91],[-87,-38],[-64,-29],[-43,-67]],'#8c6b43','#241a10',1.5);
                    poly(c,[[49,-102+rise],[78,-91],[87,-38],[64,-29],[43,-67]],'#6b5338','#241a10',1.5);
                    poly(c,[[-82,-43],[-91,-25],[-70,-17],[-60,-33]],'#c19a5c','#3b2a17',1);
                    poly(c,[[82,-43],[91,-25],[70,-17],[60,-33]],'#967447','#3b2a17',1);
                    // faraonski helm i korona
                    poly(c,[[-37,-150+rise],[37,-150+rise],[48,-112+rise],[0,-96+rise],[-48,-112+rise]],'#b38b4e','#2b1c0d',1.7);
                    poly(c,[[-37,-148+rise],[-61,-126+rise],[-48,-105+rise],[-27,-111+rise]],'#d2ad69','#4a3218',1);
                    poly(c,[[37,-148+rise],[61,-126+rise],[48,-105+rise],[27,-111+rise]],'#81633d','#2b1c0d',1);
                    poly(c,[[0,-171+rise],[13,-146+rise],[0,-133+rise],[-13,-146+rise]],'#e3bd70','#4a3218',1);
                    // twarz i oczy
                    poly(c,[[-25,-139+rise],[25,-139+rise],[20,-111+rise],[0,-102+rise],[-20,-111+rise]],'#d2ae70','#4a3218',1.2);
                    poly(c,[[-19,-128+rise],[-5,-128+rise],[-7,-121+rise],[-18,-121+rise]],`rgba(63,246,255,${pulse})`);
                    poly(c,[[5,-128+rise],[19,-128+rise],[18,-121+rise],[7,-121+rise]],`rgba(63,246,255,${pulse})`);
                    // rdzen pradawnej energii
                    poly(c,[[-17,-83+rise],[0,-101+rise],[17,-83+rise],[0,-57+rise]],'#163c4c','#63efff',1.2);
                    poly(c,[[-7,-82+rise],[0,-92+rise],[7,-82+rise],[0,-68+rise]],`rgba(111,255,246,${pulse})`);
                    c.restore();
                }

                // BOSS 2: VORKATH (Lodowy smok z Ungael)
                function drawVorkath(c, x, y, sc, t) {
                    const breath = Math.sin(t * 1.9 + 1) * 3.5;
                    const wingFlap = Math.sin(t * 2.5) * 6;
                    const frost = 0.72 + Math.cos(t * 3.6) * 0.28;
                    c.save();
                    c.translate(x, y);
                    c.scale(sc, sc);

                    // Lodowa poswiata
                    const glow = c.createRadialGradient(0, -70, 10, 0, -70, 140);
                    glow.addColorStop(0, `rgba(0, 216, 255, ${0.28 * frost})`);
                    glow.addColorStop(0.6, 'rgba(31, 107, 153, 0.10)');
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -70, 140, 0, Math.PI * 2);
                    c.fill();

                    poly(c, [[-68, 6], [68, 6], [80, 16], [-80, 16]], 'rgba(0,0,0,0.68)');

                    // Rozpostarte skrzydla
                    poly(c, [[-38, -96 + breath], [-102, -142 + wingFlap], [-84, -84 + wingFlap * 0.5], [-46, -72 + breath]], '#1e4e7d', '#091929', 1.4);
                    poly(c, [[-102, -142 + wingFlap], [-74, -114 + wingFlap * 0.6], [-84, -84 + wingFlap * 0.5]], '#3b82c4');
                    poly(c, [[38, -96 + breath], [102, -142 + wingFlap], [84, -84 + wingFlap * 0.5], [46, -72 + breath]], '#183f66', '#091929', 1.4);
                    poly(c, [[102, -142 + wingFlap], [74, -114 + wingFlap * 0.6], [84, -84 + wingFlap * 0.5]], '#2e6da8');

                    // Smocze lapy
                    poly(c, [[-38, -44], [-18, -44], [-24, 2], [-48, 2]], '#2b6cb0', '#091929', 1.3);
                    poly(c, [[18, -44], [38, -44], [48, 2], [24, 2]], '#21548a', '#091929', 1.3);

                    // Tulow + jasnoniebieskie luski piersiowe
                    poly(c, [[-44, -106 + breath], [44, -106 + breath], [36, -40], [-36, -40]], '#2c6fb5', '#091929', 1.6);
                    poly(c, [[-24, -98 + breath], [24, -98 + breath], [18, -48], [-18, -48]], '#85c7f7', '#1a4973', 1);

                    // Szyja i glowa z bialymi rogami
                    poly(c, [[-22, -136 + breath], [22, -136 + breath], [28, -104 + breath], [-28, -104 + breath]], '#3182ce', '#091929', 1.4);
                    poly(c, [[-30, -158 + breath], [30, -158 + breath], [36, -128 + breath], [-36, -128 + breath]], '#3b8ed9', '#091929', 1.5);
                    poly(c, [[-26, -158 + breath], [-42, -176 + breath], [-16, -158 + breath]], '#e6f0fa', '#091929', 1.1);
                    poly(c, [[26, -158 + breath], [42, -176 + breath], [16, -158 + breath]], '#cbd9e6', '#091929', 1.1);
                    poly(c, [[-22, -147 + breath], [-8, -147 + breath], [-10, -141 + breath], [-20, -141 + breath]], '#00ffff');
                    poly(c, [[8, -147 + breath], [22, -147 + breath], [20, -141 + breath], [10, -141 + breath]], '#00ffff');

                    c.restore();
                }

                // BOSS 3: GREAT OLM — pradawny smok Chambers of Xeric
                function drawGreatOlm(c, x, y, sc, t) {
                    const sway=Math.sin(t*1.25)*3, pulse=.72+Math.sin(t*2.8)*.22;
                    c.save(); c.translate(x,y); c.scale(sc,sc);
                    const glow=c.createRadialGradient(0,-80,8,0,-80,155);
                    glow.addColorStop(0,`rgba(62,255,166,${.27*pulse})`); glow.addColorStop(1,'rgba(0,0,0,0)');
                    c.fillStyle=glow; c.beginPath(); c.arc(0,-80,155,0,Math.PI*2); c.fill();
                    poly(c,[[-94,9],[-55,0],[50,0],[94,9],[70,20],[-70,20]],'rgba(0,0,0,.68)');
                    // rozlozyste smocze lapy i pazury
                    poly(c,[[-60,-56],[-35,-53],[-50,3],[-77,8]],'#aebdb6','#17251e',1.6);
                    poly(c,[[35,-53],[60,-56],[77,8],[50,3]],'#849c90','#17251e',1.6);
                    poly(c,[[-75,3],[-49,0],[-46,12],[-84,14]],'#e5eee8','#263b30',1);
                    poly(c,[[49,0],[75,3],[84,14],[46,12]],'#b9c9c0','#263b30',1);
                    // dlugi, masywny korpus
                    poly(c,[[-66,-100+sway],[-32,-126+sway],[38,-122+sway],[75,-84+sway],[61,-38],[28,-20],[-47,-25],[-75,-57]],'#d9e5de','#1a3025',1.8);
                    poly(c,[[-66,-100+sway],[-32,-126+sway],[-5,-66],[-47,-25],[-75,-57]],'#f5faf6','#294236',1);
                    poly(c,[[-32,-126+sway],[38,-122+sway],[61,-84+sway],[-5,-66]],'#b5c9bf','#294236',1);
                    poly(c,[[-5,-66],[61,-84+sway],[75,-38],[28,-20]],'#82998d','#1a3025',1);
                    // grzbietowe krysztaly
                    for(let i=0;i<5;i++){const xx=-35+i*18; poly(c,[[xx,-112+sway],[xx+8,-137-(i%2)*9+sway],[xx+17,-111+sway]],i%2?'#5affad':'#28c982','#0b5637',.9);}
                    // wielka smocza glowa i rogi
                    poly(c,[[-35,-147+sway],[24,-151+sway],[53,-126+sway],[42,-99+sway],[-12,-91+sway],[-45,-112+sway]],'#edf5f0','#233c30',1.7);
                    poly(c,[[-30,-145+sway],[-62,-176+sway],[-17,-155+sway]],'#45e99a','#0d5435',1.2);
                    poly(c,[[12,-149+sway],[43,-181+sway],[32,-145+sway]],'#2fcf83','#0d5435',1.2);
                    poly(c,[[18,-130+sway],[36,-128+sway],[32,-120+sway],[17,-122+sway]],`rgba(0,255,111,${pulse})`);
                    poly(c,[[-7,-107+sway],[17,-103+sway],[7,-96+sway],[-9,-99+sway]],'#526b5e');
                    // kryształowy blask na skroni
                    poly(c,[[47,-91+sway],[58,-111+sway],[67,-91+sway],[57,-73+sway]],'#43ffad','#0b5637',1);
                    c.restore();
                }

                // BOSS 5: ZULRAH (Waz morski / kobra z bagien Zul-Andra)
                function drawZulrah(c, x, y, sc, t) {
                    const slither = Math.sin(t * 2.2) * 5;
                    const bob = Math.cos(t * 2.5) * 3.5;
                    const venom = 0.72 + Math.sin(t * 3.8) * 0.28;
                    c.save();
                    c.translate(x, y);
                    c.scale(sc, sc);

                    // Toksyczna aura bagna i plusk wody
                    const glow = c.createRadialGradient(0, -68, 8, 0, -68, 125);
                    glow.addColorStop(0, `rgba(0, 235, 145, ${0.26 * venom})`);
                    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    c.fillStyle = glow;
                    c.beginPath();
                    c.arc(0, -68, 125, 0, Math.PI * 2);
                    c.fill();

                    // Kregi na wodzie u podstawy weza
                    c.strokeStyle = 'rgba(72, 235, 178, 0.42)';
                    c.lineWidth = 2;
                    c.beginPath();
                    c.ellipse(-4, 6, 62 + slither * 0.6, 10, 0, 0, Math.PI * 2);
                    c.stroke();

                    // Ogon weza wynurzajacy sie z bagna po prawej
                    poly(c, [[34, 6], [56, -42 - bob * 0.6], [74, -68 - bob], [66, -34], [52, 6]], '#136e53', '#05241b', 1.4);
                    poly(c, [[56, -42 - bob * 0.6], [74, -68 - bob], [62, -46]], '#2ec497');

                    // Wygięte w ksztalt litery "S" wezowe cialo z luskami
                    poly(c, [[-34, 8], [-54, -28 + bob * 0.4], [-38, -68 + bob * 0.6], [-8, -62 + bob * 0.6], [-18, -22 + bob * 0.3], [4, 8]], '#147a5c', '#05241b', 1.5);
                    // Jasny brzuch weza w poprzeczne segmenty
                    poly(c, [[-26, 4], [-42, -26 + bob * 0.4], [-30, -56 + bob * 0.6], [-20, -52 + bob * 0.6], [-30, -24 + bob * 0.3], [-14, 4]], '#47cfa4');
                    // Grzbietowe kolce / pletwy wezowe
                    poly(c, [[-54, -28 + bob * 0.4], [-68, -36 + bob * 0.4], [-50, -44 + bob * 0.5]], '#ffd166', '#05241b', 0.9);
                    poly(c, [[-44, -56 + bob * 0.6], [-60, -66 + bob * 0.6], [-38, -68 + bob * 0.6]], '#ffd166', '#05241b', 0.9);

                    // Wygieta szyja kobry
                    poly(c, [[-36, -66 + bob * 0.6], [-22, -108 + bob + slither * 0.4], [14, -106 + bob + slither * 0.4], [2, -62 + bob * 0.6]], '#188c6a', '#05241b', 1.5);

                    // Szeroki kolnierz / kaptur kobry (charakterystyczna grzywa Zulraha)
                    poly(c, [[-42 + slither * 0.5, -128 + bob], [-24 + slither * 0.4, -152 + bob], [22 + slither * 0.4, -150 + bob], [38 + slither * 0.5, -124 + bob], [26 + slither * 0.4, -98 + bob], [-28 + slither * 0.4, -100 + bob]], '#11634b', '#05241b', 1.6);
                    poly(c, [[-32 + slither * 0.5, -124 + bob], [-18 + slither * 0.4, -142 + bob], [16 + slither * 0.4, -140 + bob], [28 + slither * 0.5, -120 + bob], [18 + slither * 0.4, -104 + bob], [-20 + slither * 0.4, -106 + bob]], '#26b388');
                    // Zlote kolce na kapturze
                    poly(c, [[-36 + slither * 0.5, -134 + bob], [-52 + slither * 0.6, -146 + bob], [-28 + slither * 0.4, -146 + bob]], '#ffcf56', '#05241b', 1);
                    poly(c, [[34 + slither * 0.5, -132 + bob], [50 + slither * 0.6, -144 + bob], [26 + slither * 0.4, -144 + bob]], '#ffcf56', '#05241b', 1);

                    // Wydluzony wezowy pysk kobry
                    poly(c, [[-16 + slither * 0.6, -138 + bob], [24 + slither * 0.6, -136 + bob], [34 + slither * 0.7, -120 + bob], [-14 + slither * 0.6, -116 + bob]], '#1fa37b', '#05241b', 1.5);
                    poly(c, [[-10 + slither * 0.6, -134 + bob], [20 + slither * 0.6, -132 + bob], [26 + slither * 0.7, -122 + bob], [-8 + slither * 0.6, -120 + bob]], '#52e0b4');

                    // Gadzina zrenica / zolte oczy
                    poly(c, [[4 + slither * 0.65, -130 + bob], [15 + slither * 0.65, -129 + bob], [13 + slither * 0.65, -124 + bob], [3 + slither * 0.65, -125 + bob]], '#ffff00');

                    // Ostre biale kly jadowe
                    poly(c, [[10 + slither * 0.7, -118 + bob], [13 + slither * 0.7, -105 + bob], [16 + slither * 0.7, -118 + bob]], '#ffffff', '#05241b', 0.8);
                    poly(c, [[22 + slither * 0.7, -118 + bob], [25 + slither * 0.7, -106 + bob], [28 + slither * 0.7, -118 + bob]], '#ffffff', '#05241b', 0.8);

                    // Rozdwojony czerwony jezyk weza
                    const tongueOut = 6 + Math.sin(t * 6.5) * 4;
                    c.strokeStyle = '#ff3b5c';
                    c.lineWidth = 2;
                    c.beginPath();
                    c.moveTo(28 + slither * 0.7, -116 + bob);
                    c.lineTo(34 + slither * 0.7 + tongueOut, -110 + bob);
                    c.lineTo(40 + slither * 0.7 + tongueOut, -113 + bob);
                    c.moveTo(34 + slither * 0.7 + tongueOut, -110 + bob);
                    c.lineTo(39 + slither * 0.7 + tongueOut, -106 + bob);
                    c.stroke();

                    c.restore();
                }

                // Dynamiczne drobiny energii unoszace sie nad biomami
                const embers = Array.from({ length: 44 }, () => ({
                    rx: Math.random(),
                    y: 0.45 + Math.random() * 0.50,
                    vy: 0.0007 + Math.random() * 0.0012,
                    size: 1.5 + Math.random() * 2.0,
                    phase: Math.random() * Math.PI * 2
                }));

                function resize() {
                    dpr = Math.min(window.devicePixelRatio || 1, 2);
                    width = window.innerWidth;
                    height = window.innerHeight;
                    canvas.width = Math.floor(width * dpr);
                    canvas.height = Math.floor(height * dpr);
                    rebuildStaticScene();
                }

                window.addEventListener('resize', resize);
                resize();

                function renderFrame(nowMs) {
                    const t = nowMs * 0.001;

                    // 1. Renderowanie 5 biomow i 5 bossow God Wars Dungeon w samym <header>
                    if (headerCtx && headerStaticLayer) {
                        headerCtx.save();
                        headerCtx.scale(dpr, dpr);
                        headerCtx.clearRect(0, 0, headerW, headerH);
                        headerCtx.drawImage(headerStaticLayer, 0, 0, headerW, headerH);

                        if (headerW >= 1120) {
                            drawGeneralGraardor(headerCtx, headerW * 0.055, headerH * 0.19, 0.50, t);
                            drawKrilTsutsaroth(headerCtx, headerW * 0.25, headerH * 0.22, 0.50, t);
                            drawNex(headerCtx, headerW * 0.50, 74, 0.46, t);
                            drawKreeArra(headerCtx, headerW * 0.755, headerH * 0.22, 0.50, t);
                            drawCommanderZilyana(headerCtx, headerW * 0.945, headerH * 0.21, 0.50, t);
                        }
                        headerCtx.restore();
                    }

                    // 2. Renderowanie glownego tla strony (5 biomow + 5 bossow: Olm, Zulrah, Verzik, Vorkath, Wardens)
                    ctx.save();
                    ctx.scale(dpr, dpr);
                    ctx.clearRect(0, 0, width, height);

                    if (staticLayer) {
                        ctx.drawImage(staticLayer, 0, 0, width, height);
                    }

                    if (width >= 900) {
                        const fit = Math.min(1, width / 1440, height / 820);
                        const scale = Math.max(0.56, 0.84 * fit);
                        const baseY = height * 0.91;
                        const xs = [0.105, 0.30, 0.50, 0.70, 0.895].map(v => width * v);

                        drawGreatOlm(ctx, xs[0], baseY, scale, t);
                        drawZulrah(ctx, xs[1], baseY, scale * 1.04, t);
                        drawVerzik(ctx, xs[2], baseY, scale * 1.02, t);
                        drawVorkath(ctx, xs[3], baseY, scale * 1.03, t);
                        drawWardens(ctx, xs[4], baseY, scale, t);

                        for (let i = 0; i < embers.length; i++) {
                            const e = embers[i];
                            e.y -= e.vy;
                            if (e.y < 0.34) {
                                e.y = 0.95;
                                e.rx = Math.random();
                            }
                            const px = width * (0.04 + e.rx * 0.92) + Math.sin(t * 1.8 + e.phase) * 8;
                            ctx.fillStyle = i % 3 === 0 ? 'rgba(108,255,197,.40)' : (i % 3 === 1 ? 'rgba(255,91,129,.28)' : 'rgba(174,226,255,.36)');
                            ctx.fillRect(px, e.y * height, e.size, e.size);
                        }
                    }
                    ctx.restore();
                    requestAnimationFrame(renderFrame);
                }

                requestAnimationFrame(renderFrame);
            }

            return { init: initWorldBg };
        })());

        // =========================================================================
        // IZOLOWANY MODUL GRAND EXCHANGE LIVE WIDGETS
        // =========================================================================
        const OSRS_GE = Object.freeze((() => {
            function formatGpCompact(num) {
                if (typeof num !== 'number' || isNaN(num)) return '?';
                if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(2) + 'B';
                if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + 'M';
                if (num >= 10_000) return Math.round(num / 1_000) + 'K';
                return num.toLocaleString('en-US');
            }

            async function fetchGeItemPrices() {
                const headerScope = document.querySelector('header .osrs-ge-row');
                if (!headerScope) return;
                const itemIds = ['20997', '22486', '27277', '34717'];
                try {
                    const res = await OSRS_CORE.fetchWithTimeout('https://prices.runescape.wiki/api/v1/osrs/latest', {
                        headers: { 'User-Agent': 'PortalOSRS-LivePrices' }
                    }, 8000);
                    if (!res.ok) throw new Error('GE API HTTP ' + res.status);
                    const json = await res.json();
                    const data = json.data || {};

                    itemIds.forEach(id => {
                        const entry = data[id];
                        const stackEl = headerScope.querySelector(`#stack-${id}`);
                        const highEl = headerScope.querySelector(`#high-${id}`);
                        const lowEl = headerScope.querySelector(`#low-${id}`);
                        if (!entry || !highEl || !lowEl) return;

                        const high = entry.high || entry.low || 0;
                        const low = entry.low || entry.high || 0;
                        if (stackEl) stackEl.textContent = formatGpCompact(high);
                        highEl.textContent = high ? `${high.toLocaleString('en-US')} gp` : 'Brak danych';
                        lowEl.textContent = low ? `Low: ${low.toLocaleString('en-US')} gp` : 'OSRS Wiki';
                    });
                } catch (err) {
                    itemIds.forEach(id => {
                        const highEl = headerScope.querySelector(`#high-${id}`);
                        const lowEl = headerScope.querySelector(`#low-${id}`);
                        if (highEl && highEl.textContent === 'Ladowanie...') {
                            highEl.textContent = 'GE Wiki';
                            if (lowEl) lowEl.textContent = 'Kliknij po cene';
                        }
                    });
                }
            }

            return { init: fetchGeItemPrices };
        })());

        // =========================================================================
        // WISE OLD MAN LEADERBOARD (GRUPA #14406 - WEEKLY XP TOP 3)
        // =========================================================================
        const OSRS_WOM_LEADERBOARD = Object.freeze((() => {
            const WOM_GROUP_ID = '14406';
            const WOM_PAGE_URL = `https://wiseoldman.net/groups/${WOM_GROUP_ID}/gained`;
            const WOM_API_URL = `https://api.wiseoldman.net/v2/groups/${WOM_GROUP_ID}/gained?period=week&metric=overall&limit=3`;

            function formatXpCompact(xp) {
                const n = Number(xp);
                if (isNaN(n)) return String(xp || '0 XP');
                if (n >= 1_000_000) return '+' + (n / 1_000_000).toFixed(2) + 'M XP';
                if (n >= 1_000) return '+' + Math.round(n / 1_000).toLocaleString('en-US') + 'K XP';
                return '+' + n.toLocaleString('en-US') + ' XP';
            }

            function renderTop3(entries) {
                const rowScope = document.getElementById('osrsWomRow');
                if (!rowScope) return;
                for (let i = 0; i < 3; i++) {
                    const nameEl = rowScope.querySelector(`#wom-name-${i}`);
                    const xpEl = rowScope.querySelector(`#wom-xp-${i}`);
                    const item = entries[i];
                    if (!nameEl || !xpEl) continue;
                    if (item && item.name) {
                        nameEl.textContent = OSRS_CORE.stripPolishDiacritics(item.name);
                        xpEl.textContent = item.xpLabel || formatXpCompact(item.gained);
                    } else {
                        nameEl.textContent = `Pozycja #${i + 1}`;
                        xpEl.textContent = 'Zobacz na WOM';
                    }
                }
            }

            function parseHtmlFallback(htmlText) {
                const doc = new DOMParser().parseFromString(htmlText, 'text/html');
                const rows = Array.from(doc.querySelectorAll('table tbody tr'));
                const parsed = [];
                for (const tr of rows) {
                    const cells = Array.from(tr.querySelectorAll('td')).map(td => td.textContent.replace(/\s+/g, ' ').trim());
                    if (cells.length >= 3) {
                        const playerName = cells[1].replace(/^#\d+\s*/, '').trim();
                        const xpText = cells.find(c => /^\+?[\d,.]+\s*[kmb]?$/i.test(c) && c !== cells[0]) || cells[2];
                        if (playerName) {
                            parsed.push({ name: playerName, xpLabel: xpText.includes('XP') ? xpText : `${xpText} XP` });
                        }
                    }
                    if (parsed.length >= 3) break;
                }
                return parsed;
            }

            async function loadLeaderboard() {
                const endpoints = [
                    WOM_API_URL,
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(WOM_API_URL)}`,
                    `https://corsproxy.io/?${encodeURIComponent(WOM_API_URL)}`
                ];

                for (const url of endpoints) {
                    try {
                        const res = await OSRS_CORE.fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7500);
                        if (!res.ok) continue;
                        const data = await res.json();
                        if (Array.isArray(data) && data.length > 0) {
                            const mapped = data.slice(0, 3).map(entry => ({
                                name: entry?.player?.displayName || entry?.player?.username || 'Gracz',
                                gained: entry?.data?.gained ?? entry?.gained ?? 0
                            }));
                            renderTop3(mapped);
                            return;
                        }
                    } catch (e) {}
                }

                try {
                    const proxyHtmlUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(WOM_PAGE_URL)}`;
                    const res = await OSRS_CORE.fetchWithTimeout(proxyHtmlUrl, {}, 8000);
                    if (res.ok) {
                        const html = await res.text();
                        const parsed = parseHtmlFallback(html);
                        if (parsed.length > 0) {
                            renderTop3(parsed);
                            return;
                        }
                    }
                } catch (e) {}

                renderTop3([]);
            }

            return { init: loadLeaderboard };
        })());

        // =========================================================================
        // MONUMENTALNE POCHODNIE / KOKSOWNIKI OSRS LOGIN SCREEN (CANVAS HD)
        // =========================================================================
        const OSRS_BRAZIERS = Object.freeze((() => {
            const THEMES = [
                {
                    name: 'Ogien Igrzysk (Klasyczny OSRS)',
                    auraInner: 'rgba(255, 200, 65, 0.65)',
                    auraMid: 'rgba(255, 95, 12, 0.28)',
                    coalGlow: '#ff6e00',
                    outer: [235, 58, 8],
                    mid: [255, 162, 24],
                    core: [255, 248, 175],
                    spark: '#ffd866'
                },
                {
                    name: 'Szmaragdowy Ogien (Jak na wzorze)',
                    auraInner: 'rgba(65, 255, 130, 0.62)',
                    auraMid: 'rgba(10, 195, 85, 0.26)',
                    coalGlow: '#18e068',
                    outer: [12, 165, 68],
                    mid: [65, 240, 118],
                    core: [215, 255, 225],
                    spark: '#7affaa'
                },
                {
                    name: 'Blekitny Ogien Saradomina',
                    auraInner: 'rgba(80, 210, 255, 0.62)',
                    auraMid: 'rgba(25, 125, 245, 0.26)',
                    coalGlow: '#29a3ff',
                    outer: [22, 110, 225],
                    mid: [75, 200, 255],
                    core: [225, 248, 255],
                    spark: '#99e6ff'
                }
            ];

            let themeIndex = 0;

            function cycleTheme() {
                themeIndex = (themeIndex + 1) % THEMES.length;
                OSRS_CORE.showToast(`Plomien klanu: ${THEMES[themeIndex].name}`);
            }

            function createBrazierInstance(canvas, seedOffset) {
                const ctx = canvas.getContext('2d');
                if (!ctx) return null;

                const W = canvas.width;
                const H = canvas.height;
                const cx = W * 0.5;
                const bowlTopY = H * 0.48;
                const bowlBottomY = H * 0.665;

                // Wolniejszy, dostojny ruch gestego ognia olimpijskiego / igrzysk
                const particles = Array.from({ length: 54 }, (_, i) => ({
                    x: cx + (Math.random() - 0.5) * 102,
                    y: bowlTopY - Math.random() * 165,
                    vx: (Math.random() - 0.5) * 0.42,
                    vy: -(0.85 + Math.random() * 1.15),
                    size: 14 + Math.random() * 24,
                    life: Math.random(),
                    decay: 0.0055 + Math.random() * 0.0055,
                    wobble: i * 0.7 + seedOffset
                }));

                const sparks = Array.from({ length: 22 }, (_, i) => ({
                    x: cx + (Math.random() - 0.5) * 90,
                    y: bowlTopY - Math.random() * 180,
                    vx: (Math.random() - 0.5) * 0.7,
                    vy: -(1.0 + Math.random() * 1.3),
                    r: 2.0 + Math.random() * 2.8,
                    life: Math.random(),
                    decay: 0.005 + Math.random() * 0.006,
                    phase: i * 1.1 + seedOffset
                }));

                function drawOrnateStand(theme) {
                    const shaftTop = bowlBottomY - 6;
                    const shaftBottom = H - 10;
                    const shaftW = 36;

                    // 1. Masywna, kuta kolumna / trzon ze stali i zloceniami
                    const shaftGrad = ctx.createLinearGradient(cx - shaftW * 0.5, 0, cx + shaftW * 0.5, 0);
                    shaftGrad.addColorStop(0, '#2c2e33');
                    shaftGrad.addColorStop(0.25, '#a8aeb5');
                    shaftGrad.addColorStop(0.5, '#e2e7ed');
                    shaftGrad.addColorStop(0.75, '#737880');
                    shaftGrad.addColorStop(1, '#1d1f22');

                    ctx.fillStyle = shaftGrad;
                    ctx.strokeStyle = '#0d0e10';
                    ctx.lineWidth = 2.6;
                    ctx.beginPath();
                    ctx.rect(cx - shaftW * 0.5, shaftTop, shaftW, shaftBottom - shaftTop);
                    ctx.fill();
                    ctx.stroke();

                    // Spiralny splot rycerski na kolumnie
                    for (let y = shaftTop + 18; y < shaftBottom - 8; y += 11) {
                        ctx.strokeStyle = 'rgba(20, 22, 25, 0.85)';
                        ctx.lineWidth = 2.8;
                        ctx.beginPath();
                        ctx.moveTo(cx - shaftW * 0.48, y);
                        ctx.bezierCurveTo(cx - 6, y + 6, cx + 6, y + 6, cx + shaftW * 0.48, y + 10);
                        ctx.stroke();

                        ctx.strokeStyle = 'rgba(245, 248, 252, 0.5)';
                        ctx.lineWidth = 1.6;
                        ctx.beginPath();
                        ctx.moveTo(cx - shaftW * 0.44, y + 3);
                        ctx.lineTo(cx + shaftW * 0.44, y + 11);
                        ctx.stroke();
                    }

                    // Zdobione zlote pierscienie wzmacniajace na trzonie
                    [shaftTop + 26, shaftBottom - 18].forEach(ry => {
                        const ringGrad = ctx.createLinearGradient(cx - 26, ry, cx + 26, ry);
                        ringGrad.addColorStop(0, '#593d08');
                        ringGrad.addColorStop(0.35, '#ffd966');
                        ringGrad.addColorStop(0.65, '#d49b1a');
                        ringGrad.addColorStop(1, '#422c04');
                        ctx.fillStyle = ringGrad;
                        ctx.strokeStyle = '#0d0e10';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.roundRect(cx - 24, ry - 5, 48, 10, 4);
                        ctx.fill();
                        ctx.stroke();
                    });

                    // Masywna glowica pod misa
                    const collarGrad = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
                    collarGrad.addColorStop(0, '#2e3034');
                    collarGrad.addColorStop(0.35, '#d2d7de');
                    collarGrad.addColorStop(0.7, '#6c7178');
                    collarGrad.addColorStop(1, '#1c1e21');
                    ctx.fillStyle = collarGrad;
                    ctx.beginPath();
                    ctx.ellipse(cx, shaftTop + 5, 30, 16, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#0d0e10';
                    ctx.lineWidth = 2.4;
                    ctx.stroke();

                    // 2. Monumentalna, szeroka misa koksownika
                    const bowlGrad = ctx.createLinearGradient(cx - 82, bowlTopY, cx + 82, bowlBottomY);
                    bowlGrad.addColorStop(0, '#4f5257');
                    bowlGrad.addColorStop(0.24, '#c4cad2');
                    bowlGrad.addColorStop(0.5, '#686c73');
                    bowlGrad.addColorStop(0.78, '#9aa0a8');
                    bowlGrad.addColorStop(1, '#232528');

                    ctx.fillStyle = bowlGrad;
                    ctx.strokeStyle = '#0d0e10';
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(cx - 80, bowlTopY);
                    ctx.bezierCurveTo(cx - 80, bowlBottomY - 6, cx - 34, bowlBottomY + 6, cx, bowlBottomY + 6);
                    ctx.bezierCurveTo(cx + 34, bowlBottomY + 6, cx + 80, bowlBottomY - 6, cx + 80, bowlTopY);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();

                    // Kute skrzydla / wsporniki po bokach
                    const drawWingBracket = (dir) => {
                        ctx.save();
                        ctx.beginPath();
                        ctx.moveTo(cx + dir * 20, shaftTop + 12);
                        ctx.bezierCurveTo(cx + dir * 36, shaftTop - 12, cx + dir * 70, bowlTopY + 34, cx + dir * 88, bowlTopY + 10);
                        ctx.lineTo(cx + dir * 80, bowlTopY + 2);
                        ctx.bezierCurveTo(cx + dir * 62, bowlTopY + 22, cx + dir * 34, shaftTop - 22, cx + dir * 16, shaftTop + 2);
                        ctx.closePath();
                        ctx.fillStyle = '#b9c0c8';
                        ctx.fill();
                        ctx.strokeStyle = '#0d0e10';
                        ctx.lineWidth = 2.2;
                        ctx.stroke();

                        // Rzezbiony medalion na koncu wspornika
                        ctx.beginPath();
                        ctx.arc(cx + dir * 85, bowlTopY + 10, 9.5, 0, Math.PI * 2);
                        ctx.fillStyle = '#e5b822';
                        ctx.fill();
                        ctx.stroke();
                        ctx.beginPath();
                        ctx.arc(cx + dir * 85, bowlTopY + 10, 4.5, 0, Math.PI * 2);
                        ctx.fillStyle = '#fff3b0';
                        ctx.fill();
                        ctx.restore();
                    };
                    drawWingBracket(-1);
                    drawWingBracket(1);

                    // Centralny klanowy herb / tarcza z diamentem na misie
                    ctx.fillStyle = '#d4dae2';
                    ctx.strokeStyle = '#0d0e10';
                    ctx.lineWidth = 2.2;
                    ctx.beginPath();
                    ctx.moveTo(cx - 16, bowlTopY + 14);
                    ctx.lineTo(cx + 16, bowlTopY + 14);
                    ctx.lineTo(cx + 14, bowlTopY + 36);
                    ctx.lineTo(cx, bowlTopY + 48);
                    ctx.lineTo(cx - 14, bowlTopY + 36);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();

                    // Zloty klejnot na tarczy
                    ctx.fillStyle = '#ffd700';
                    ctx.beginPath();
                    ctx.moveTo(cx, bowlTopY + 19);
                    ctx.lineTo(cx + 8, bowlTopY + 29);
                    ctx.lineTo(cx, bowlTopY + 40);
                    ctx.lineTo(cx - 8, bowlTopY + 29);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();

                    // Krawedz / korona misy z odbiciem plomieni
                    const rimGrad = ctx.createLinearGradient(cx - 84, bowlTopY - 6, cx + 84, bowlTopY + 6);
                    rimGrad.addColorStop(0, '#3d4045');
                    rimGrad.addColorStop(0.22, '#e6ebf0');
                    rimGrad.addColorStop(0.5, theme.coalGlow);
                    rimGrad.addColorStop(0.78, '#e6ebf0');
                    rimGrad.addColorStop(1, '#32353a');

                    ctx.fillStyle = rimGrad;
                    ctx.strokeStyle = '#0d0e10';
                    ctx.lineWidth = 2.4;
                    ctx.beginPath();
                    ctx.roundRect(cx - 84, bowlTopY - 7, 168, 13, 6);
                    ctx.fill();
                    ctx.stroke();

                    // Rozzarzone wegle nad krawedzia misy
                    ctx.fillStyle = theme.coalGlow;
                    ctx.beginPath();
                    ctx.ellipse(cx, bowlTopY - 6, 68, 10, 0, Math.PI, Math.PI * 2);
                    ctx.fill();
                }

                return function render(t) {
                    const theme = THEMES[themeIndex];
                    ctx.clearRect(0, 0, W, H);

                    // 1. Potezna poswiata plomienia igrzysk
                    const pulse = 0.92 + Math.sin(t * 2.8 + seedOffset) * 0.08;
                    const aura = ctx.createRadialGradient(cx, bowlTopY - 72, 12, cx, bowlTopY - 72, 152 * pulse);
                    aura.addColorStop(0, theme.auraInner);
                    aura.addColorStop(0.45, theme.auraMid);
                    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
                    ctx.fillStyle = aura;
                    ctx.beginPath();
                    ctx.arc(cx, bowlTopY - 72, 152 * pulse, 0, Math.PI * 2);
                    ctx.fill();

                    // 2. Monumentalny kuty stojak i misa
                    drawOrnateStand(theme);

                    // 3. Dostojny, wysoki ogien igrzysk (powolny, gesty, epicki)
                    ctx.save();
                    ctx.globalCompositeOperation = 'lighter';

                    for (let i = 0; i < particles.length; i++) {
                        const p = particles[i];
                        p.life += p.decay;
                        if (p.life >= 1) {
                            p.life = 0;
                            p.x = cx + (Math.random() - 0.5) * 106;
                            p.y = bowlTopY - 6;
                            p.vx = (Math.random() - 0.5) * 0.45;
                            p.vy = -(0.9 + Math.random() * 1.2);
                            p.size = 16 + Math.random() * 24;
                        }

                        const sway = Math.sin(t * 2.6 + p.wobble + p.life * 3.5) * 0.65;
                        const pullToCenter = (cx - p.x) * 0.015;
                        p.x += p.vx + sway + pullToCenter;
                        p.y += p.vy;

                        const radius = p.size * (1 - p.life * 0.64);
                        const alpha = Math.sin(p.life * Math.PI) * 0.74;
                        if (radius <= 0.5 || alpha <= 0.01) continue;

                        const rgb = p.life < 0.34 ? theme.core : (p.life < 0.7 ? theme.mid : theme.outer);
                        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
                        g.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`);
                        g.addColorStop(0.55, `rgba(${theme.mid[0]}, ${theme.mid[1]}, ${theme.mid[2]}, ${alpha * 0.55})`);
                        g.addColorStop(1, `rgba(${theme.outer[0]}, ${theme.outer[1]}, ${theme.outer[2]}, 0)`);

                        ctx.fillStyle = g;
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
                        ctx.fill();
                    }

                    // Wysokie, majestatyczne jezyki ognia w rdzeniu
                    for (let f = -2; f <= 2; f++) {
                        const fx = cx + f * 22;
                        const fh = (92 - Math.abs(f) * 13) + Math.sin(t * 4.2 + f * 1.7 + seedOffset) * 14;
                        const tipX = fx + Math.sin(t * 3.1 + f + seedOffset) * 11;
                        const tipY = bowlTopY - 8 - fh;

                        const tongueGrad = ctx.createLinearGradient(fx, bowlTopY - 6, tipX, tipY);
                        tongueGrad.addColorStop(0, `rgba(${theme.core[0]}, ${theme.core[1]}, ${theme.core[2]}, 0.88)`);
                        tongueGrad.addColorStop(0.6, `rgba(${theme.mid[0]}, ${theme.mid[1]}, ${theme.mid[2]}, 0.48)`);
                        tongueGrad.addColorStop(1, `rgba(${theme.outer[0]}, ${theme.outer[1]}, ${theme.outer[2]}, 0)`);

                        ctx.fillStyle = tongueGrad;
                        ctx.beginPath();
                        ctx.moveTo(fx - 15, bowlTopY - 6);
                        ctx.quadraticCurveTo(fx - 7, bowlTopY - fh * 0.55, tipX, tipY);
                        ctx.quadraticCurveTo(fx + 7, bowlTopY - fh * 0.55, fx + 15, bowlTopY - 6);
                        ctx.closePath();
                        ctx.fill();
                    }

                    // Iskry unoszace sie powoli nad pochodnia
                    for (let i = 0; i < sparks.length; i++) {
                        const s = sparks[i];
                        s.life += s.decay;
                        if (s.life >= 1) {
                            s.life = 0;
                            s.x = cx + (Math.random() - 0.5) * 96;
                            s.y = bowlTopY - 16;
                            s.vx = (Math.random() - 0.5) * 0.75;
                            s.vy = -(1.05 + Math.random() * 1.4);
                        }
                        s.x += s.vx + Math.sin(t * 2.8 + s.phase) * 0.55;
                        s.y += s.vy;

                        ctx.globalAlpha = (1 - s.life) * 0.95;
                        ctx.fillStyle = theme.spark;
                        ctx.beginPath();
                        ctx.arc(s.x, s.y, s.r * (1 - s.life * 0.35), 0, Math.PI * 2);
                        ctx.fill();
                    }

                    ctx.restore();
                };
            }

            function init() {
                const leftCanvas = document.getElementById('osrsBrazierLeft');
                const rightCanvas = document.getElementById('osrsBrazierRight');
                if (!leftCanvas || !rightCanvas || leftCanvas.dataset.brazierInit === '1') return;
                leftCanvas.dataset.brazierInit = '1';

                const renderLeft = createBrazierInstance(leftCanvas, 0.3);
                const renderRight = createBrazierInstance(rightCanvas, 2.7);
                if (!renderLeft || !renderRight) return;

                function loop(nowMs) {
                    const t = nowMs * 0.001;
                    renderLeft(t);
                    renderRight(t);
                    requestAnimationFrame(loop);
                }
                requestAnimationFrame(loop);
            }

            return { init, cycleTheme };
        })());

        // =========================================================================
        // IZOLOWANA INICJALIZACJA WSZYSTKICH MODULOW I ZAKLADEK
        // =========================================================================
        function initAllOsrsModules() {
            const chats = document.querySelectorAll('.osrs-chat-wrapper');
            if (chats.length > 1) {
                for (let i = 1; i < chats.length; i++) {
                    chats[i].remove();
                }
            }

            Object.entries(OSRS_TABS).forEach(([tabKey, tabModule]) => {
                try {
                    if (tabModule && typeof tabModule.init === 'function') {
                        Promise.resolve(tabModule.init()).catch(err => {
                            console.error(`Izolowany blad zakladki [${tabKey}]:`, err);
                        });
                    }
                } catch (err) {
                    console.error(`Blad inicjalizacji zakladki [${tabKey}]:`, err);
                }
            });

            [OSRS_WORLD_POLY_BG, OSRS_BRAZIERS, OSRS_SNOW, OSRS_AUTH_CHAT, OSRS_GE, OSRS_WOM_LEADERBOARD].forEach(mod => {
                try {
                    if (mod && typeof mod.init === 'function') {
                        Promise.resolve(mod.init()).catch(err => {
                            console.error('Izolowany blad modulu naglowka:', err);
                        });
                    }
                } catch (err) {
                    console.error('Blad inicjalizacji elementu glownego:', err);
                }
            });
        }

        if (document.readyState === 'loading') {
            window.addEventListener('DOMContentLoaded', initAllOsrsModules);
        } else {
            initAllOsrsModules();
        }
