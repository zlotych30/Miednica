/* ==========================================================================
 * CLAN COFFER — interaktywny skarbiec klanu.
 * Odpowiedzialnosc: pobranie wspolnej kwoty GP, animacja otwarcia skrzyni
 * DOM: #clanCoffer. Backend: GET /api/clan-coffer.
 * Zmiana kwoty odbywa sie komenda /kufer w publicznym czacie; Worker
 * ponownie sprawdza sesje administratora przy zapisie.
 * ========================================================================== */
(() => {
  'use strict';
  const root = document.getElementById('clanCoffer');
  if (!root || root.dataset.initialized === 'true') return;
  root.dataset.initialized = 'true';

  const trigger = root.querySelector('#clanCofferTrigger');
  const valueNode = root.querySelector('#clanCofferValue');
  let amount = 0, isAnimating = false, hideTimer = null;
  trigger.disabled = true;
  const formatGp = value => `${new Intl.NumberFormat('en-US').format(value)} GP`;

  async function loadCoffer() {
    try {
      const response = await fetch('/api/clan-coffer', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error('Nie udalo sie pobrac stanu skrzyni.');
      const data = await response.json();
      amount = Number.isSafeInteger(Number(data.amount)) && Number(data.amount) >= 0 ? Number(data.amount) : 0;
    } catch (error) {
      root.dataset.loadError = 'true';
      console.warn('[Clan Coffer] Nie udalo sie zaladowac kwoty GP.', error);
    } finally {
      trigger.disabled = false;
    }
  }

  trigger.addEventListener('click', () => {
    if (isAnimating) return;
    isAnimating = true;
    root.classList.add('is-opening');
    trigger.setAttribute('aria-expanded', 'true');
    valueNode.textContent = formatGp(amount);
    valueNode.hidden = false;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      valueNode.hidden = true;
      root.classList.remove('is-opening');
      trigger.setAttribute('aria-expanded', 'false');
      isAnimating = false;
    }, 3000);
  });

  loadCoffer();
})();
