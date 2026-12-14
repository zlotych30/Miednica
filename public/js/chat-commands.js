/* ==========================================================================
 * CHAT COMMANDS — registry of slash commands.
 * Public: /pomoc. Administrator-only: /kufer [amount], /ogloszenie <1|2|3> <text>.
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
      name: '/ogloszenie', insertText: '/ogloszenie ', usage: '/ogloszenie <1|2|3> <tekst>',
      description: 'Ustaw pelny dialog jednej z trzech postaci.', adminOnly: true,
      async execute({ args, notify }) {
        const slotNumber = args.shift();
        const slots = { '1': 'left', '2': 'dragon', '3': 'rune' };
        const slot = slots[slotNumber];
        const text = args.join(' ').trim();
        if (!slot || !text) throw new Error('Uzycie: /ogloszenie <1|2|3> <tekst>.');
        const response = await fetch('/api/header-announcements', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slot, text })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) throw new Error(result.error || 'Nie udalo sie ustawic dialogu.');
        notify('Zapisano dialog postaci ' + slotNumber + ': ' + result.text);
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
