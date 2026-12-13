/* ==========================================================================
 * CLAN COFFER — interaktywny skarbiec klanu.
 * Odpowiedzialnosc: pobranie wspolnej kwoty GP, animacja otwarcia skrzyni
 * i administracyjny zapis nowej wartosci.
 * DOM: #clanCoffer. Backend: GET/POST /api/clan-coffer.
 * Uprawnienia: pole edycji pokazywane tylko sesji administratora; backend
 * ponownie sprawdza sesje przed kazdym zapisem.
 * ========================================================================== */
(() => {
  'use strict';
  const root = document.getElementById('clanCoffer');
  if (!root || root.dataset.initialized === 'true') return;
  root.dataset.initialized = 'true';

  const trigger = root.querySelector('#clanCofferTrigger');
  const valueNode = root.querySelector('#clanCofferValue');
  const adminForm = root.querySelector('#clanCofferAdmin');
  const amountInput = root.querySelector('#clanCofferAmount');
  const saveButton = root.querySelector('#clanCofferSave');
  const adminStatus = root.querySelector('#clanCofferAdminStatus');
  let amount = 0, isAnimating = false, hideTimer = null;
  trigger.disabled = true;
  const formatGp = value => `${new Intl.NumberFormat('en-US').format(value)} GP`;

  async function loadCoffer() {
    try {
      const [cofferResponse, statusResponse] = await Promise.all([
        fetch('/api/clan-coffer', { cache: 'no-store', credentials: 'same-origin' }),
        fetch('/api/admin/status', { cache: 'no-store', credentials: 'same-origin' })
      ]);
      if (!cofferResponse.ok) throw new Error('Nie udalo sie pobrac stanu skrzyni.');
      const data = await cofferResponse.json();
      amount = Number.isSafeInteger(Number(data.amount)) && Number(data.amount) >= 0 ? Number(data.amount) : 0;
      if (statusResponse.ok) {
        const status = await statusResponse.json();
        if (status.isAdmin === true) {
          adminForm.hidden = false;
          amountInput.value = String(amount);
        }
      }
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

  adminForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveButton.disabled) return;
    const raw = amountInput.value.trim();
    if (!/^\d{1,16}$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
      adminStatus.textContent = 'Wpisz poprawna liczbe GP.';
      return;
    }
    saveButton.disabled = true;
    adminStatus.textContent = 'Zapisywanie...';
    try {
      const response = await fetch('/api/clan-coffer', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: raw })
      });
      const result = await response.json();
      if (!response.ok || result.success !== true) throw new Error(result.error || 'Blad zapisu.');
      amount = Number(result.amount);
      amountInput.value = String(amount);
      adminStatus.textContent = 'Zapisano.';
    } catch (error) {
      adminStatus.textContent = error.message || 'Nie udalo sie zapisac.';
    } finally { saveButton.disabled = false; }
  });
  loadCoffer();
})();
