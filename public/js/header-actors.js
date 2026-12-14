/* OSRS DUCK ANNOUNCEMENTS AND GLOBAL POSITION EDITOR. */
'use strict';
(() => {
  const root = document.getElementById('osrsWomDucks');
  if (!root) return;
  const ducks = [...root.querySelectorAll('[data-duck-slot]')];
  const state = { announcements: { left: '', dragon: '', rune: '' }, version: '', timer: null, editing: false, positions: null, drag: null };
  const slotMap = { '1': 'left', '2': 'dragon', '3': 'rune' };
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łŁ]/g, c => c === 'Ł' ? 'L' : 'l');
  const durationFor = value => Math.min(11000, Math.max(5200, 3600 + value.length * 38));
  const bySlot = slot => ducks.find(duck => duck.dataset.duckSlot === String(slot));
  function setPosition(duck, position) {
    duck.style.setProperty('--duck-x', position.x + '%');
    duck.style.setProperty('--duck-y', position.y + '%');
  }
  function defaultPositions() {
    const heading = document.getElementById('osrsWomHeading');
    const rect = heading ? heading.getBoundingClientRect() : { left: 0, top: innerHeight * .25, width: innerWidth };
    const fractions = [];
    ducks.forEach(() => {
      let fraction = .05 + Math.random() * .9;
      for (let attempt = 0; attempt < 30 && fractions.some(existing => Math.abs(existing - fraction) < .15); attempt++) fraction = .05 + Math.random() * .9;
      fractions.push(fraction);
    });
    const y = Math.max(3, Math.min(96, (rect.top + 3) / innerHeight * 100));
    ducks.forEach((duck, i) => {
      const x = Math.max(2, Math.min(98, (rect.left + rect.width * fractions[i]) / innerWidth * 100));
      setPosition(duck, { x, y });
      duck.style.setProperty('--duck-direction', Math.random() < .5 ? '-1' : '1');
    });
  }
  function applyPositions(positions) {
    if (!positions || !Array.isArray(positions)) return;
    positions.forEach(item => {
      const duck = bySlot(item.slot);
      if (duck && Number.isFinite(item.x) && Number.isFinite(item.y)) setPosition(duck, { x: item.x, y: item.y });
    });
    state.positions = positions;
  }
  async function loadPositions() {
    try {
      const response = await fetch('/api/header-duck-positions', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) return;
      const result = await response.json();
      if (result.positions?.length) applyPositions(result.positions);
      else defaultPositions();
    } catch (_) { defaultPositions(); }
  }
  function hideAll() {
    ducks.forEach(duck => { const bubble = duck.querySelector('.osrs-wom-duck-speech'); if (bubble) { bubble.hidden = true; bubble.textContent = ''; bubble.classList.remove('is-speaking'); } });
  }
  function show(duck) {
    const message = state.announcements[slotMap[duck.dataset.duckSlot]];
    const bubble = duck.querySelector('.osrs-wom-duck-speech');
    if (!bubble || !message) return;
    bubble.textContent = message; bubble.hidden = false; bubble.classList.remove('is-speaking'); void bubble.offsetWidth; bubble.classList.add('is-speaking');
  }
  function startSequence() {
    if (state.editing) return;
    if (state.timer) clearTimeout(state.timer);
    hideAll();
    let index = 0;
    const speakNext = () => {
      if (state.editing) return;
      while (index < ducks.length && !state.announcements[slotMap[ducks[index].dataset.duckSlot]]) index++;
      if (index >= ducks.length) { state.timer = setTimeout(startSequence, 2500); return; }
      const duck = ducks[index++], message = state.announcements[slotMap[duck.dataset.duckSlot]];
      show(duck);
      state.timer = setTimeout(() => {
        const bubble = duck.querySelector('.osrs-wom-duck-speech');
        if (bubble) { bubble.hidden = true; bubble.classList.remove('is-speaking'); }
        state.timer = setTimeout(speakNext, 1100);
      }, durationFor(message));
    };
    speakNext();
  }
  async function loadAnnouncements() {
    try {
      const response = await fetch('/api/header-announcements', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) return;
      const result = await response.json(), next = result.announcements || {};
      const normalized = { left: normalize(next.left), dragon: normalize(next.dragon), rune: normalize(next.rune) };
      const version = JSON.stringify(normalized);
      if (version === state.version) return;
      state.version = version; state.announcements = normalized; startSequence();
    } catch (_) {}
  }
  const toggle = document.getElementById('duckEditToggle');
  const dialog = document.getElementById('duckEditDialog');
  const form = document.getElementById('duckEditLoginForm');
  const password = document.getElementById('duckEditPassword');
  const loginError = document.getElementById('duckEditLoginError');
  const actions = document.getElementById('duckEditActions');
  const status = document.getElementById('duckEditStatus');
  function setEditing(enabled) {
    state.editing = enabled;
    root.classList.toggle('duck-edit-active', enabled);
    actions.hidden = !enabled;
    toggle.textContent = enabled ? 'Tryb edycji aktywny' : 'Tryb edycji';
    if (enabled) { if (state.timer) clearTimeout(state.timer); hideAll(); }
    else { startSequence(); fetch('/api/header-duck-edit', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {}); }
  }
  toggle?.addEventListener('click', () => {
    if (state.editing) { setEditing(false); return; }
    loginError.textContent = '';
    dialog.hidden = false;
    password.value = '';
    password.focus();
  });
  document.getElementById('duckEditCancel')?.addEventListener('click', () => { dialog.hidden = true; });
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    loginError.textContent = '';
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const response = await fetch('/api/header-duck-edit', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: password.value }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie zalogowac.');
      dialog.hidden = true;
      setEditing(true);
    } catch (error) { loginError.textContent = error.message; }
    finally { submit.disabled = false; }
  });
  function pointFromEvent(event) {
    const rect = root.getBoundingClientRect();
    return { x: Math.max(2, Math.min(98, (event.clientX - rect.left) / rect.width * 100)), y: Math.max(3, Math.min(96, (event.clientY - rect.top) / rect.height * 100)) };
  }
  ducks.forEach(duck => {
    duck.addEventListener('pointerdown', event => {
      if (!state.editing || event.button !== 0) return;
      event.preventDefault();
      state.drag = duck;
      duck.setPointerCapture?.(event.pointerId);
      duck.style.zIndex = '10';
      setPosition(duck, pointFromEvent(event));
    });
    duck.addEventListener('pointermove', event => {
      if (state.drag !== duck || !state.editing) return;
      setPosition(duck, pointFromEvent(event));
    });
    const finish = () => { if (state.drag === duck) { state.drag = null; duck.style.zIndex = ''; } };
    duck.addEventListener('pointerup', finish);
    duck.addEventListener('pointercancel', finish);
  });
  document.getElementById('duckEditSave')?.addEventListener('click', async () => {
    const positions = ducks.map(duck => {
      const style = getComputedStyle(duck);
      const x = parseFloat(style.getPropertyValue('--duck-x')) || 50;
      const y = parseFloat(style.getPropertyValue('--duck-y')) || 50;
      return { slot: Number(duck.dataset.duckSlot), x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
    });
    status.textContent = 'Zapisywanie...';
    try {
      const response = await fetch('/api/header-duck-positions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ positions }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie zapisac pozycji.');
      applyPositions(result.positions);
      status.textContent = 'Pozycje zapisane dla wszystkich.';
    } catch (error) { status.textContent = error.message; }
  });
  document.getElementById('duckEditExit')?.addEventListener('click', () => setEditing(false));
  loadPositions();
  loadAnnouncements();
  window.setInterval(loadAnnouncements, 12000);
})();
