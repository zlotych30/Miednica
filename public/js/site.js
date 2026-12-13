'use strict';

/* SITE CORE — wspólne narzędzia, rejestr OSRS_TABS, dane/tabele zakładek,
 * przełączanie paneli i efekty tła. Nie dodawaj tu logiki czatu, radia ani
 * popupów: te obszary mają własne moduły. Zależności: DOM strony i API /api/*.
 * Publiczne kontrakty: OSRS_CORE, OSRS_TABS, switchSideTab; część legacy API
 * jest wystawiona na window dla istniejących onclick w index.html.
 */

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
