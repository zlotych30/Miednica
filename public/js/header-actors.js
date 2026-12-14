/* HEADER ACTORS — persistent rotating overhead announcements in OSRS style. */
'use strict';
(() => {
  const actors = [
    { slot: 'left', bubble: 'leftActorSpeech', prefix: 'Ej, slyszales?' },
    { slot: 'dragon', bubble: 'leftDragonSpeech', prefix: 'Grazyna mowila, ze Stefan jej mowil, ze' },
    { slot: 'rune', bubble: 'rightRuneSpeech', prefix: 'Ptaszki cwierkaja, ze' }
  ];
  const state = { announcements: { left: '', dragon: '', rune: '' }, version: '', timer: null };
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łŁ]/g, c => c === 'Ł' ? 'L' : 'l');
  const durationFor = text => Math.min(11000, Math.max(5200, 3600 + text.length * 38));
  function hideAll() {
    actors.forEach(actor => { const el = document.getElementById(actor.bubble); if (el) { el.hidden = true; el.textContent = ''; } });
  }
  function show(actor) {
    const message = state.announcements[actor.slot];
    const el = document.getElementById(actor.bubble);
    if (!el || !message) return;
    el.textContent = actor.prefix + ' ' + message;
    el.hidden = false;
    el.classList.remove('is-speaking');
    void el.offsetWidth;
    el.classList.add('is-speaking');
  }
  function startSequence() {
    if (state.timer) window.clearTimeout(state.timer);
    hideAll();
    let index = 0;
    const speakNext = () => {
      while (index < actors.length && !state.announcements[actors[index].slot]) index++;
      if (index >= actors.length) { state.timer = window.setTimeout(startSequence, 2500); return; }
      const actor = actors[index++];
      show(actor);
      state.timer = window.setTimeout(() => {
        const el = document.getElementById(actor.bubble);
        if (el) { el.hidden = true; el.classList.remove('is-speaking'); }
        state.timer = window.setTimeout(speakNext, 1100);
      }, durationFor(actor.prefix + " " + state.announcements[actor.slot]));
    };
    speakNext();
  }
  async function loadAnnouncements() {
    try {
      const response = await fetch('/api/header-announcements', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) return;
      const result = await response.json();
      const next = result.announcements || {};
      const normalized = { left: normalize(next.left), dragon: normalize(next.dragon), rune: normalize(next.rune) };
      const version = JSON.stringify(normalized);
      if (version === state.version) return;
      state.version = version;
      state.announcements = normalized;
      startSequence();
    } catch (_) { /* Keep last successfully loaded announcements during brief network failures. */ }
  }
  window.cycleHeaderActor = () => {};
  loadAnnouncements();
  window.setInterval(loadAnnouncements, 12000);
})();
