/* ==========================================================================
 * CHAT COMMANDS — registry of slash commands.
 * Public: /pomoc. Administrator-only: /kufer [amount].
 * Permissions are checked in the UI for discoverability and again by Worker
 * for writes. Do not add a command here without implementing its action.
 * ========================================================================== */
(() => {
  'use strict';
  const formatGp = value => new Intl.NumberFormat('en-US').format(value) + ' GP';
  const commands = [
    {
      name: '/pomoc',
      insertText: '/pomoc',
      usage: '/pomoc',
      description: 'Lista dostepnych komend.',
      adminOnly: false,
      async execute({ notify }) {
        notify('Brak dodatkowych komend.');
      }
    },
    {
      name: '/ogloszenie1', insertText: '/ogloszenie1 ', usage: '/ogloszenie1 <tekst>',
      description: 'Ustaw dialog lowczyni z Twisted Bow.', adminOnly: true,
      async execute({ args, notify }) {
        const text = args.join(' ').trim();
        if (!text) throw new Error('Uzycie: /ogloszenie1 <tekst>.');
        const response = await fetch('/api/header-announcements', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slot: 'left', text }) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie ustawic dialogu.');
        notify('Zapisano dialog postaci 1: ' + result.text);
      }
    },
    {
      name: '/ogloszenie2', insertText: '/ogloszenie2 ', usage: '/ogloszenie2 <tekst>',
      description: 'Ustaw dialog wojownika Full Dragon.', adminOnly: true,
      async execute({ args, notify }) {
        const text = args.join(' ').trim();
        if (!text) throw new Error('Uzycie: /ogloszenie2 <tekst>.');
        const response = await fetch('/api/header-announcements', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slot: 'dragon', text }) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie ustawic dialogu.');
        notify('Zapisano dialog postaci 2: ' + result.text);
      }
    },
    {
      name: '/ogloszenie3', insertText: '/ogloszenie3 ', usage: '/ogloszenie3 <tekst>',
      description: 'Ustaw dialog rycerza Full Rune.', adminOnly: true,
      async execute({ args, notify }) {
        const text = args.join(' ').trim();
        if (!text) throw new Error('Uzycie: /ogloszenie3 <tekst>.');
        const response = await fetch('/api/header-announcements', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slot: 'rune', text }) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie ustawic dialogu.');
        notify('Zapisano dialog postaci 3: ' + result.text);
      }
    },
    {
      name: '/kufer',
      insertText: '/kufer ',
      usage: '/kufer <kwota>',
      description: 'Ustaw stan Clan Coffera w GP. Bez kwoty pokazuje obecny stan.',
      adminOnly: true,
      async execute({ args, notify }) {
        if (args.length > 1 || (args.length === 1 && !/^\d{1,16}$/.test(args[0]))) {
          throw new Error('Uzycie: /kufer <kwota>. Kwota musi byc nieujemna liczba calkowita.');
        }
        if (!args.length) {
          const response = await fetch('/api/clan-coffer', { credentials: 'same-origin', cache: 'no-store' });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || 'Nie udalo sie pobrac stanu kufra.');
          notify('Aktualny stan Clan Coffera: ' + formatGp(Number(result.amount || 0)) + '.');
          return;
        }
        const amount = args[0];
        const response = await fetch('/api/clan-coffer', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie zapisac stanu kufra.');
        notify('Ustawiono stan Clan Coffera na ' + formatGp(Number(result.amount)) + '.');
      }
    }
  ];

  window.OSRS_CHAT_COMMANDS = Object.freeze({
    suggestions(query, isAdmin) {
      const normalized = String(query || '').trim().toLowerCase();
      return commands.filter(command => (!command.adminOnly || isAdmin) &&
        (command.name.startsWith(normalized) || command.usage.toLowerCase().startsWith(normalized)));
    },
    async execute(raw, isAdmin, notify) {
      const parts = String(raw || '').trim().split(/\s+/);
      const name = (parts.shift() || '').toLowerCase();
      if (!name.startsWith('/')) return false;
      const command = commands.find(item => item.name === name);
      if (!command || (command.adminOnly && !isAdmin)) {
        throw new Error('Nieznana lub niedostepna komenda. Wpisz /pomoc.');
      }
      await command.execute({ args: parts, notify });
      return true;
    }
  });
})();
