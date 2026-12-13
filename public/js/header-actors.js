/* ==========================================================================
 * HEADER ACTORS — niezależna animacja postaci w nagłówku.
 *
 * Odpowiedzialność: cykliczna zmiana XP przy kliknięciu postaci.
 * DOM: #leftActorXp, #leftDragonXp, #rightRuneXp, #rightActorXp.
 * Publiczny kontrakt zgodności: window.cycleHeaderActor(side).
 * Zależności: wyłącznie DOM przeglądarki; brak zależności od OSRS_CORE/site.js.
 * Inicjalizacja: synchroniczna przy załadowaniu skryptu; markup nagłówka
 * znajduje się wcześniej w dokumencie.
 * ========================================================================== */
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
