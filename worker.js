// CLOUDFLARE WORKER — backend API i serwowanie assetów.
// Granice domen: routing, autoryzacja admin/DJ, chat, radio, WOM i pozostałe API.
// Walidacja uprawnień musi pozostać po stronie serwera; UI nie jest zabezpieczeniem.
// Zmiana endpointu/payloadu wymaga sprawdzenia wszystkich klientów frontendu.

// --- Bezpieczne logowanie administratora: haslo w D1, sesja w ciasteczku HttpOnly ---
const SESSION_COOKIE = "__Host-admin_session";
const DJ_SESSION_COOKIE = "__Host-dj_session";
// Cloudflare Workers WebCrypto ogranicza PBKDF2 do 100000 iteracji.
const PBKDF2_ITERATIONS = 100000;
function toHex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join(""); }
function fromHex(hex) { return new Uint8Array((hex.match(/.{1,2}/g) || []).map(x => parseInt(x, 16))); }
async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return toHex(bits);
}
async function sha256(value) { return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))); }
function getWarsawWeekBounds(now = Date.now()) {
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
  });
  const dateParts = Object.fromEntries(dateFormatter.formatToParts(new Date(now))
    .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
  const currentDate = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day));
  const weekday = currentDate.getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  const monday = new Date(currentDate.getTime() - daysSinceMonday * 86400000);
  const nextMonday = new Date(monday.getTime() + 7 * 86400000);
  const localMidnightToUtc = date => {
    const wallClockUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(wallClockUtc))
      .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
    const observedWallClock = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return wallClockUtc - (observedWallClock - wallClockUtc);
  };
  return { start: localMidnightToUtc(monday), end: localMidnightToUtc(nextMonday) };
}

function getWarsawMonthBounds(now = Date.now()) {
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit"
  });
  const dateParts = Object.fromEntries(dateFormatter.formatToParts(new Date(now))
    .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
  const monthStart = new Date(Date.UTC(dateParts.year, dateParts.month - 1, 1));
  const nextMonthStart = new Date(Date.UTC(dateParts.year, dateParts.month, 1));
  const localMidnightToUtc = date => {
    const wallClockUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(wallClockUtc))
      .filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
    const observedWallClock = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return wallClockUtc - (observedWallClock - wallClockUtc);
  };
  return { start: localMidnightToUtc(monthStart), end: localMidnightToUtc(nextMonthStart) };
}

function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) { const i = part.indexOf("="); if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim()); }
  return "";
}
async function isAdmin(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return false;
  const row = await env.DB.prepare("SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?").bind(await sha256(token), Date.now()).first();
  return !!row;
}
function sessionCookie(token, maxAge=43200) { return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`; }

async function isDJ(request, env) {
  if (await isAdmin(request, env)) return true;
  const token = cookieValue(request, DJ_SESSION_COOKIE);
  if (!token) return false;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS dj_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)").run();
  const row = await env.DB.prepare("SELECT token_hash FROM dj_sessions WHERE token_hash = ? AND expires_at > ?").bind(await sha256(token), Date.now()).first();
  return !!row;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Mennica Radio moderation storage. Tables are created lazily and persist
    // independently of the listener queue lifecycle; no manual D1 migration.
    const ensureRadioBanTables = async () => {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_banned_tracks (video_id TEXT PRIMARY KEY, title TEXT NOT NULL, thumbnail_url TEXT, banned_by_role TEXT NOT NULL, banned_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_ban_history (id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, title TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('ban','unban')), actor_role TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_ban_history_created ON radio_ban_history(created_at DESC)").run();
    };

    // Clan achievements: D1 stores permanent event metadata and the latest ten
    // original screenshots as ordered BLOB chunks. Tables are created lazily.
    const ensureClanAchievementTables = async () => {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_achievements (id INTEGER PRIMARY KEY AUTOINCREMENT, event_key TEXT NOT NULL UNIQUE, category TEXT NOT NULL, player_name TEXT NOT NULL, item_name TEXT NOT NULL DEFAULT '', value_gp INTEGER NOT NULL DEFAULT 0, source_name TEXT NOT NULL DEFAULT '', raw_message TEXT NOT NULL, source_timestamp INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, share_token_hash TEXT, share_owner_token_hash TEXT, share_token_used_at INTEGER)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_clan_achievements_created ON clan_achievements(created_at DESC)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_drop_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, achievement_id INTEGER NOT NULL UNIQUE, object_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_clan_drop_photos_created ON clan_drop_photos(created_at DESC)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_drop_photo_chunks (photo_id INTEGER NOT NULL, chunk_index INTEGER NOT NULL, chunk_data BLOB NOT NULL, PRIMARY KEY (photo_id, chunk_index))").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_weekly_reset_state (id INTEGER PRIMARY KEY CHECK(id = 1), top_reset_at INTEGER NOT NULL DEFAULT 0, all_reset_at INTEGER NOT NULL DEFAULT 0)").run();
      await env.DB.prepare("INSERT OR IGNORE INTO clan_weekly_reset_state (id, top_reset_at, all_reset_at) VALUES (1, 0, 0)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_weekly_player_entries (player_key TEXT PRIMARY KEY, player_name TEXT NOT NULL, entry_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_monthly_player_entries (player_key TEXT PRIMARY KEY, player_name TEXT NOT NULL, entry_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_weekly_aggregate_record (id INTEGER PRIMARY KEY CHECK(id = 1), value_gp INTEGER NOT NULL DEFAULT 0, week_start INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_weekly_record_reset_state (id INTEGER PRIMARY KEY CHECK(id = 1), reset_at INTEGER NOT NULL DEFAULT 0)").run();
      await env.DB.prepare("INSERT OR IGNORE INTO clan_weekly_record_reset_state (id, reset_at) VALUES (1, 0)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_drop_gz_votes (achievement_id INTEGER NOT NULL, voter_key TEXT NOT NULL, voter_name TEXT NOT NULL, ip_hash TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (achievement_id, voter_key))").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_clan_drop_gz_votes_achievement ON clan_drop_gz_votes(achievement_id)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_gz_ip_salt (id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_pairings (token_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
    };

    // The moderation page is a static asset, so Wrangler routes this one path
    // through the Worker first. Unauthenticated visitors are redirected away.
    if (url.pathname === "/radio-banned.html") {
      if (!(await isDJ(request, env))) return Response.redirect(new URL("/", url.origin), 302);
      return env.ASSETS.fetch(request);
    }

    // Publiczny podgląd pięciu ostatnich zmian nicku grupy Wise Old Man.
    if (url.pathname === "/api/wom/name-changes" && request.method === "GET") {
      try {
        const upstream = await fetch("https://api.wiseoldman.net/v2/groups/14406/name-changes?limit=5", {
          headers: { "Accept": "application/json" }
        });
        if (!upstream.ok) return Response.json({ error: "Wise Old Man chwilowo nie odpowiada." }, {
          status: 502, headers: { "Cache-Control": "no-store" }
        });
        const changes = await upstream.json();
        if (!Array.isArray(changes)) throw new Error("Nieprawidłowa odpowiedź Wise Old Man.");
        return Response.json(changes.slice(0, 5), { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } });
      } catch (err) {
        return Response.json({ error: "Nie udało się pobrać zmian nicku Wise Old Man." }, {
          status: 502, headers: { "Cache-Control": "no-store" }
        });
      }
    }

    // Publiczny podgląd pięciu ostatnich zdarzeń grupy Wise Old Man.
    if (url.pathname === "/api/wom/activity" && request.method === "GET") {
      try {
        const upstream = await fetch("https://api.wiseoldman.net/v2/groups/14406/activity?limit=5", {
          headers: { "Accept": "application/json" }
        });
        if (!upstream.ok) {
          return Response.json({ error: "Wise Old Man chwilowo nie odpowiada." }, {
            status: 502,
            headers: { "Cache-Control": "no-store" }
          });
        }
        const activity = await upstream.json();
        if (!Array.isArray(activity)) throw new Error("Nieprawidłowa odpowiedź Wise Old Man.");
        return Response.json(activity.slice(0, 5), {
          headers: { "Cache-Control": "public, max-age=60, s-maxage=60" }
        });
      } catch (err) {
        return Response.json({ error: "Nie udało się pobrać aktywności Wise Old Man." }, {
          status: 502,
          headers: { "Cache-Control": "no-store" }
        });
      }
    }


    // Konfiguracja pierwszego hasla i logowanie. Pierwsze haslo ustawia wlasciciel po wdrozeniu.
    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      try {
        const body = await request.json();
        const password = String(body.password || "");
        if (password.length < 12 || password.length > 200) return Response.json({ error: "Haslo musi miec od 12 do 200 znakow." }, { status: 400 });
        let credential = await env.DB.prepare("SELECT salt, password_hash FROM admin_credentials WHERE id = 1").first();
        if (!credential) {
          const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
          const passwordHash = await hashPassword(password, salt);
          await env.DB.prepare("INSERT OR IGNORE INTO admin_credentials (id, salt, password_hash, created_at) VALUES (1, ?, ?, ?)").bind(salt, passwordHash, Date.now()).run();
          credential = await env.DB.prepare("SELECT salt, password_hash FROM admin_credentials WHERE id = 1").first();
        }
        const candidate = await hashPassword(password, credential.salt);
        if (candidate !== credential.password_hash) return Response.json({ error: "Nieprawidlowe haslo administratora." }, { status: 401 });
        const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
        const tokenHash = await sha256(token);
        const expires = Date.now() + 12 * 60 * 60 * 1000;
        await env.DB.prepare("INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)").bind(tokenHash, expires).run();
        return Response.json({ success: true, message: "Zalogowano." }, { headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } });
      } catch (err) { return Response.json({ error: "Blad logowania: " + err.message }, { status: 500 }); }
    }
    if (url.pathname === "/api/admin/logout" && request.method === "POST") {
      const token = cookieValue(request, SESSION_COOKIE);
      if (token) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
      return Response.json({ success: true }, { headers: { "Set-Cookie": sessionCookie("", 0), "Cache-Control": "no-store" } });
    }

    // Osobne konto DJ: ustawiane wyłącznie przez administratora.
    if (url.pathname === "/api/admin/dj-password" && request.method === "POST") {
      if (!(await isAdmin(request, env))) return Response.json({ error: "Tylko administrator może ustawić hasło DJ." }, { status: 401 });
      try {
        const password = String((await request.json()).password || "");
        if (password.length < 3 || password.length > 200) return Response.json({ error: "Hasło DJ musi mieć od 3 do 200 znaków." }, { status: 400 });
        const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
        const passwordHash = await hashPassword(password, salt);
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS dj_credentials (id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL, password_hash TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare("INSERT INTO dj_credentials (id, salt, password_hash, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash, updated_at = excluded.updated_at").bind(salt, passwordHash, Date.now()).run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS dj_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)").run();
        await env.DB.prepare("DELETE FROM dj_sessions").run();
        return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) { return Response.json({ error: "Nie udało się ustawić hasła DJ: " + err.message }, { status: 500 }); }
    }
    if (url.pathname === "/api/dj/login" && request.method === "POST") {
      try {
        const password = String((await request.json()).password || "");
        if (password.length < 1 || password.length > 200) return Response.json({ error: "Wpisz hasło DJ." }, { status: 400 });
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS dj_credentials (id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL, password_hash TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
        const credential = await env.DB.prepare("SELECT salt, password_hash FROM dj_credentials WHERE id = 1").first();
        if (!credential || await hashPassword(password, credential.salt) !== credential.password_hash) return Response.json({ error: "Nieprawidłowe hasło DJ." }, { status: 401 });
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS dj_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)").run();
        const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
        await env.DB.prepare("INSERT INTO dj_sessions (token_hash, expires_at) VALUES (?, ?)").bind(await sha256(token), Date.now() + 12 * 60 * 60 * 1000).run();
        return Response.json({ success: true }, { headers: { "Set-Cookie": `${DJ_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`, "Cache-Control": "no-store" } });
      } catch (err) { return Response.json({ error: "Błąd logowania DJ: " + err.message }, { status: 500 }); }
    }
    if (url.pathname === "/api/dj/logout" && request.method === "POST") {
      const token = cookieValue(request, DJ_SESSION_COOKIE);
      if (token) await env.DB.prepare("DELETE FROM dj_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
      return Response.json({ success: true }, { headers: { "Set-Cookie": `${DJ_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`, "Cache-Control": "no-store" } });
    }

    // 1. Pobieranie listy choinek (GET /api/trees)
    if (url.pathname === "/api/trees" && request.method === "GET") {
      try {
        const { results } = await env.DB.prepare(
          "SELECT * FROM trees ORDER BY id ASC"
        ).all();
        return Response.json(results);
      } catch (err) {
        return Response.json({ error: err.message }, { status: 500 });
      }
    }

    // 2. Głosowanie i weryfikacja Discord (POST /api/vote)
    if (url.pathname === "/api/vote" && request.method === "POST") {
      try {
        const { treeId, accessToken } = await request.json();

        if (!accessToken) {
          return Response.json({ error: "Brak tokena autoryzacji." }, { status: 400 });
        }

        const discordRes = await fetch("https://discord.com/api/users/@me", {
          headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (!discordRes.ok) {
          return Response.json({ error: "Nieprawidłowy lub wygasły token Discord." }, { status: 401 });
        }

        const discordUser = await discordRes.json();
        const discordId = discordUser.id;

        const existingVote = await env.DB.prepare(
          "SELECT tree_id FROM votes WHERE discord_id = ?"
        ).bind(discordId).first();

        if (!treeId) {
          return Response.json({
            votedTreeId: existingVote ? existingVote.tree_id : null
          });
        }

        if (existingVote) {
          return Response.json({
            error: "Już oddałeś głos z tego konta Discord!",
            votedTreeId: existingVote.tree_id
          }, { status: 403 });
        }

        const tree = await env.DB.prepare("SELECT id FROM trees WHERE id = ?").bind(treeId).first();
        if (!tree) {
          return Response.json({ error: "Taka choinka nie istnieje." }, { status: 404 });
        }

        await env.DB.batch([
          env.DB.prepare("INSERT INTO votes (discord_id, tree_id) VALUES (?, ?)").bind(discordId, treeId),
          env.DB.prepare("UPDATE trees SET votes = votes + 1 WHERE id = ?").bind(treeId)
        ]);

        return Response.json({ success: true, votedTreeId: treeId });
      } catch (err) {
        return Response.json({ error: "Błąd serwera: " + err.message }, { status: 500 });
      }
    }

    // Persistent OSRS header announcements; writes require an administrator session.
    if (url.pathname === "/api/header-announcements") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS header_announcements (id INTEGER PRIMARY KEY CHECK(id = 1), left_text TEXT NOT NULL DEFAULT '', dragon_text TEXT NOT NULL DEFAULT '', rune_text TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)").run();
        if (request.method === "GET") {
          const row = await env.DB.prepare("SELECT left_text, dragon_text, rune_text, updated_at FROM header_announcements WHERE id = 1").first();
          return Response.json({ announcements: { left: row?.left_text || "", dragon: row?.dragon_text || "", rune: row?.rune_text || "" }, updated_at: row?.updated_at || null }, { headers: { "Cache-Control": "no-store" } });
        }
        if (request.method === "POST") {
          if (!(await isAdmin(request, env))) return Response.json({ error: "Tylko administrator moze zmieniac ogloszenia postaci." }, { status: 401 });
          const body = await request.json();
          const slot = String(body.slot || "");
          if (!["left", "dragon", "rune"].includes(slot)) return Response.json({ error: "Nieprawidlowa postac." }, { status: 400 });
          const rawText = String(body.text || "").trim();
          const asciiText = rawText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[łŁ]/g, c => c === "Ł" ? "L" : "l");
          if (!asciiText || asciiText.length > 300) return Response.json({ error: "Wiadomosc musi miec od 1 do 300 znakow." }, { status: 400 });
          const column = slot === "left" ? "left_text" : slot === "dragon" ? "dragon_text" : "rune_text";
          await env.DB.prepare("INSERT INTO header_announcements (id, left_text, dragon_text, rune_text, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET " + column + " = excluded." + column + ", updated_at = excluded.updated_at").bind(slot === "left" ? asciiText : "", slot === "dragon" ? asciiText : "", slot === "rune" ? asciiText : "", Date.now()).run();
          return Response.json({ success: true, slot, text: asciiText }, { headers: { "Cache-Control": "no-store" } });
        }
        return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie pobrac lub zapisac ogloszenia." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }
    // 3. CZAT OSRS: historia publiczna, wysyłanie tylko dla zalogowanego administratora
    if (url.pathname === "/api/chat") {
      if (request.method === "GET") {
        try {
          const { results } = await env.DB.prepare(
            "SELECT id, username, content, created_at FROM messages ORDER BY id DESC LIMIT 40"
          ).all();
          return Response.json(results.reverse(), {
            headers: { "Cache-Control": "no-store" }
          });
        } catch (err) {
          return Response.json({ error: "Nie udało się pobrać wiadomości: " + err.message }, { status: 500 });
        }
      }

      if (request.method === "DELETE") {
        try {
          if (!(await isAdmin(request, env))) {
            return Response.json({ error: "Sesja administratora wygasła. Zaloguj się ponownie." }, { status: 401 });
          }
          const body = await request.json();
          if (body.all === true) {
            await env.DB.prepare("DELETE FROM messages").run();
            return Response.json({ success: true, deleted: "all" }, { headers: { "Cache-Control": "no-store" } });
          }
          const id = Number(body.id);
          if (!Number.isInteger(id) || id <= 0) {
            return Response.json({ error: "Nieprawidłowe ID wiadomości." }, { status: 400 });
          }
          const result = await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(id).run();
          if (!result.meta?.changes) return Response.json({ error: "Wiadomość nie istnieje." }, { status: 404 });
          return Response.json({ success: true, deleted: id }, { headers: { "Cache-Control": "no-store" } });
        } catch (err) {
          return Response.json({ error: "Błąd usuwania wiadomości: " + err.message }, { status: 500 });
        }
      }

      if (request.method === "POST") {
        try {
          if (!(await isAdmin(request, env))) {
            return Response.json({ error: "Sesja administratora wygasła. Zaloguj się ponownie." }, { status: 401 });
          }

          const body = await request.json();
          const cleanText = String(body.content || "").trim();
          if (!cleanText || cleanText.length > 140) {
            return Response.json({ error: "Wiadomość musi mieć od 1 do 140 znaków." }, { status: 400 });
          }

          const lastMsg = await env.DB.prepare(
            "SELECT id FROM messages WHERE discord_id = 'admin' AND created_at >= datetime('now', '-3 seconds') ORDER BY id DESC LIMIT 1"
          ).first();
          if (lastMsg) {
            return Response.json({ error: "Piszesz za szybko! Odczekaj 3 sekundy." }, { status: 429 });
          }

          await env.DB.prepare(
            "INSERT INTO messages (discord_id, username, content) VALUES ('admin', '30zl', ?)"
          ).bind(cleanText).run();

          return Response.json({ success: true }, {
            headers: { "Cache-Control": "no-store" }
          });
        } catch (err) {
          return Response.json({ error: "Błąd zapisu wiadomości: " + err.message }, { status: 500 });
        }
      }

      return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
    }


    // Clan Coffer: publiczny odczyt kwoty i zapis chroniony sesja administratora.
    if (url.pathname === "/api/clan-coffer") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS clan_coffer_settings (id INTEGER PRIMARY KEY CHECK(id = 1), amount INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
        if (request.method === "GET") {
          const row = await env.DB.prepare("SELECT amount FROM clan_coffer_settings WHERE id = 1").first();
          return Response.json({ amount: Number(row?.amount || 0) }, { headers: { "Cache-Control": "no-store" } });
        }
        if (request.method === "POST") {
          if (!(await isAdmin(request, env))) return Response.json({ error: "Tylko administrator moze zmienic stan Clan Coffera." }, { status: 401 });
          const body = await request.json();
          const rawAmount = String(body.amount ?? "");
          if (!/^\d{1,16}$/.test(rawAmount)) return Response.json({ error: "Wpisz nieujemna liczbe calkowita GP." }, { status: 400 });
          const amount = Number(rawAmount);
          if (!Number.isSafeInteger(amount) || amount < 0) return Response.json({ error: "Kwota GP jest poza dozwolonym zakresem." }, { status: 400 });
          await env.DB.prepare("INSERT INTO clan_coffer_settings (id, amount, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET amount = excluded.amount, updated_at = excluded.updated_at").bind(amount, Date.now()).run();
          return Response.json({ success: true, amount }, { headers: { "Cache-Control": "no-store" } });
        }
        return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie pobrac lub zapisac stanu Clan Coffera." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Admin-only manual recovery controls for the two weekly panels.
    if (url.pathname === "/api/admin/clan/weekly-reset" && request.method === "POST") {
      try {
        if (!(await isAdmin(request, env))) return Response.json({ error: "Wymagana sesja administratora." }, { status: 401, headers: { "Cache-Control": "no-store" } });
        await ensureClanAchievementTables();
        const body = await request.json();
        const mode = String(body.mode || "");
        if (!["topweekly", "allweekly", "weeklyrecord"].includes(mode)) return Response.json({ error: "Nieprawidlowa komenda resetu." }, { status: 400 });
        const now = Date.now();
        if (mode === "weeklyrecord") {
          await env.DB.prepare("UPDATE clan_weekly_aggregate_record SET value_gp = 0, week_start = 0, updated_at = ? WHERE id = 1").bind(now).run();
          await env.DB.prepare("UPDATE clan_weekly_record_reset_state SET reset_at = ? WHERE id = 1").bind(now).run();
        } else if (mode === "topweekly") {
          await env.DB.prepare("UPDATE clan_weekly_reset_state SET top_reset_at = ? WHERE id = 1").bind(now).run();
        } else {
          await env.DB.prepare("UPDATE clan_weekly_reset_state SET top_reset_at = ?, all_reset_at = ? WHERE id = 1").bind(now, now).run();
        }
        return Response.json({ success: true, mode, resetAt: now }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie zresetowac tygodniowych statystyk." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // One GZ per drop and RuneScape nickname. IP is stored only as a salted hash
    // for abuse diagnostics; it is not a unique key, so shared networks are allowed.
    if (url.pathname === "/api/clan/achievements/gz" && request.method === "POST") {
      try {
        await ensureClanAchievementTables();
        const body = await request.json();
        const achievementId = Number(body.achievementId);
        const voterName = String(body.voterName || "").trim();
        const voterKey = voterName.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
        if (!Number.isSafeInteger(achievementId) || achievementId <= 0
          || !/^[A-Za-z0-9 _]{1,12}$/.test(voterName) || !voterKey) {
          return Response.json({ error: "Podaj prawidlowy nick RuneScape (1-12 znakow)." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const achievement = await env.DB.prepare("SELECT id, category FROM clan_achievements WHERE id = ?").bind(achievementId).first();
        if (!achievement || !["DROP", "RAID_DROP", "PET_DROP"].includes(achievement.category)) {
          return Response.json({ error: "Nie znaleziono tego dropu." }, { status: 404, headers: { "Cache-Control": "no-store" } });
        }
        let saltRow = await env.DB.prepare("SELECT salt FROM clan_gz_ip_salt WHERE id = 1").first();
        if (!saltRow) {
          const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
          await env.DB.prepare("INSERT OR IGNORE INTO clan_gz_ip_salt (id, salt) VALUES (1, ?)").bind(salt).run();
          saltRow = await env.DB.prepare("SELECT salt FROM clan_gz_ip_salt WHERE id = 1").first();
        }
        const ip = String(request.headers.get("CF-Connecting-IP") || "").trim();
        const ipHash = ip ? await sha256(String(saltRow?.salt || "") + "|" + ip) : null;
        const now = Date.now();
        const inserted = await env.DB.prepare("INSERT OR IGNORE INTO clan_drop_gz_votes (achievement_id, voter_key, voter_name, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)").bind(achievementId, voterKey, voterName, ipHash, now).run();
        const count = await env.DB.prepare("SELECT COUNT(*) AS gz_count FROM clan_drop_gz_votes WHERE achievement_id = ?").bind(achievementId).first();
        return Response.json({ success: true, duplicate: Number(inserted.meta?.changes || 0) === 0, gzCount: Number(count?.gz_count || 0) }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie zapisac GZ." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Clan achievements: public event list and last ten screenshots.
    if (url.pathname === "/api/clan/achievements" && request.method === "GET") {
      try {
        await ensureClanAchievementTables();
        const achievements = await env.DB.prepare(
          "SELECT id, category, player_name, item_name, value_gp, source_name, raw_message, created_at FROM clan_achievements ORDER BY created_at DESC, id DESC"
        ).all();
        const photos = await env.DB.prepare(
          "SELECT p.id AS photo_id, p.created_at AS shared_at, a.id AS achievement_id, a.player_name, a.item_name, a.value_gp, a.source_name FROM clan_drop_photos p JOIN clan_achievements a ON a.id = p.achievement_id ORDER BY p.created_at DESC, p.id DESC LIMIT 10"
        ).all();
        const week = getWarsawWeekBounds();
        const recordResetState = await env.DB.prepare("SELECT reset_at FROM clan_weekly_record_reset_state WHERE id = 1").first();
        const recordResetAt = Number(recordResetState?.reset_at || 0);
        const resetState = await env.DB.prepare(
          "SELECT top_reset_at, all_reset_at FROM clan_weekly_reset_state WHERE id = 1"
        ).first();
        const topStart = Math.max(week.start, Number(resetState?.top_reset_at || 0), Number(resetState?.all_reset_at || 0));
        const totalsStart = Math.max(week.start, Number(resetState?.all_reset_at || 0));
        const weeklyBest = await env.DB.prepare(
          "SELECT id, player_name, item_name, value_gp, created_at FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? ORDER BY value_gp DESC, created_at DESC, id DESC LIMIT 1"
        ).bind(topStart, week.end).first();
        const weeklyDropStats = await env.DB.prepare(
          "SELECT COALESCE(SUM(value_gp), 0) AS total_value_gp, COUNT(*) AS drop_count FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ?"
        ).bind(totalsStart, week.end).first();
        const weeklyDropDetails = await env.DB.prepare(
          "SELECT player_name, value_gp, created_at FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? ORDER BY value_gp DESC, created_at DESC, id DESC"
        ).bind(totalsStart, week.end).all();
        const totalValueGp = Number(weeklyDropStats?.total_value_gp || 0);
        const dropCount = Number(weeklyDropStats?.drop_count || 0);
        const gzVoteCounts = await env.DB.prepare("SELECT achievement_id, COUNT(*) AS gz_count FROM clan_drop_gz_votes GROUP BY achievement_id").all();
        const gzPlayerTotals = await env.DB.prepare("SELECT LOWER(REPLACE(a.player_name, '_', ' ')) AS player_key, MAX(a.player_name) AS player_name, COUNT(*) AS gz_total FROM clan_drop_gz_votes v JOIN clan_achievements a ON a.id = v.achievement_id GROUP BY LOWER(REPLACE(a.player_name, '_', ' '))").all();

        // Seed the permanent record from all existing history on first use.
        let weeklyAggregateRecord = await env.DB.prepare(
          "SELECT value_gp, week_start FROM clan_weekly_aggregate_record WHERE id = 1"
        ).first();
        if (!weeklyAggregateRecord) {
          const history = await env.DB.prepare(
            "SELECT created_at, value_gp FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? ORDER BY created_at ASC, id ASC"
          ).bind(recordResetAt).all();
          const totalsByWeek = new Map();
          for (const drop of (history.results || [])) {
            const bounds = getWarsawWeekBounds(Number(drop.created_at) || 0);
            const key = bounds.start;
            totalsByWeek.set(key, (totalsByWeek.get(key) || 0) + Number(drop.value_gp || 0));
          }
          let historicalBest = { valueGp: 0, weekStart: week.start };
          for (const [weekStart, valueGp] of totalsByWeek) {
            if (valueGp > historicalBest.valueGp) historicalBest = { valueGp, weekStart };
          }
          await env.DB.prepare(
            "INSERT OR IGNORE INTO clan_weekly_aggregate_record (id, value_gp, week_start, updated_at) VALUES (1, ?, ?, ?)"
          ).bind(historicalBest.valueGp, historicalBest.weekStart, Date.now()).run();
        }
        const currentCalendarWeekTotal = await env.DB.prepare(
          "SELECT COALESCE(SUM(value_gp), 0) AS total_value_gp FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ?"
        ).bind(Math.max(week.start, recordResetAt), week.end).first();
        await env.DB.prepare(
          "INSERT INTO clan_weekly_aggregate_record (id, value_gp, week_start, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET value_gp = excluded.value_gp, week_start = excluded.week_start, updated_at = excluded.updated_at WHERE excluded.value_gp > clan_weekly_aggregate_record.value_gp"
        ).bind(Number(currentCalendarWeekTotal?.total_value_gp || 0), week.start, Date.now()).run();
        weeklyAggregateRecord = await env.DB.prepare(
          "SELECT value_gp, week_start FROM clan_weekly_aggregate_record WHERE id = 1"
        ).first();
        const recordWeek = getWarsawWeekBounds(Number(weeklyAggregateRecord?.week_start || week.start));
        const weeklyAggregateRecordDetails = await env.DB.prepare(
          "SELECT player_name, value_gp, created_at FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? ORDER BY value_gp DESC, created_at DESC, id DESC"
        ).bind(Math.max(recordWeek.start, recordResetAt), recordWeek.end).all();

        const month = getWarsawMonthBounds();
        const monthlyTop = await env.DB.prepare(
          "SELECT LOWER(REPLACE(player_name, '_', ' ')) AS player_key, MAX(player_name) AS player_name, COALESCE(SUM(value_gp), 0) AS total_value_gp, COUNT(*) AS drop_count FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? GROUP BY LOWER(REPLACE(player_name, '_', ' ')) ORDER BY total_value_gp DESC, player_key ASC LIMIT 1"
        ).bind(month.start, month.end).first();
        const monthlyDropDetails = monthlyTop ? await env.DB.prepare(
          "SELECT player_name, value_gp, created_at FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? AND LOWER(REPLACE(player_name, '_', ' ')) = ? ORDER BY value_gp DESC, created_at DESC, id DESC"
        ).bind(month.start, month.end, monthlyTop.player_key).all() : { results: [] };
        let weeklyBestEntryCount = 0;
        if (weeklyBest) {
          const playerKey = String(weeklyBest.player_name || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          const entry = await env.DB.prepare("SELECT entry_count FROM clan_weekly_player_entries WHERE player_key = ?").bind(playerKey).first();
          weeklyBestEntryCount = Number(entry?.entry_count || 1);
        }
        let monthlyTopEntryCount = 0;
        if (monthlyTop) {
          const monthlyPlayerKey = String(monthlyTop.player_key || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          await env.DB.prepare(
            "INSERT OR IGNORE INTO clan_monthly_player_entries (player_key, player_name, entry_count, updated_at) VALUES (?, ?, 1, ?)"
          ).bind(monthlyPlayerKey, monthlyTop.player_name, Date.now()).run();
          const monthlyEntry = await env.DB.prepare("SELECT entry_count FROM clan_monthly_player_entries WHERE player_key = ?").bind(monthlyPlayerKey).first();
          monthlyTopEntryCount = Number(monthlyEntry?.entry_count || 1);
        }
        return Response.json({
          weeklyDropStats: { totalValueGp, dropCount },
          weeklyAggregateRecord: {
            totalValueGp: Number(weeklyAggregateRecord?.value_gp || 0),
            weekStart: Number(weeklyAggregateRecord?.week_start || 0),
            details: (weeklyAggregateRecordDetails.results || []).map(drop => ({
              playerName: drop.player_name,
              valueGp: Number(drop.value_gp || 0),
              createdAt: drop.created_at
            }))
          },
          monthlyTopDropper: monthlyTop ? {
            playerName: monthlyTop.player_name,
            totalValueGp: Number(monthlyTop.total_value_gp || 0),
            dropCount: Number(monthlyTop.drop_count || 0)
          } : null,
          monthlyTopEntryCount,
          monthlyDropDetails: (monthlyDropDetails.results || []).map(drop => ({
            playerName: drop.player_name,
            valueGp: Number(drop.value_gp || 0),
            createdAt: drop.created_at
          })),
          weeklyDropDetails: (weeklyDropDetails.results || []).map(drop => ({
            playerName: drop.player_name,
            valueGp: Number(drop.value_gp || 0),
            createdAt: drop.created_at
          })),
          weeklyBestEntryCount,
          weeklyBestDrop: weeklyBest ? {
            achievementId: weeklyBest.id,
            playerName: weeklyBest.player_name,
            itemName: weeklyBest.item_name,
            valueGp: Number(weeklyBest.value_gp || 0),
            createdAt: weeklyBest.created_at
          } : null,
          achievements: achievements.results || [],
          gzVoteCounts: Object.fromEntries((gzVoteCounts.results || []).map(row => [String(row.achievement_id), Number(row.gz_count || 0)])),
          gzPlayerTotals: Object.fromEntries((gzPlayerTotals.results || []).map(row => [String(row.player_key || "").toLowerCase().replace(/\s+/g, " ").trim(), Number(row.gz_total || 0)])),
          drops: (photos.results || []).map(photo => ({
            id: photo.photo_id,
            achievementId: photo.achievement_id,
            playerName: photo.player_name,
            itemName: photo.item_name,
            valueGp: Number(photo.value_gp || 0),
            sourceName: photo.source_name,
            sharedAt: photo.shared_at,
            imageUrl: "/api/clan/drops/image?id=" + encodeURIComponent(photo.photo_id)
          }))
        }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie pobrac osiagniec klanu." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // RuneLite submits only system Clan chat events. The paired token identifies
    // the client; player-name comparison controls the share button but is not
    // cryptographic proof of the game event.
    if (url.pathname === "/api/clan/achievements/events" && request.method === "POST") {
      try {
        await ensureClanAchievementTables();
        const body = await request.json();
        const token = String(body.token || "");
        const eventKey = String(body.eventKey || "");
        const category = String(body.category || "");
        const playerName = String(body.playerName || "").trim();
        const localPlayerName = String(body.localPlayerName || "").trim();
        const itemName = String(body.itemName || "").trim();
        const sourceName = String(body.sourceName || "").trim();
        const rawMessage = String(body.rawMessage || "").trim();
        const valueGp = Number(body.valueGp || 0);
        const sourceTimestamp = Number(body.sourceTimestamp || 0);
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^[a-f0-9]{64}$/.test(eventKey)
          || !["DROP", "RAID_DROP", "PET_DROP"].includes(category)
          || !playerName || playerName.length > 40 || !rawMessage || rawMessage.length > 1000
          || itemName.length > 160 || sourceName.length > 160
          || !Number.isSafeInteger(valueGp) || valueGp < 0 || valueGp > 9000000000000
          || !Number.isSafeInteger(sourceTimestamp) || sourceTimestamp < 0) {
          return Response.json({ error: "Nieprawidlowe dane zdarzenia Clan Chatu." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const normalizedPlayer = value => String(value || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
        const normalizedMessage = normalizedPlayer(rawMessage);
        const categoryPhraseValid = category === "DROP"
          ? normalizedMessage.includes("received a drop")
          : category === "RAID_DROP"
            ? normalizedMessage.includes("received special loot from a raid:")
            : (normalizedMessage.includes("has a funny feeling like")
              || normalizedMessage.includes("backpack:")
              || normalizedMessage.includes("something special:"));
        if (!categoryPhraseValid || !normalizedMessage.startsWith(normalizedPlayer(playerName))
          || await sha256(sourceTimestamp + "|" + rawMessage) !== eventKey) {
          return Response.json({ error: "Zdarzenie nie pasuje do oczekiwanego komunikatu systemowego." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }

        const tokenHash = await sha256(token);
        const pairing = await env.DB.prepare("SELECT token_hash FROM radio_plugin_pairings WHERE token_hash = ?").bind(tokenHash).first();
        if (!pairing) return Response.json({ error: "Plugin RuneLite nie jest sparowany z Mennica." }, { status: 401, headers: { "Cache-Control": "no-store" } });

        const now = Date.now();
        const week = getWarsawWeekBounds(now);
        const resetState = await env.DB.prepare("SELECT top_reset_at, all_reset_at FROM clan_weekly_reset_state WHERE id = 1").first();
        const topStart = Math.max(week.start, Number(resetState?.top_reset_at || 0), Number(resetState?.all_reset_at || 0));
        const previousTop = await env.DB.prepare(
          "SELECT player_name FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? ORDER BY value_gp DESC, created_at DESC, id DESC LIMIT 1"
        ).bind(topStart, week.end).first();
        if (previousTop) {
          const previousPlayerKey = String(previousTop.player_name || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          await env.DB.prepare(
            "INSERT OR IGNORE INTO clan_weekly_player_entries (player_key, player_name, entry_count, updated_at) VALUES (?, ?, 1, ?)"
          ).bind(previousPlayerKey, previousTop.player_name, now).run();
        }
        const monthBounds = getWarsawMonthBounds(now);
        const previousMonthlyTop = await env.DB.prepare(
          "SELECT LOWER(REPLACE(player_name, '_', ' ')) AS player_key, MAX(player_name) AS player_name FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? GROUP BY LOWER(REPLACE(player_name, '_', ' ')) ORDER BY SUM(value_gp) DESC, player_key ASC LIMIT 1"
        ).bind(monthBounds.start, monthBounds.end).first();
        if (previousMonthlyTop) {
          const previousMonthlyPlayerKey = String(previousMonthlyTop.player_key || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          await env.DB.prepare(
            "INSERT OR IGNORE INTO clan_monthly_player_entries (player_key, player_name, entry_count, updated_at) VALUES (?, ?, 1, ?)"
          ).bind(previousMonthlyPlayerKey, previousMonthlyTop.player_name, now).run();
        }
        const insertResult = await env.DB.prepare(
          "INSERT OR IGNORE INTO clan_achievements (event_key, category, player_name, item_name, value_gp, source_name, raw_message, source_timestamp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(eventKey, category, playerName, itemName, valueGp, sourceName, rawMessage, sourceTimestamp, now).run();

        const achievement = await env.DB.prepare(
          "SELECT id, category, player_name, item_name, value_gp, share_token_hash, share_owner_token_hash, share_token_used_at FROM clan_achievements WHERE event_key = ?"
        ).bind(eventKey).first();
        if (!achievement) throw new Error("Event insert failed.");

        if (Number(insertResult.meta?.changes || 0) > 0
          && ["DROP", "RAID_DROP"].includes(achievement.category) && Number(achievement.value_gp) > 0) {
          const currentTop = await env.DB.prepare(
            "SELECT id, player_name, value_gp FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? ORDER BY value_gp DESC, created_at DESC, id DESC LIMIT 1"
          ).bind(topStart, week.end).first();
          if (currentTop && Number(currentTop.id) === Number(achievement.id)) {
            const playerKey = String(achievement.player_name || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
            await env.DB.prepare(
              "INSERT INTO clan_weekly_player_entries (player_key, player_name, entry_count, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(player_key) DO UPDATE SET player_name = excluded.player_name, entry_count = clan_weekly_player_entries.entry_count + 1, updated_at = excluded.updated_at"
            ).bind(playerKey, achievement.player_name, now).run();
          }

          const monthTopAfterInsert = await env.DB.prepare(
            "SELECT LOWER(REPLACE(player_name, '_', ' ')) AS player_key, MAX(player_name) AS player_name FROM clan_achievements WHERE category IN ('DROP', 'RAID_DROP') AND value_gp > 0 AND created_at >= ? AND created_at < ? GROUP BY LOWER(REPLACE(player_name, '_', ' ')) ORDER BY SUM(value_gp) DESC, player_key ASC LIMIT 1"
          ).bind(monthBounds.start, monthBounds.end).first();
          const insertedPlayerKey = String(achievement.player_name || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          const monthlyLeaderKey = String(monthTopAfterInsert?.player_key || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
          if (monthlyLeaderKey && monthlyLeaderKey === insertedPlayerKey) {
            await env.DB.prepare(
              "INSERT INTO clan_monthly_player_entries (player_key, player_name, entry_count, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(player_key) DO UPDATE SET player_name = excluded.player_name, entry_count = clan_monthly_player_entries.entry_count + 1, updated_at = excluded.updated_at"
            ).bind(insertedPlayerKey, achievement.player_name, now).run();
          }
        }

        let shareToken = null;
        const isOwner = localPlayerName && localPlayerName.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim()
          === String(achievement.player_name).toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
        const shareable = ["DROP", "RAID_DROP", "PET_DROP"].includes(achievement.category)
          && String(achievement.item_name || "").length > 0
          && (achievement.category === "PET_DROP" || Number(achievement.value_gp) > 0);
        if (isOwner && shareable && !achievement.share_token_used_at) {
          const candidate = await sha256("mennica-clan-drop-share:" + eventKey + ":" + token);
          const candidateHash = await sha256(candidate);
          await env.DB.prepare(
            "UPDATE clan_achievements SET share_token_hash = COALESCE(share_token_hash, ?), share_owner_token_hash = COALESCE(share_owner_token_hash, ?) WHERE id = ? AND share_token_used_at IS NULL"
          ).bind(candidateHash, tokenHash, achievement.id).run();
          const updated = await env.DB.prepare(
            "SELECT share_token_hash, share_owner_token_hash, share_token_used_at FROM clan_achievements WHERE id = ?"
          ).bind(achievement.id).first();
          if (updated && !updated.share_token_used_at
            && updated.share_owner_token_hash === tokenHash && updated.share_token_hash === candidateHash) {
            shareToken = candidate;
          }
        }
        return Response.json({
          success: true,
          achievementId: achievement.id,
          duplicate: !(Number(insertResult.meta?.changes || 0) > 0),
          canShare: !!shareToken,
          shareToken
        }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie zapisac zdarzenia klanu." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // One-time screenshot upload. Original PNG bytes are split into D1 BLOB
    // chunks below the platform's 2 MB per-value/row limit.
    if (url.pathname === "/api/clan/drops/share" && request.method === "POST") {
      let claimedAchievementId = 0;
      let claimedAt = 0;
      let insertedPhotoId = 0;
      try {
        await ensureClanAchievementTables();
        const body = await request.json();
        const token = String(body.token || "");
        const shareToken = String(body.shareToken || "");
        const achievementId = Number(body.achievementId);
        const imageBase64 = String(body.imageBase64 || "");
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^[a-f0-9]{64}$/.test(shareToken)
          || !Number.isSafeInteger(achievementId) || achievementId <= 0
          || imageBase64.length < 100 || imageBase64.length > 15000000
          || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
          return Response.json({ error: "Nieprawidlowy upload screenshotu." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const tokenHash = await sha256(token);
        const pairing = await env.DB.prepare("SELECT token_hash FROM radio_plugin_pairings WHERE token_hash = ?").bind(tokenHash).first();
        if (!pairing) return Response.json({ error: "Plugin RuneLite nie jest sparowany." }, { status: 401, headers: { "Cache-Control": "no-store" } });
        const shareHash = await sha256(shareToken);
        const achievement = await env.DB.prepare(
          "SELECT id, share_token_hash, share_owner_token_hash, share_token_used_at FROM clan_achievements WHERE id = ?"
        ).bind(achievementId).first();
        if (!achievement || achievement.share_token_hash !== shareHash
          || achievement.share_owner_token_hash !== tokenHash || achievement.share_token_used_at) {
          return Response.json({ error: "Ten drop nie moze byc juz udostepniony." }, { status: 409, headers: { "Cache-Control": "no-store" } });
        }
        let bytes;
        try { bytes = Uint8Array.from(atob(imageBase64), ch => ch.charCodeAt(0)); }
        catch { return Response.json({ error: "Nieprawidlowy obraz PNG." }, { status: 400 }); }
        if (bytes.length < 8 || bytes.length > 10000000
          || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) {
          return Response.json({ error: "Screenshot musi byc plikiem PNG do 10 MB." }, { status: 400 });
        }
        const now = Date.now();
        const photoInsert = await env.DB.prepare(
          "INSERT INTO clan_drop_photos (achievement_id, object_key, created_at) VALUES (?, ?, ?)"
        ).bind(achievementId, "d1:" + crypto.randomUUID(), now).run();
        insertedPhotoId = Number(photoInsert.meta?.last_row_id || 0);
        if (!Number.isSafeInteger(insertedPhotoId) || insertedPhotoId <= 0) throw new Error("Could not create D1 photo record.");
        claimedAt = Date.now();
        const claim = await env.DB.prepare(
          "UPDATE clan_achievements SET share_token_used_at = ? WHERE id = ? AND share_token_hash = ? AND share_owner_token_hash = ? AND share_token_used_at IS NULL"
        ).bind(claimedAt, achievementId, shareHash, tokenHash).run();
        if (!claim.meta?.changes) {
          await env.DB.prepare("DELETE FROM clan_drop_photos WHERE id = ?").bind(insertedPhotoId).run();
          insertedPhotoId = 0;
          return Response.json({ error: "Drop zostal juz udostepniony." }, { status: 409, headers: { "Cache-Control": "no-store" } });
        }
        claimedAchievementId = achievementId;
        const chunkSize = 1500000;
        const chunkStatements = [];
        for (let offset = 0, chunkIndex = 0; offset < bytes.length; offset += chunkSize, chunkIndex++) {
          const chunk = bytes.slice(offset, Math.min(offset + chunkSize, bytes.length));
          chunkStatements.push(env.DB.prepare(
            "INSERT INTO clan_drop_photo_chunks (photo_id, chunk_index, chunk_data) VALUES (?, ?, ?)"
          ).bind(insertedPhotoId, chunkIndex, chunk));
        }
        await env.DB.batch(chunkStatements);
        const oldPhotos = await env.DB.prepare(
          "SELECT id FROM clan_drop_photos ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET 10"
        ).all();
        if (oldPhotos.results?.length) {
          const cleanup = [];
          for (const oldPhoto of oldPhotos.results) {
            cleanup.push(env.DB.prepare("DELETE FROM clan_drop_photo_chunks WHERE photo_id = ?").bind(oldPhoto.id));
            cleanup.push(env.DB.prepare("DELETE FROM clan_drop_photos WHERE id = ?").bind(oldPhoto.id));
          }
          await env.DB.batch(cleanup);
        }
        return Response.json({ success: true, photoId: insertedPhotoId, retained: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        if (insertedPhotoId) {
          try {
            await env.DB.batch([
              env.DB.prepare("DELETE FROM clan_drop_photo_chunks WHERE photo_id = ?").bind(insertedPhotoId),
              env.DB.prepare("DELETE FROM clan_drop_photos WHERE id = ?").bind(insertedPhotoId)
            ]);
          } catch (_) {}
        }
        if (claimedAchievementId && claimedAt) {
          try {
            await env.DB.prepare("UPDATE clan_achievements SET share_token_used_at = NULL WHERE id = ? AND share_token_used_at = ?")
              .bind(claimedAchievementId, claimedAt).run();
          } catch (_) {}
        }
        return Response.json({ error: "Nie udalo sie udostepnic screenshotu dropu." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/api/clan/drops/image" && request.method === "GET") {
      try {
        await ensureClanAchievementTables();
        const photoId = Number(url.searchParams.get("id"));
        if (!Number.isSafeInteger(photoId) || photoId <= 0) return new Response("Not found.", { status: 404 });
        const photo = await env.DB.prepare("SELECT id FROM clan_drop_photos WHERE id = ?").bind(photoId).first();
        if (!photo) return new Response("Not found.", { status: 404 });
        const chunks = await env.DB.prepare(
          "SELECT chunk_data FROM clan_drop_photo_chunks WHERE photo_id = ? ORDER BY chunk_index ASC"
        ).bind(photoId).all();
        if (!chunks.results?.length) return new Response("Not found.", { status: 404 });
        const byteParts = chunks.results.map(row => new Uint8Array(row.chunk_data));
        const totalLength = byteParts.reduce((total, part) => total + part.length, 0);
        if (totalLength < 8 || totalLength > 10000000) return new Response("Invalid image.", { status: 500 });
        const imageBytes = new Uint8Array(totalLength);
        let cursor = 0;
        for (const part of byteParts) { imageBytes.set(part, cursor); cursor += part.length; }
        if (imageBytes[0] !== 137 || imageBytes[1] !== 80 || imageBytes[2] !== 78 || imageBytes[3] !== 71) {
          return new Response("Invalid image.", { status: 500 });
        }
        return new Response(imageBytes, {
          headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" }
        });
      } catch (err) {
        return new Response("Unable to load image.", { status: 500 });
      }
    }

    // Admin-only removal of an achievement also removes all D1 image chunks.
    if (url.pathname === "/api/admin/clan/achievements" && request.method === "DELETE") {
      try {
        if (!(await isAdmin(request, env))) return Response.json({ error: "Wymagana sesja administratora." }, { status: 401, headers: { "Cache-Control": "no-store" } });
        await ensureClanAchievementTables();
        const body = await request.json();
        const id = Number(body.id);
        if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Nieprawidlowe ID osiagniecia." }, { status: 400 });
        const photo = await env.DB.prepare("SELECT id FROM clan_drop_photos WHERE achievement_id = ?").bind(id).first();
        if (photo) {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM clan_drop_photo_chunks WHERE photo_id = ?").bind(photo.id),
            env.DB.prepare("DELETE FROM clan_drop_photos WHERE id = ?").bind(photo.id)
          ]);
        }
        await env.DB.prepare("DELETE FROM clan_drop_gz_votes WHERE achievement_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM clan_drop_gz_votes WHERE achievement_id = ?").bind(id).run();
        const result = await env.DB.prepare("DELETE FROM clan_achievements WHERE id = ?").bind(id).run();
        if (!result.meta?.changes) return Response.json({ error: "Osiagniecie nie istnieje." }, { status: 404 });
        return Response.json({ success: true, deleted: id }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie usunac osiagniecia." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Mennica Radio: status sesji administratora dla kontrolek moderacji
    if (url.pathname === "/api/admin/status" && request.method === "GET") {
      const admin = await isAdmin(request, env);
      const dj = await isDJ(request, env);
      return Response.json({ isAdmin: admin, isDJ: dj }, {
        headers: { "Cache-Control": "no-store" }
      });
    }

    // Mennica Radio: obecność słuchaczy (heartbeat); wpis wygasa po 45 sekundach.
    if (url.pathname === "/api/radio/listeners" && request.method === "POST") {
      try {
        const body = await request.json();
        const clientId = String(body.clientId || "");
        if (!/^[a-zA-Z0-9_-]{12,80}$/.test(clientId)) {
          return Response.json({ error: "Nieprawidłowy identyfikator słuchacza." }, { status: 400 });
        }
        const now = Date.now();
        if (body.enabled === true) {
          await env.DB.prepare(
            "INSERT INTO radio_listeners (client_id, last_seen) VALUES (?, ?) ON CONFLICT(client_id) DO UPDATE SET last_seen = excluded.last_seen"
          ).bind(clientId, now).run();
        } else {
          await env.DB.prepare("DELETE FROM radio_listeners WHERE client_id = ?").bind(clientId).run();
        }
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM radio_listeners WHERE last_seen >= ?").bind(now - 45000).first();
        const count = Number(row?.count || 0);

        // Mennica Radio RuneLite: publikuj tylko anonimowe komunikaty o progach liczby słuchaczy.
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_events (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_status (id INTEGER PRIMARY KEY CHECK(id = 1), listener_count INTEGER NOT NULL DEFAULT 0)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_listener_events (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        await env.DB.prepare("INSERT OR IGNORE INTO radio_plugin_status (id, listener_count) VALUES (1, 0)").run();
        const pluginStatus = await env.DB.prepare("SELECT listener_count FROM radio_plugin_status WHERE id = 1").first();
        const previousPluginCount = Number(pluginStatus?.listener_count || 0);
        // Listener-count announcements are capped at 50, while the website keeps its real count.
        const announcedCount = Math.min(count, 50);
        const previousAnnouncedCount = Math.min(previousPluginCount, 50);
        if (announcedCount !== previousAnnouncedCount) {
          // Warunkowy update ogranicza ryzyko zdublowania komunikatu przy równoległych heartbeat'ach.
          const statusChanged = await env.DB.prepare(
            "UPDATE radio_plugin_status SET listener_count = ? WHERE id = 1 AND listener_count = ?"
          ).bind(announcedCount, previousPluginCount).run();
          if (Number(statusChanged.meta?.changes || 0) > 0) {
            // Create one combined listener-count announcement for each newly joined listener.
            if (announcedCount > previousAnnouncedCount) {
              for (let listenerCount = previousAnnouncedCount + 1; listenerCount <= announcedCount; listenerCount++) {
                const noun = listenerCount === 1 ? "osoba" : (listenerCount >= 2 && listenerCount <= 4 ? "osoby" : "osob");
                const verb = listenerCount >= 2 && listenerCount <= 4 ? "bawia sie" : "bawi sie";
                let message;
                const suffixes = {
                  2: "Impreza sie rozkreca!",
                  5: "DJ napierdalaaaaaaaaaj",
                  15: "15 sluchaczyyy wixa w chuuuuuuuuuuuuuuuuuuuuuuuuuj!",
                  25: "Ale tlumy!",
                  50: "Mennica w najlepsze!"
                };
                if (listenerCount === 1) {
                  message = "Ktos rozkreca imprezke na Miednicy! Kliknij na mnie ppm i wbijaj sluchac razem!";
                } else if (listenerCount === 10) {
                  message = "Aktualnie 10 osob nakurwia wegorza reka jak zlamana nananananana !@!!@@!@";
                } else {
                  message = "Aktualnie " + listenerCount + " " + noun + " " + verb + " razem z nami!";
                  if (suffixes[listenerCount]) {
                    message += " " + suffixes[listenerCount];
                  }
                }
                await env.DB.prepare("INSERT INTO radio_plugin_listener_events (message, created_at) VALUES (?, ?)").bind(message, now).run();
              }
              await env.DB.prepare("DELETE FROM radio_plugin_listener_events WHERE id NOT IN (SELECT id FROM radio_plugin_listener_events ORDER BY id DESC LIMIT 5000)").run();
            }

            // The end-of-party notice remains a standalone event because the listener count is zero.
            if (previousPluginCount > 0 && count === 0) {
              await env.DB.prepare("INSERT INTO radio_plugin_events (message, created_at) VALUES (?, ?)").bind("Imprezka dobiegla konca... :(", now).run();
              await env.DB.prepare("DELETE FROM radio_plugin_events WHERE id NOT IN (SELECT id FROM radio_plugin_events ORDER BY id DESC LIMIT 5000)").run();
            }
          }
        }

        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_listener_status (id INTEGER PRIMARY KEY CHECK(id = 1), has_listeners INTEGER NOT NULL DEFAULT 1)").run();
        await env.DB.prepare("INSERT OR IGNORE INTO radio_listener_status (id, has_listeners) VALUES (1, 1)").run();
        const previous = await env.DB.prepare("SELECT has_listeners FROM radio_listener_status WHERE id = 1").first();
        if (count === 0 && Number(previous?.has_listeners ?? 1) === 1) {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM radio_queue"),
            env.DB.prepare("UPDATE radio_state SET current_queue_id = NULL, video_id = NULL, started_at = NULL, updated_at = ? WHERE id = 1").bind(now)
          ]);
          await env.DB.prepare("DELETE FROM radio_skip_votes").run().catch(() => {});
          await env.DB.prepare("DELETE FROM radio_queue_skip_votes").run().catch(() => {});
        }
        await env.DB.prepare("UPDATE radio_listener_status SET has_listeners = ? WHERE id = 1").bind(count > 0 ? 1 : 0).run();
        return Response.json({ success: true, count }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udało się zaktualizować licznika słuchaczy: " + err.message }, { status: 500 });
      }
    }

    // Discord announcements: preserve the RuneLite notification trigger and also forward
    // supported message data into the shared website noticeboard feed.
    if (url.pathname === "/api/radio/plugin/discord-webhook" && request.method === "POST") {
      const suppliedSecret = url.searchParams.get("key") || "";
      const expectedSecret = env.DISCORD_WEBHOOK_SECRET || "";
      if (!expectedSecret || suppliedSecret !== expectedSecret) {
        return Response.json({ error: "Unauthorized." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }
      try {
        // Keep this insert unconditional: RuneLite continues receiving its existing notification
        // even if WebhookBridge sends an empty or unsupported payload.
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_discord_events (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL)").run();
        await env.DB.prepare("INSERT INTO radio_plugin_discord_events (created_at) VALUES (?)").bind(Date.now()).run();

        let boardPostStored = false;
        try {
        const rawBody = await request.text();
        // Oversized or non-JSON bodies remain valid notification triggers, but are not stored
        // on the public noticeboard.
        if (rawBody && new TextEncoder().encode(rawBody).length <= 65536) {
          let payload = null;
          try { payload = JSON.parse(rawBody); } catch {}
          if (payload && typeof payload === "object" && !Array.isArray(payload)) {
            const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
            const message = data.message && typeof data.message === "object"
              ? data.message
              : (payload.message && typeof payload.message === "object" ? payload.message : data);
            const channelValue = data.channel ?? payload.channel ?? message.channel ?? null;
            const channel = channelValue && typeof channelValue === "object" ? channelValue : {};
            const authorValue = message.author ?? data.author ?? payload.author ?? null;
            const memberValue = message.member ?? data.member ?? payload.member ?? null;
            const userCandidates = [
              authorValue, message.user, memberValue && memberValue.user,
              data.user, data.member && data.member.user, payload.user,
              payload.member && payload.member.user
            ].filter(value => value && typeof value === "object");
            const author = userCandidates[0] || {};
            const authorIdCandidate = userCandidates.map(user => user.id).find(value => value != null && String(value).trim())
              ?? data.author_id ?? payload.author_id ?? message.author_id ?? "";
            const channelId = String(
              channel.id ?? message.channel_id ?? message.channelId ?? data.channel_id ?? payload.channel_id ?? ""
            ).trim();
            // This endpoint has its own secret and is configured in WebhookBridge for Ogłoszenia.
            // Do not apply DISCORD_EVENTS_CHANNEL_ID here: that belongs only to the Eventy receiver.
            const channelName = String(
              channel.name || (typeof channelValue === "string" ? channelValue : "") ||
              data.channel_name || payload.channel_name || "ogłoszenia"
            ).trim() || "ogłoszenia";

            const contentCandidates = [
              message.content, message.text, data.content, data.text, payload.content, payload.text,
              payload.message_content, payload.messageContent,
              typeof payload.message === "string" ? payload.message : ""
            ];
            const contentValue = contentCandidates.find(value => typeof value === "string" && value.trim()) || "";
            const content = contentValue.trim().slice(0, 4000);

            const rawAttachments = message.attachments ?? data.attachments ?? payload.attachments ?? [];
            const attachments = (Array.isArray(rawAttachments) ? rawAttachments : [])
              .slice(0, 10)
              .map(item => {
                const source = typeof item === "string" ? { url: item } : (item || {});
                const rawUrl = String(source.url ?? source.attachment_url ?? source.proxy_url ?? "").trim();
                if (!/^https:\/\//i.test(rawUrl)) return null;
                return {
                  url: rawUrl.slice(0, 2000),
                  filename: String(source.filename ?? source.name ?? "").slice(0, 180),
                  content_type: String(source.content_type ?? source.contentType ?? "").slice(0, 120)
                };
              })
              .filter(Boolean);

            if (content || attachments.length) {
              const authorName = String(
                userCandidates.map(user => user.global_name || user.display_name || user.displayName || user.username || user.name).find(Boolean) ||
                (typeof authorValue === "string" ? authorValue : "") ||
                data.author_name || data.username || payload.author_name || payload.username || "Użytkownik Discord"
              ).trim().slice(0, 100) || "Użytkownik Discord";
              const authorId = String(authorIdCandidate || "").trim().slice(0, 40) || null;
              const avatarDirect = userCandidates.map(user =>
                user.avatar_url || user.avatarUrl || user.avatarURL || user.display_avatar_url ||
                user.displayAvatarURL || user.profile_image_url || user.icon_url ||
                (typeof user.avatar === "string" && /^https:\/\//i.test(user.avatar) ? user.avatar : "")
              ).find(Boolean) || data.author_avatar_url || data.avatar_url || payload.author_avatar_url || payload.avatar_url || "";
              let authorAvatarUrl = String(avatarDirect || "").trim();
              const avatarHash = userCandidates.map(user => user.avatar_hash || user.avatarHash ||
                (typeof user.avatar === "string" && /^[a-zA-Z0-9_]+$/.test(user.avatar) ? user.avatar : "")).find(Boolean) || "";
              const guildIdForAvatar = String(message.guild_id ?? message.guildId ?? data.guild_id ?? payload.guild_id ?? "").trim();
              const memberAvatar = String(memberValue && (memberValue.avatar || memberValue.avatar_hash) || "").trim();
              if (!authorAvatarUrl && authorId && avatarHash) {
                const extension = avatarHash.startsWith("a_") ? "gif" : "png";
                authorAvatarUrl = `https://cdn.discordapp.com/avatars/${authorId}/${avatarHash}.${extension}?size=128`;
              }
              if (!authorAvatarUrl && authorId && memberAvatar && /^[a-zA-Z0-9_]+$/.test(memberAvatar) && guildIdForAvatar) {
                authorAvatarUrl = `https://cdn.discordapp.com/guilds/${guildIdForAvatar}/users/${authorId}/avatars/${memberAvatar}.png?size=128`;
              }
              if (!authorAvatarUrl && authorId && /^\d{16,22}$/.test(authorId)) {
                const defaultIndex = Number((BigInt(authorId) >> 22n) % 6n);
                authorAvatarUrl = `https://cdn.discordapp.com/embed/avatars/${defaultIndex}.png`;
              }
              try {
                const avatarUrl = new URL(authorAvatarUrl);
                if (avatarUrl.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(avatarUrl.hostname)) authorAvatarUrl = "";
                else authorAvatarUrl = avatarUrl.href.slice(0, 2000);
              } catch { authorAvatarUrl = ""; }

              const messageId = String(message.id ?? data.message_id ?? payload.message_id ?? "").trim().slice(0, 40) || null;
              const guildId = String(message.guild_id ?? message.guildId ?? data.guild_id ?? payload.guild_id ?? "").trim();
              const timestampValue = message.timestamp ?? message.created_at ?? data.timestamp ?? data.created_at ?? payload.timestamp ?? payload.created_at;
              let createdAt = Date.now();
              if (typeof timestampValue === "number" && Number.isFinite(timestampValue)) {
                createdAt = timestampValue < 1000000000000 ? Math.round(timestampValue * 1000) : Math.round(timestampValue);
              } else if (typeof timestampValue === "string") {
                const parsed = Date.parse(timestampValue);
                if (Number.isFinite(parsed)) createdAt = parsed;
              }
              let messageUrl = String(
                message.url ?? message.jump_url ?? message.jumpUrl ?? data.message_url ?? data.jump_url ??
                payload.message_url ?? payload.jump_url ?? ""
              ).trim();
              if (!/^https:\/\//i.test(messageUrl)) {
                messageUrl = messageId && channelId && guildId
                  ? `https://discord.com/channels/${guildId}/${channelId}/${messageId}`
                  : "";
              }

              await env.DB.prepare(
                "CREATE TABLE IF NOT EXISTS discord_event_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_message_id TEXT UNIQUE, content TEXT NOT NULL, author_name TEXT NOT NULL, author_id TEXT, author_avatar_url TEXT, channel_id TEXT, channel_name TEXT, message_url TEXT, attachments_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, received_at INTEGER NOT NULL)"
              ).run();
              const avatarColumn = await env.DB.prepare("PRAGMA table_info(discord_event_posts)").all();
              if (!(avatarColumn.results || []).some(column => column.name === "author_avatar_url")) {
                await env.DB.prepare("ALTER TABLE discord_event_posts ADD COLUMN author_avatar_url TEXT").run();
              }
              await env.DB.prepare(
                "CREATE INDEX IF NOT EXISTS idx_discord_event_posts_created ON discord_event_posts(created_at DESC, id DESC)"
              ).run();

              if (messageId) {
                await env.DB.prepare(
                  "INSERT INTO discord_event_posts (discord_message_id, content, author_name, author_id, author_avatar_url, channel_id, channel_name, message_url, attachments_json, created_at, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(discord_message_id) DO UPDATE SET content = excluded.content, author_name = excluded.author_name, author_id = excluded.author_id, author_avatar_url = excluded.author_avatar_url, channel_id = excluded.channel_id, channel_name = excluded.channel_name, message_url = excluded.message_url, attachments_json = excluded.attachments_json, created_at = excluded.created_at, received_at = excluded.received_at"
                ).bind(messageId, content, authorName, authorId, authorAvatarUrl || null, channelId || null, channelName.slice(0, 80), messageUrl || null, JSON.stringify(attachments), createdAt, Date.now()).run();
              } else {
                await env.DB.prepare(
                  "INSERT INTO discord_event_posts (discord_message_id, content, author_name, author_id, author_avatar_url, channel_id, channel_name, message_url, attachments_json, created_at, received_at) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                ).bind(content, authorName, authorId, authorAvatarUrl || null, channelId || null, channelName.slice(0, 80), messageUrl || null, JSON.stringify(attachments), createdAt, Date.now()).run();
              }
              await env.DB.prepare(
                "DELETE FROM discord_event_posts WHERE id NOT IN (SELECT id FROM discord_event_posts ORDER BY created_at DESC, id DESC LIMIT 100)"
              ).run();
              boardPostStored = true;
            }
          }
        }
        } catch {
          // Board forwarding must never suppress the existing RuneLite notification trigger.
          boardPostStored = false;
        }
        return Response.json({ success: true, board_post_stored: boardPostStored }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Unable to record Discord announcement." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Mennica Radio RuneLite: publiczny, anonimowy strumień komunikatów.
    // Endpoint nie przyjmuje danych gracza i zwraca wyłącznie gotowe teksty oraz ID zdarzeń.
    if (url.pathname === "/api/radio/plugin/events" && request.method === "GET") {
      try {
        // Utwórz tabelę również przy pierwszym odpytywaniu przez plugin,
        // nawet jeśli heartbeat strony nie zdążył jeszcze jej zainicjalizować.
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_events (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        const rawAfter = Number(url.searchParams.get("after") || 0);
        if (rawAfter === -1) {
          const latest = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS cursor FROM radio_plugin_events").first();
          return Response.json({ events: [], cursor: Number(latest?.cursor || 0) }, {
            headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
          });
        }
        const after = Number.isSafeInteger(rawAfter) && rawAfter >= 0 ? rawAfter : 0;
        const { results } = await env.DB.prepare(
          "SELECT id, message FROM radio_plugin_events WHERE id > ? ORDER BY id ASC LIMIT 50"
        ).bind(after).all();
        const events = results || [];
        const cursor = events.length > 0
          ? Number(events[events.length - 1].id)
          : after;
        return Response.json({ events, cursor }, {
          headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      } catch (err) {
        return Response.json({ error: "Nie udało się pobrać komunikatów Mennica Radio." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Mennica Radio RuneLite: anonymous Discord announcement event stream.
    if (url.pathname === "/api/radio/plugin/discord-events" && request.method === "GET") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_discord_events (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL)").run();
        const rawAfter = Number(url.searchParams.get("after") || 0);
        if (rawAfter === -1) {
          const latest = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS cursor FROM radio_plugin_discord_events").first();
          return Response.json({ events: [], cursor: Number(latest?.cursor || 0) }, {
            headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
          });
        }
        const after = Number.isSafeInteger(rawAfter) && rawAfter >= 0 ? rawAfter : 0;
        const { results } = await env.DB.prepare(
          "SELECT id FROM radio_plugin_discord_events WHERE id > ? ORDER BY id ASC LIMIT 50"
        ).bind(after).all();
        const events = results || [];
        const cursor = events.length > 0 ? Number(events[events.length - 1].id) : after;
        return Response.json({ events, cursor }, {
          headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      } catch (err) {
        return Response.json({ error: "Unable to fetch Discord announcement events." }, {
          status: 500, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      }
    }

    // Discord Events board: isolated WebhookBridge receiver and public read API.
    // WebhookBridge forwards only channels explicitly connected by a server admin.
    // Keep this separate from the radio notification-only Discord endpoints.
    if (url.pathname === "/api/discord/events/webhook" && request.method === "POST") {
      const expectedSecret = env.DISCORD_EVENTS_WEBHOOK_SECRET || "";
      const suppliedSecret = url.searchParams.get("key") || request.headers.get("X-Mennica-Webhook-Key") || "";
      if (!expectedSecret || suppliedSecret !== expectedSecret) {
        return Response.json({ error: "Unauthorized." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }

      try {
        const rawBody = await request.text();
        if (new TextEncoder().encode(rawBody).length > 65536) {
          return Response.json({ error: "Payload is too large." }, { status: 413, headers: { "Cache-Control": "no-store" } });
        }
        const payload = JSON.parse(rawBody);
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          return Response.json({ error: "Invalid webhook payload." }, { status: 400 });
        }

        const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
        const message = data.message && typeof data.message === "object"
          ? data.message
          : (payload.message && typeof payload.message === "object" ? payload.message : data);
        const channelValue = data.channel ?? payload.channel ?? message.channel ?? null;
        const channel = channelValue && typeof channelValue === "object" ? channelValue : {};
        const authorValue = message.author ?? data.author ?? payload.author ?? null;
        const memberValue = message.member ?? data.member ?? payload.member ?? null;
        const userCandidates = [
          authorValue,
          message.user,
          memberValue && memberValue.user,
          data.user,
          data.member && data.member.user,
          payload.user,
          payload.member && payload.member.user
        ].filter(value => value && typeof value === "object");
        const author = userCandidates[0] || {};
        const authorIdCandidate = userCandidates.map(user => user.id).find(value => value != null && String(value).trim())
          ?? data.author_id ?? payload.author_id ?? message.author_id ?? "";

        const channelId = String(
          channel.id ?? message.channel_id ?? message.channelId ?? data.channel_id ?? payload.channel_id ?? ""
        ).trim();
        const channelName = String(
          channel.name || (typeof channelValue === "string" ? channelValue : "") ||
          data.channel_name || payload.channel_name || ""
        ).trim();
        const expectedChannelId = String(env.DISCORD_EVENTS_CHANNEL_ID || "").trim();
        if (expectedChannelId && channelId !== expectedChannelId) {
          return Response.json({ error: "Message is not from the configured events channel." }, { status: 403 });
        }
        if (!expectedChannelId && channelName && channelName.toLocaleLowerCase("en-US") !== "eventy") {
          return Response.json({ error: "Only the Eventy channel is accepted." }, { status: 403 });
        }

        const contentCandidates = [
          message.content, message.text, data.content, data.text, payload.content, payload.text,
          payload.message_content, payload.messageContent,
          typeof payload.message === "string" ? payload.message : ""
        ];
        const contentValue = contentCandidates.find(value => typeof value === "string" && value.trim()) || "";
        const content = contentValue.trim().slice(0, 4000);

        const rawAttachments = message.attachments ?? data.attachments ?? payload.attachments ?? [];
        const attachments = (Array.isArray(rawAttachments) ? rawAttachments : [])
          .slice(0, 10)
          .map(item => {
            const source = typeof item === "string" ? { url: item } : (item || {});
            const rawUrl = String(source.url ?? source.attachment_url ?? source.proxy_url ?? "").trim();
            if (!/^https:\/\//i.test(rawUrl)) return null;
            return {
              url: rawUrl.slice(0, 2000),
              filename: String(source.filename ?? source.name ?? "").slice(0, 180),
              content_type: String(source.content_type ?? source.contentType ?? "").slice(0, 120)
            };
          })
          .filter(Boolean);

        if (!content && attachments.length === 0) {
          return Response.json({ error: "The Discord message has no text or supported attachments." }, { status: 400 });
        }

        const authorName = String(
          userCandidates.map(user => user.global_name || user.display_name || user.displayName || user.username || user.name).find(Boolean) ||
          (typeof authorValue === "string" ? authorValue : "") ||
          data.author_name || data.username || payload.author_name || payload.username || "Użytkownik Discord"
        ).trim().slice(0, 100) || "Użytkownik Discord";
        const authorId = String(authorIdCandidate || "").trim().slice(0, 40) || null;
        const avatarDirect = userCandidates.map(user =>
          user.avatar_url || user.avatarUrl || user.avatarURL || user.display_avatar_url ||
          user.displayAvatarURL || user.profile_image_url || user.icon_url ||
          (typeof user.avatar === "string" && /^https:\/\//i.test(user.avatar) ? user.avatar : "")
        ).find(Boolean) || data.author_avatar_url || data.avatar_url || payload.author_avatar_url || payload.avatar_url || "";
        let authorAvatarUrl = String(avatarDirect || "").trim();
        const avatarHash = userCandidates.map(user => user.avatar_hash || user.avatarHash ||
          (typeof user.avatar === "string" && /^[a-zA-Z0-9_]+$/.test(user.avatar) ? user.avatar : "")).find(Boolean) || "";
        const guildIdForAvatar = String(message.guild_id ?? message.guildId ?? data.guild_id ?? payload.guild_id ?? "").trim();
        const memberAvatar = String(memberValue && (memberValue.avatar || memberValue.avatar_hash) || "").trim();
        if (!authorAvatarUrl && authorId && avatarHash) {
          const extension = avatarHash.startsWith("a_") ? "gif" : "png";
          authorAvatarUrl = `https://cdn.discordapp.com/avatars/${authorId}/${avatarHash}.${extension}?size=128`;
        }
        if (!authorAvatarUrl && authorId && memberAvatar && /^[a-zA-Z0-9_]+$/.test(memberAvatar) && guildIdForAvatar) {
          authorAvatarUrl = `https://cdn.discordapp.com/guilds/${guildIdForAvatar}/users/${authorId}/avatars/${memberAvatar}.png?size=128`;
        }
        if (!authorAvatarUrl && authorId && /^\d{16,22}$/.test(authorId)) {
          const defaultIndex = Number((BigInt(authorId) >> 22n) % 6n);
          authorAvatarUrl = `https://cdn.discordapp.com/embed/avatars/${defaultIndex}.png`;
        }
        try {
          const avatarUrl = new URL(authorAvatarUrl);
          if (avatarUrl.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(avatarUrl.hostname)) authorAvatarUrl = "";
          else authorAvatarUrl = avatarUrl.href.slice(0, 2000);
        } catch { authorAvatarUrl = ""; }
        const messageId = String(message.id ?? data.message_id ?? payload.message_id ?? "").trim().slice(0, 40) || null;
        const guildId = String(message.guild_id ?? message.guildId ?? data.guild_id ?? payload.guild_id ?? "").trim();
        const timestampValue = message.timestamp ?? message.created_at ?? data.timestamp ?? data.created_at ?? payload.timestamp ?? payload.created_at;
        let createdAt = Date.now();
        if (typeof timestampValue === "number" && Number.isFinite(timestampValue)) {
          createdAt = timestampValue < 1000000000000 ? Math.round(timestampValue * 1000) : Math.round(timestampValue);
        } else if (typeof timestampValue === "string") {
          const parsed = Date.parse(timestampValue);
          if (Number.isFinite(parsed)) createdAt = parsed;
        }

        let messageUrl = String(
          message.url ?? message.jump_url ?? message.jumpUrl ?? data.message_url ?? data.jump_url ??
          payload.message_url ?? payload.jump_url ?? ""
        ).trim();
        if (!/^https:\/\//i.test(messageUrl)) {
          messageUrl = messageId && channelId && guildId
            ? `https://discord.com/channels/${guildId}/${channelId}/${messageId}`
            : "";
        }

        await env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS discord_event_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_message_id TEXT UNIQUE, content TEXT NOT NULL, author_name TEXT NOT NULL, author_id TEXT, author_avatar_url TEXT, channel_id TEXT, channel_name TEXT, message_url TEXT, attachments_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, received_at INTEGER NOT NULL)"
        ).run();
        const avatarColumn = await env.DB.prepare("PRAGMA table_info(discord_event_posts)").all();
        if (!(avatarColumn.results || []).some(column => column.name === "author_avatar_url")) {
          await env.DB.prepare("ALTER TABLE discord_event_posts ADD COLUMN author_avatar_url TEXT").run();
        }
        await env.DB.prepare(
          "CREATE INDEX IF NOT EXISTS idx_discord_event_posts_created ON discord_event_posts(created_at DESC, id DESC)"
        ).run();

        if (messageId) {
          await env.DB.prepare(
            "INSERT INTO discord_event_posts (discord_message_id, content, author_name, author_id, author_avatar_url, channel_id, channel_name, message_url, attachments_json, created_at, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(discord_message_id) DO UPDATE SET content = excluded.content, author_name = excluded.author_name, author_id = excluded.author_id, author_avatar_url = excluded.author_avatar_url, channel_id = excluded.channel_id, channel_name = excluded.channel_name, message_url = excluded.message_url, attachments_json = excluded.attachments_json, created_at = excluded.created_at, received_at = excluded.received_at"
          ).bind(messageId, content, authorName, authorId, authorAvatarUrl || null, channelId || null, channelName || null, messageUrl || null, JSON.stringify(attachments), createdAt, Date.now()).run();
        } else {
          await env.DB.prepare(
            "INSERT INTO discord_event_posts (discord_message_id, content, author_name, author_id, author_avatar_url, channel_id, channel_name, message_url, attachments_json, created_at, received_at) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          ).bind(content, authorName, authorId, authorAvatarUrl || null, channelId || null, channelName || null, messageUrl || null, JSON.stringify(attachments), createdAt, Date.now()).run();
        }

        await env.DB.prepare(
          "DELETE FROM discord_event_posts WHERE id NOT IN (SELECT id FROM discord_event_posts ORDER BY created_at DESC, id DESC LIMIT 100)"
        ).run();

        return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Unable to store Discord event." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Public feed for the OSRS-style Events noticeboard on the Home tab.
    if (url.pathname === "/api/discord/events" && request.method === "GET") {
      try {
        await env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS discord_event_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_message_id TEXT UNIQUE, content TEXT NOT NULL, author_name TEXT NOT NULL, author_id TEXT, author_avatar_url TEXT, channel_id TEXT, channel_name TEXT, message_url TEXT, attachments_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, received_at INTEGER NOT NULL)"
        ).run();
        const avatarColumn = await env.DB.prepare("PRAGMA table_info(discord_event_posts)").all();
        if (!(avatarColumn.results || []).some(column => column.name === "author_avatar_url")) {
          await env.DB.prepare("ALTER TABLE discord_event_posts ADD COLUMN author_avatar_url TEXT").run();
        }
        await env.DB.prepare(
          "CREATE INDEX IF NOT EXISTS idx_discord_event_posts_created ON discord_event_posts(created_at DESC, id DESC)"
        ).run();
        const requestedLimit = Number(url.searchParams.get("limit") || 20);
        const limit = Number.isInteger(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 20;
        const { results } = await env.DB.prepare(
          "SELECT id, discord_message_id AS message_id, content, author_name, author_id, author_avatar_url, channel_name, message_url, attachments_json, created_at FROM discord_event_posts ORDER BY created_at DESC, id DESC LIMIT ?"
        ).bind(limit).all();
        const events = (results || []).map(row => {
          let attachments = [];
          try { attachments = JSON.parse(row.attachments_json || "[]"); } catch {}
          return {
            id: row.id,
            message_id: row.message_id,
            content: row.content,
            author_name: row.author_name,
            author_id: row.author_id,
            author_avatar_url: row.author_avatar_url,
            channel_name: row.channel_name,
            message_url: row.message_url,
            attachments,
            created_at: row.created_at
          };
        });
        return Response.json({ events }, { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
      } catch (err) {
        return Response.json({ error: "Unable to fetch Discord events." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Browser playback telemetry used to animate the RuneLite track-title overlay.
    if (url.pathname === "/api/radio/plugin/track-progress" && request.method === "POST") {
      try {
        const origin = request.headers.get("Origin") || "";
        if (!origin || origin !== url.origin) {
          return Response.json({ error: "Track progress must be sent from the Mennica website." }, { status: 403, headers: { "Cache-Control": "no-store" } });
        }
        const body = await request.json();
        const videoId = String(body.videoId || "");
        const startedAt = Number(body.startedAt);
        const duration = Number(body.duration);
        const currentTime = Number(body.currentTime);
        const playing = body.playing === true;
        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)
          || !Number.isSafeInteger(startedAt) || startedAt <= 0
          || !Number.isFinite(duration) || duration <= 0 || duration > 86400
          || !Number.isFinite(currentTime) || currentTime < 0 || currentTime > duration + 5) {
          return Response.json({ error: "Invalid track progress." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const current = await env.DB.prepare(
          "SELECT video_id AS videoId, started_at AS startedAt FROM radio_state WHERE id = 1"
        ).first();
        if (!current || current.videoId !== videoId || Number(current.startedAt) !== startedAt) {
          return Response.json({ success: false, stale: true }, { status: 409, headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_track_progress (id INTEGER PRIMARY KEY CHECK(id = 1), video_id TEXT NOT NULL, started_at INTEGER NOT NULL, duration REAL NOT NULL, current_time REAL NOT NULL, playing INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare(
          "INSERT INTO radio_plugin_track_progress (id, video_id, started_at, duration, current_time, playing, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET video_id = excluded.video_id, started_at = excluded.started_at, duration = excluded.duration, current_time = excluded.current_time, playing = excluded.playing, updated_at = excluded.updated_at"
        ).bind(videoId, startedAt, duration, currentTime, playing ? 1 : 0, Date.now()).run();
        return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Unable to save current track progress." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Mennica Radio RuneLite: current track title and live playback progress.
    if (url.pathname === "/api/radio/plugin/current-track" && request.method === "GET") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_track_progress (id INTEGER PRIMARY KEY CHECK(id = 1), video_id TEXT NOT NULL, started_at INTEGER NOT NULL, duration REAL NOT NULL, current_time REAL NOT NULL, playing INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
        const current = await env.DB.prepare(
          "SELECT s.video_id AS videoId, s.started_at AS startedAt, q.title AS title, p.duration AS duration, p.current_time AS currentTime, p.playing AS playing, p.updated_at AS progressUpdatedAt FROM radio_state s LEFT JOIN radio_queue q ON q.id = s.current_queue_id LEFT JOIN radio_plugin_track_progress p ON p.id = 1 AND p.video_id = s.video_id AND p.started_at = s.started_at WHERE s.id = 1"
        ).first();
        return Response.json({
          videoId: current?.videoId || null,
          startedAt: current?.startedAt || null,
          title: current?.title || null,
          duration: current?.duration || null,
          currentTime: current?.currentTime || 0,
          playing: current?.playing === 1,
          progressUpdatedAt: current?.progressUpdatedAt || null
        }, {
          headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      } catch (err) {
        return Response.json({ error: "Unable to read current track." }, {
          status: 500, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      }
    }

    // Mennica Radio RuneLite: opt-in stream of per-listener count announcements.
    if (url.pathname === "/api/radio/plugin/listener-events" && request.method === "GET") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_listener_events (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        const rawAfter = Number(url.searchParams.get("after") || 0);
        if (rawAfter === -1) {
          const latest = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS cursor FROM radio_plugin_listener_events").first();
          return Response.json({ events: [], cursor: Number(latest?.cursor || 0) }, {
            headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
          });
        }
        const after = Number.isSafeInteger(rawAfter) && rawAfter >= 0 ? rawAfter : 0;
        const { results } = await env.DB.prepare(
          "SELECT id, message FROM radio_plugin_listener_events WHERE id > ? ORDER BY id ASC LIMIT 50"
        ).bind(after).all();
        const events = results || [];
        const cursor = events.length > 0 ? Number(events[events.length - 1].id) : after;
        return Response.json({ events, cursor }, {
          headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
        });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie pobrac informacji o liczbie sluchaczy." }, {
          status: 500, headers: { "Cache-Control": "no-store" }
        });
      }
    }

    // Pair RuneLite with the active browser listener session.
    if (url.pathname === "/api/radio/plugin/pair/start" && request.method === "POST") {
      try {
        const body = await request.json();
        const code = String(body.code || "");
        const tokenHash = String(body.tokenHash || "");
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(code) || !/^[a-f0-9]{64}$/.test(tokenHash)) {
          return Response.json({ error: "Invalid pairing request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_pair_requests (code_hash TEXT PRIMARY KEY, token_hash TEXT NOT NULL, confirmed_client_id TEXT, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_pairings (token_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        const now = Date.now();
        await env.DB.prepare("DELETE FROM radio_plugin_pair_requests WHERE expires_at <= ?").bind(now).run();
        await env.DB.prepare("INSERT INTO radio_plugin_pair_requests (code_hash, token_hash, confirmed_client_id, expires_at, created_at) VALUES (?, ?, NULL, ?, ?)").bind(await sha256(code), tokenHash, now + 300000, now).run();
        return Response.json({ success: true, expiresAt: now + 300000 }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Could not start RuneLite pairing." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/api/radio/plugin/pair/confirm" && request.method === "POST") {
      try {
        const origin = request.headers.get("Origin") || "";
        if (!origin || origin !== url.origin) {
          return Response.json({ error: "Pairing must be confirmed from the Mennica website." }, { status: 403, headers: { "Cache-Control": "no-store" } });
        }
        const body = await request.json();
        const code = String(body.code || "");
        const clientId = String(body.clientId || "");
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(code) || !/^[a-zA-Z0-9_-]{12,80}$/.test(clientId)) {
          return Response.json({ error: "Invalid pairing confirmation." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const now = Date.now();
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(clientId, now - 45000).first();
        if (!listener) {
          return Response.json({ error: "Turn on the radio on the website before connecting RuneLite." }, { status: 403, headers: { "Cache-Control": "no-store" } });
        }
        const codeHash = await sha256(code);
        const pairing = await env.DB.prepare("SELECT token_hash FROM radio_plugin_pair_requests WHERE code_hash = ? AND expires_at > ?").bind(codeHash, now).first();
        if (!pairing) {
          return Response.json({ error: "Pairing code expired. Start the connection again in RuneLite." }, { status: 410, headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("INSERT INTO radio_plugin_pairings (token_hash, client_id, created_at) VALUES (?, ?, ?) ON CONFLICT(token_hash) DO UPDATE SET client_id = excluded.client_id, created_at = excluded.created_at").bind(pairing.token_hash, clientId, now).run();
        await env.DB.prepare("UPDATE radio_plugin_pair_requests SET confirmed_client_id = ? WHERE code_hash = ? AND expires_at > ?").bind(clientId, codeHash, now).run();
        return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Could not confirm RuneLite pairing." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/api/radio/plugin/pair/status" && request.method === "GET") {
      try {
        const codeHash = String(url.searchParams.get("codeHash") || "");
        if (!/^[a-f0-9]{64}$/.test(codeHash)) return Response.json({ error: "Invalid pairing request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        const now = Date.now();
        const pairing = await env.DB.prepare("SELECT confirmed_client_id, expires_at FROM radio_plugin_pair_requests WHERE code_hash = ?").bind(codeHash).first();
        if (!pairing || Number(pairing.expires_at) <= now) {
          await env.DB.prepare("DELETE FROM radio_plugin_pair_requests WHERE code_hash = ?").bind(codeHash).run();
          return Response.json({ expired: true }, { status: 410, headers: { "Cache-Control": "no-store" } });
        }
        if (!pairing.confirmed_client_id) return Response.json({ confirmed: false }, { headers: { "Cache-Control": "no-store" } });
        await env.DB.prepare("DELETE FROM radio_plugin_pair_requests WHERE code_hash = ?").bind(codeHash).run();
        return Response.json({ confirmed: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Could not check RuneLite pairing." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // RuneLite checks whether its paired browser profile currently has an active radio listener.
    if (url.pathname === "/api/radio/plugin/status" && request.method === "POST") {
      try {
        const body = await request.json();
        const token = String(body.token || "");
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
          return Response.json({ paired: false, active: false }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_plugin_pairings (token_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
        const pairing = await env.DB.prepare("SELECT client_id FROM radio_plugin_pairings WHERE token_hash = ?").bind(await sha256(token)).first();
        if (!pairing) return Response.json({ paired: false, active: false }, { headers: { "Cache-Control": "no-store" } });
        const now = Date.now();
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(pairing.client_id, now - 45000).first();
        const current = await env.DB.prepare("SELECT video_id, started_at FROM radio_state WHERE id = 1").first();
        return Response.json({
          paired: true,
          active: !!listener,
          videoId: current?.video_id || null,
          startedAt: current?.started_at || null
        }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ paired: false, active: false }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // RuneLite reads the authoritative vote state for the paired listener and current track.
    if (url.pathname === "/api/radio/plugin/skip-status" && request.method === "POST") {
      try {
        const body = await request.json();
        const token = String(body.token || "");
        const videoId = String(body.videoId || "");
        const startedAt = Number(body.startedAt);
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || !Number.isFinite(startedAt)) {
          return Response.json({ error: "Invalid RuneLite skip-status request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const now = Date.now();
        const tokenHash = await sha256(token);
        const pairing = await env.DB.prepare("SELECT client_id FROM radio_plugin_pairings WHERE token_hash = ?").bind(tokenHash).first();
        if (!pairing) return Response.json({ active: false, votes: 0, listeners: 0, voted: false }, { headers: { "Cache-Control": "no-store" } });
        const clientId = String(pairing.client_id || "");
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(clientId, now - 45000).first();
        if (!listener) return Response.json({ active: false, votes: 0, listeners: 0, voted: false }, { headers: { "Cache-Control": "no-store" } });
        const current = await env.DB.prepare("SELECT video_id, started_at FROM radio_state WHERE id = 1").first();
        if (!current?.video_id || current.video_id !== videoId || Number(current.started_at) !== startedAt) {
          return Response.json({ active: true, votes: 0, listeners: 0, voted: false, trackChanged: true }, { headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_skip_votes (client_id TEXT NOT NULL, video_id TEXT NOT NULL, started_at INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, video_id, started_at))").run();
        await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_skip_votes_track ON radio_skip_votes(video_id, started_at)").run();
        const counts = await env.DB.prepare(
          "SELECT (SELECT COUNT(*) FROM radio_listeners WHERE last_seen >= ?) AS listeners, (SELECT COUNT(*) FROM radio_skip_votes WHERE video_id = ? AND started_at = ?) AS votes, (SELECT COUNT(*) FROM radio_skip_votes WHERE client_id = ? AND video_id = ? AND started_at = ?) AS own_vote"
        ).bind(now - 45000, videoId, startedAt, clientId, videoId, startedAt).first();
        return Response.json({
          active: true,
          votes: Number(counts?.votes || 0),
          listeners: Number(counts?.listeners || 0),
          voted: Number(counts?.own_vote || 0) > 0
        }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Could not read RuneLite SKIP status." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // RuneLite SKIP resolves its paired browser session, then uses the same vote row as the website.
    if (url.pathname === "/api/radio/plugin/skip" && request.method === "POST") {
      await ensureRadioBanTables();
      try {
        const body = await request.json();
        const token = String(body.token || "");
        const videoId = String(body.videoId || "");
        const startedAt = Number(body.startedAt);
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || !Number.isFinite(startedAt)) {
          return Response.json({ error: "Invalid RuneLite skip request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        const now = Date.now();
        const tokenHash = await sha256(token);
        const pairing = await env.DB.prepare("SELECT client_id FROM radio_plugin_pairings WHERE token_hash = ?").bind(tokenHash).first();
        if (!pairing) return Response.json({ error: "Connect RuneLite to the Mennica website first." }, { status: 403, headers: { "Cache-Control": "no-store" } });
        const clientId = String(pairing.client_id || "");
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(clientId, now - 45000).first();
        if (!listener) return Response.json({ error: "Keep the Mennica website open and the radio turned on to vote." }, { status: 403, headers: { "Cache-Control": "no-store" } });
        const current = await env.DB.prepare("SELECT current_queue_id, video_id, started_at FROM radio_state WHERE id = 1").first();
        if (!current?.video_id || current.video_id !== videoId || Number(current.started_at) !== startedAt) {
          return Response.json({ error: "The track has changed. Refresh the vote." }, { status: 409, headers: { "Cache-Control": "no-store" } });
        }
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_skip_votes (client_id TEXT NOT NULL, video_id TEXT NOT NULL, started_at INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, video_id, started_at))").run();
        await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_skip_votes_track ON radio_skip_votes(video_id, started_at)").run();
        await env.DB.prepare("DELETE FROM radio_skip_votes WHERE client_id NOT IN (SELECT client_id FROM radio_listeners WHERE last_seen >= ?)").bind(now - 45000).run();
        await env.DB.prepare("INSERT OR IGNORE INTO radio_skip_votes (client_id, video_id, started_at, voted_at) VALUES (?, ?, ?, ?)").bind(clientId, videoId, startedAt, now).run();
        const counts = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM radio_listeners WHERE last_seen >= ?) AS listeners, (SELECT COUNT(*) FROM radio_skip_votes WHERE video_id = ? AND started_at = ?) AS votes").bind(now - 45000, videoId, startedAt).first();
        const listeners = Number(counts?.listeners || 0), votes = Number(counts?.votes || 0);
        let skipped = false;
        if (listeners > 0 && votes >= listeners) {
          const next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
          const changed = await env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, next?.video_id || null, next ? now : null, now, videoId, startedAt).run();
          if (Number(changed.meta?.changes || 0) > 0) {
            await env.DB.batch([
              env.DB.prepare("UPDATE radio_queue SET status = 'played' WHERE id = ?").bind(current.current_queue_id),
              env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ?").bind(next?.id || -1),
              env.DB.prepare("DELETE FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(videoId, startedAt)
            ]);
            skipped = true;
          }
        }
        return Response.json({ success: true, votes, listeners, skipped }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Could not process RuneLite SKIP vote." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Mennica Radio: unanimous SKIP vote for the current track.
    if (url.pathname === "/api/radio/skip" && request.method === "POST") {
      await ensureRadioBanTables();
      try {
        const body = await request.json();
        const clientId = String(body.clientId || "");
        const videoId = String(body.videoId || "");
        const startedAt = Number(body.startedAt);
        if (!/^[a-zA-Z0-9_-]{12,80}$/.test(clientId)) return Response.json({ error: "Nieprawidłowy identyfikator słuchacza." }, { status: 400 });
        const now = Date.now();
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(clientId, now - 45000).first();
        if (!listener) return Response.json({ error: "Włącz radio, aby zagłosować." }, { status: 403 });
        const current = await env.DB.prepare("SELECT current_queue_id, video_id, started_at FROM radio_state WHERE id = 1").first();
        if (!current?.video_id || current.video_id !== videoId || Number(current.started_at) !== startedAt) return Response.json({ error: "Utwór zdążył się zmienić. Odświeżono głosowanie." }, { status: 409 });
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_skip_votes (client_id TEXT NOT NULL, video_id TEXT NOT NULL, started_at INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, video_id, started_at))").run();
        await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_skip_votes_track ON radio_skip_votes(video_id, started_at)").run();
        await env.DB.prepare("DELETE FROM radio_skip_votes WHERE client_id NOT IN (SELECT client_id FROM radio_listeners WHERE last_seen >= ?)").bind(now - 45000).run();
        await env.DB.prepare("INSERT OR IGNORE INTO radio_skip_votes (client_id, video_id, started_at, voted_at) VALUES (?, ?, ?, ?)").bind(clientId, videoId, startedAt, now).run();
        const counts = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM radio_listeners WHERE last_seen >= ?) AS listeners, (SELECT COUNT(*) FROM radio_skip_votes WHERE video_id = ? AND started_at = ?) AS votes").bind(now - 45000, videoId, startedAt).first();
        const listeners = Number(counts?.listeners || 0), votes = Number(counts?.votes || 0);
        let skipped = false;
        if (listeners > 0 && votes >= listeners) {
          const next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
          const changed = await env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, next?.video_id || null, next ? now : null, now, videoId, startedAt).run();
          if (Number(changed.meta?.changes || 0) > 0) {
            await env.DB.batch([
              env.DB.prepare("UPDATE radio_queue SET status = 'played' WHERE id = ?").bind(current.current_queue_id),
              env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ?").bind(next?.id || -1),
              env.DB.prepare("DELETE FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(videoId, startedAt)
            ]);
            skipped = true;
          }
        }
        return Response.json({ success: true, votes, listeners, skipped }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        const message = String(err?.message || err);
        if (/no such table:\s*radio_skip_votes/i.test(message)) {
          return Response.json({ error: "Nie udało się przygotować tabeli głosów SKIP w D1: " + message }, { status: 503 });
        }
        return Response.json({ error: "Nie udało się przetworzyć głosu SKIP: " + message }, { status: 500 });
      }
    }

    // Mennica Radio: unanimous vote to remove one queued track without interrupting playback.
    if (url.pathname === "/api/radio/queue-skip" && request.method === "POST") {
      try {
        const body = await request.json();
        const clientId = String(body.clientId || "");
        const queueId = Number(body.queueId);
        if (!/^[a-zA-Z0-9_-]{12,80}$/.test(clientId)) return Response.json({ error: "Nieprawidłowy identyfikator słuchacza." }, { status: 400 });
        if (!Number.isSafeInteger(queueId) || queueId <= 0) return Response.json({ error: "Nieprawidłowy utwór w kolejce." }, { status: 400 });
        const now = Date.now();
        await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(now - 45000).run();
        const listener = await env.DB.prepare("SELECT client_id FROM radio_listeners WHERE client_id = ? AND last_seen >= ?").bind(clientId, now - 45000).first();
        if (!listener) return Response.json({ error: "Włącz radio, aby zagłosować." }, { status: 403 });
        const queued = await env.DB.prepare("SELECT id FROM radio_queue WHERE id = ? AND status = 'queued'").bind(queueId).first();
        if (!queued) return Response.json({ error: "Tego utworu nie ma już w kolejce." }, { status: 409 });
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_queue_skip_votes (client_id TEXT NOT NULL, queue_id INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, queue_id))").run();
        await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_queue_skip_votes_queue ON radio_queue_skip_votes(queue_id)").run();
        await env.DB.prepare("DELETE FROM radio_queue_skip_votes WHERE queue_id = ? AND client_id NOT IN (SELECT client_id FROM radio_listeners WHERE last_seen >= ?)").bind(queueId, now - 45000).run();
        await env.DB.prepare("INSERT OR IGNORE INTO radio_queue_skip_votes (client_id, queue_id, voted_at) VALUES (?, ?, ?)").bind(clientId, queueId, now).run();
        const counts = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM radio_listeners WHERE last_seen >= ?) AS listeners, (SELECT COUNT(*) FROM radio_queue_skip_votes WHERE queue_id = ?) AS votes").bind(now - 45000, queueId).first();
        const listeners = Number(counts?.listeners || 0), votes = Number(counts?.votes || 0);
        let removed = false;
        if (listeners > 0 && votes >= listeners) {
          const result = await env.DB.prepare("DELETE FROM radio_queue WHERE id = ? AND status = 'queued'").bind(queueId).run();
          if (Number(result.meta?.changes || 0) > 0) {
            await env.DB.prepare("DELETE FROM radio_queue_skip_votes WHERE queue_id = ?").bind(queueId).run();
            removed = true;
          }
        }
        return Response.json({ success: true, votes, listeners, removed }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udało się przetworzyć głosu SKIP kolejki: " + String(err?.message || err) }, { status: 500 });
      }
    }


    // Clue chest wallet: browser-bound balance, capped at three skips.
    if (url.pathname === "/api/clue/balance" && request.method === "GET") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS clue_skip_balances (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare("ALTER TABLE clue_skip_balances ADD COLUMN hard_balance INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
        let token = cookieValue(request, "__Host-clue_wallet");
        const fresh = !/^[a-f0-9]{64}$/.test(token);
        if (fresh) token = toHex(crypto.getRandomValues(new Uint8Array(32)));
        const tokenHash = await sha256(token);
        await env.DB.prepare("INSERT OR IGNORE INTO clue_skip_balances (token_hash, balance, updated_at) VALUES (?, 0, ?)").bind(tokenHash, Date.now()).run();
        const row = await env.DB.prepare("SELECT balance, hard_balance FROM clue_skip_balances WHERE token_hash = ?").bind(tokenHash).first();
        const headers = { "Cache-Control": "no-store" };
        if (fresh) headers["Set-Cookie"] = "__Host-clue_wallet=" + token + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000";
        return Response.json({ balance: Number(row?.balance || 0), hardBalance: Number(row?.hard_balance || 0) }, { headers });
      } catch (err) { return Response.json({ error: "Nie udało się pobrać skipów: " + String(err?.message || err) }, { status: 500 }); }
    }
    if (url.pathname === "/api/clue/draw" && request.method === "POST") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS clue_skip_balances (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare("ALTER TABLE clue_skip_balances ADD COLUMN hard_balance INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
        const token = cookieValue(request, "__Host-clue_wallet");
        // Wallet musi być wcześniej zainicjalizowany przez /api/clue/balance.
        // Nie twórz nowego tokenu w trakcie losowania — unikamy wyścigu Set-Cookie,
        // który mógł przypisać nagrodę do innego tokenu niż zapisany w przeglądarce.
        if (!/^[a-f0-9]{64}$/.test(token)) return Response.json({ error: "Trwa inicjalizacja portfela. Odśwież saldo i spróbuj ponownie." }, { status: 409, headers: { "Cache-Control": "no-store" } });
        const tokenHash = await sha256(token);
        await env.DB.prepare("INSERT OR IGNORE INTO clue_skip_balances (token_hash, balance, updated_at) VALUES (?, 0, ?)").bind(tokenHash, Date.now()).run();
        const body = await request.json().catch(() => ({}));
        const hardChest = body.chest === "hard";
        const drawRange = hardChest ? 5 : 10;
        // Losowanie testowe: skrzynia podstawowa 1–10, hard 1–5.
        const limit = Math.floor(0x100000000 / drawRange) * drawRange;
        const value = new Uint32Array(1);
        do { crypto.getRandomValues(value); } while (value[0] >= limit);
        const number = (value[0] % drawRange) + 1;
        let awarded = false;
        const won = hardChest ? number === 5 : number === 7;
        if (won) {
          const result = hardChest
            ? await env.DB.prepare("UPDATE clue_skip_balances SET hard_balance = MIN(1, hard_balance + 1), updated_at = ? WHERE token_hash = ? AND hard_balance < 1").bind(Date.now(), tokenHash).run()
            : await env.DB.prepare("UPDATE clue_skip_balances SET balance = MIN(3, balance + 1), updated_at = ? WHERE token_hash = ? AND balance < 3").bind(Date.now(), tokenHash).run();
          awarded = Number(result.meta?.changes || 0) > 0;
        }
        const row = await env.DB.prepare("SELECT balance, hard_balance FROM clue_skip_balances WHERE token_hash = ?").bind(tokenHash).first();
        return Response.json({ success: true, number, won, awarded, balance: Number(row?.balance || 0), hardBalance: Number(row?.hard_balance || 0) }, { headers: { "Set-Cookie": "__Host-clue_wallet=" + token + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000", "Cache-Control": "no-store" } });
      } catch (err) { return Response.json({ error: "Nie udało się otworzyć skrzyni: " + String(err?.message || err) }, { status: 500 }); }
    }
    if (url.pathname === "/api/clue/use" && request.method === "POST") {
      try {
        const token = cookieValue(request, "__Host-clue_wallet");
        if (!/^[a-f0-9]{64}$/.test(token)) return Response.json({ error: "Nie masz dostępnego skipa." }, { status: 403 });
        const body = await request.json();
        const action = String(body.action || "");
        const source = String(body.source || "chest");
        if (source !== "chest") return Response.json({ error: "Nieprawidłowe źródło skipa." }, { status: 400 });
        if (action !== "remove" && action !== "skip") return Response.json({ error: "Nieznana operacja skipa." }, { status: 400 });
        const tokenHash = await sha256(token);
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS clue_skip_balances (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare("ALTER TABLE clue_skip_balances ADD COLUMN hard_balance INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
        const spendSkip = async () => {
          let result = await env.DB.prepare("UPDATE clue_skip_balances SET balance = balance - 1, updated_at = ? WHERE token_hash = ? AND balance > 0").bind(Date.now(), tokenHash).run();
          if (Number(result.meta?.changes || 0)) return "balance";
          result = await env.DB.prepare("UPDATE clue_skip_balances SET hard_balance = hard_balance - 1, updated_at = ? WHERE token_hash = ? AND hard_balance > 0").bind(Date.now(), tokenHash).run();
          return Number(result.meta?.changes || 0) ? "hard_balance" : "";
        };
        const refundSkip = async (column) => {
          const sql = column === "hard_balance"
            ? "UPDATE clue_skip_balances SET hard_balance = MIN(1, hard_balance + 1), updated_at = ? WHERE token_hash = ?"
            : "UPDATE clue_skip_balances SET balance = MIN(3, balance + 1), updated_at = ? WHERE token_hash = ?";
          await env.DB.prepare(sql).bind(Date.now(), tokenHash).run();
        };
        let queueId = 0, state = null, next = null;
        if (action === "remove") {
          queueId = Number(body.queueId);
          if (!Number.isSafeInteger(queueId) || queueId <= 0) return Response.json({ error: "Nieprawidłowy utwór." }, { status: 400 });
          const queued = await env.DB.prepare("SELECT id FROM radio_queue WHERE id = ? AND status = 'queued'").bind(queueId).first();
          if (!queued) return Response.json({ error: "Tego utworu nie ma już w kolejce." }, { status: 409 });
        } else {
          await ensureRadioBanTables();
          state = await env.DB.prepare("SELECT current_queue_id, video_id, started_at FROM radio_state WHERE id = 1").first();
          if (!state?.video_id) return Response.json({ error: "Nie ma aktualnie odtwarzanego utworu." }, { status: 409 });
          next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
        }
        const spentColumn = await spendSkip();
        if (!spentColumn) return Response.json({ error: "Nie masz dostępnego skipa." }, { status: 403 });
        if (action === "remove") {
          const removed = await env.DB.prepare("DELETE FROM radio_queue WHERE id = ? AND status = 'queued'").bind(queueId).run();
          if (!Number(removed.meta?.changes || 0)) {
            await refundSkip(spentColumn);
            return Response.json({ error: "Utwór zdążył zniknąć z kolejki. Skip nie został zużyty." }, { status: 409 });
          }
          await env.DB.prepare("DELETE FROM radio_queue_skip_votes WHERE queue_id = ?").bind(queueId).run();
        } else {
          const now = Date.now();
          const changed = await env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, next?.video_id || null, next ? now : null, now, state.video_id, state.started_at).run();
          if (!Number(changed.meta?.changes || 0)) {
            await refundSkip(spentColumn);
            return Response.json({ error: "Utwór zdążył się zmienić. Skip nie został zużyty." }, { status: 409 });
          }
          await env.DB.batch([
            env.DB.prepare("UPDATE radio_queue SET status = 'played' WHERE id = ?").bind(state.current_queue_id),
            env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ?").bind(next?.id || -1),
            env.DB.prepare("DELETE FROM radio_skip_votes"),
            env.DB.prepare("DELETE FROM radio_queue_skip_votes")
          ]);
        }
        const row = await env.DB.prepare("SELECT balance, hard_balance FROM clue_skip_balances WHERE token_hash = ?").bind(tokenHash).first();
        return Response.json({ success: true, balance: Number(row?.balance || 0), hardBalance: Number(row?.hard_balance || 0) }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udało się wykorzystać skipa: " + String(err?.message || err) }, { status: 500 });
      }
    }

    // Mennica Radio: wspolna kolejka YouTube i zsynchronizowany stan utworu
    if (url.pathname === "/api/radio") {
      await ensureRadioBanTables();
      if (request.method === "GET") {
        try {
          const state = await env.DB.prepare(
            "SELECT s.current_queue_id, s.video_id, s.started_at, q.title, q.thumbnail_url, q.requested_by FROM radio_state s LEFT JOIN radio_queue q ON q.id = s.current_queue_id WHERE s.id = 1"
          ).first();
          const walletToken = cookieValue(request, "__Host-clue_wallet");
          let clueSkipBalance = 0, clueStandardSkipBalance = 0, clueHardSkipBalance = 0;
          if (/^[a-f0-9]{64}$/.test(walletToken)) {
            await env.DB.prepare("CREATE TABLE IF NOT EXISTS clue_skip_balances (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
        await env.DB.prepare("ALTER TABLE clue_skip_balances ADD COLUMN hard_balance INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
            const wallet = await env.DB.prepare("SELECT balance, hard_balance FROM clue_skip_balances WHERE token_hash = ?").bind(await sha256(walletToken)).first();
            clueStandardSkipBalance = Number(wallet?.balance || 0); clueHardSkipBalance = Number(wallet?.hard_balance || 0); clueSkipBalance = clueStandardSkipBalance + clueHardSkipBalance;
          }
          const clientId = String(url.searchParams.get("clientId") || "");
          await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_queue_skip_votes (client_id TEXT NOT NULL, queue_id INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, queue_id))").run();
          await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_queue_skip_votes_queue ON radio_queue_skip_votes(queue_id)").run();
          const { results: queue } = await env.DB.prepare(
            "SELECT q.id, q.video_id AS videoId, q.title, q.thumbnail_url AS thumbnailUrl, q.requested_by AS requestedBy, q.created_at AS createdAt, (SELECT COUNT(*) FROM radio_queue_skip_votes v WHERE v.queue_id = q.id) AS skipVoteCount, EXISTS(SELECT 1 FROM radio_queue_skip_votes v WHERE v.queue_id = q.id AND v.client_id = ?) AS skipVotedByMe FROM radio_queue q WHERE q.status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = q.video_id) ORDER BY q.id ASC LIMIT 30"
          ).bind(clientId).all();
          await env.DB.prepare("DELETE FROM radio_listeners WHERE last_seen < ?").bind(Date.now() - 45000).run();
          const now = Date.now();
          const listeners = await env.DB.prepare("SELECT COUNT(*) AS count FROM radio_listeners WHERE last_seen >= ?").bind(now - 45000).first();
          const listenerCount = Number(listeners?.count || 0);
          await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_listener_status (id INTEGER PRIMARY KEY CHECK(id = 1), has_listeners INTEGER NOT NULL DEFAULT 1)").run();
          await env.DB.prepare("INSERT OR IGNORE INTO radio_listener_status (id, has_listeners) VALUES (1, 1)").run();
          const previous = await env.DB.prepare("SELECT has_listeners FROM radio_listener_status WHERE id = 1").first();
          if (listenerCount === 0 && Number(previous?.has_listeners ?? 1) === 1) {
            await env.DB.batch([
              env.DB.prepare("DELETE FROM radio_queue"),
              env.DB.prepare("UPDATE radio_state SET current_queue_id = NULL, video_id = NULL, started_at = NULL, updated_at = ? WHERE id = 1").bind(now)
            ]);
            await env.DB.prepare("DELETE FROM radio_skip_votes").run().catch(() => {});
            await env.DB.prepare("DELETE FROM radio_queue_skip_votes").run().catch(() => {});
          }
          await env.DB.prepare("UPDATE radio_listener_status SET has_listeners = ? WHERE id = 1").bind(listenerCount > 0 ? 1 : 0).run();
          if (listenerCount === 0 && Number(previous?.has_listeners ?? 1) === 1) {
            return Response.json({ state: null, queue: [], listenerCount: 0, skipVoteCount: 0, skipVotedByMe: false, clueSkipBalance, clueStandardSkipBalance, clueHardSkipBalance, serverNow: now }, {
              headers: { "Cache-Control": "no-store" }
            });
          }
          let skipVotes = null, ownVote = null;
          try {
            skipVotes = state?.video_id ? await env.DB.prepare("SELECT COUNT(*) AS count FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(state.video_id, state.started_at).first() : null;
            ownVote = state?.video_id && /^[a-zA-Z0-9_-]{12,80}$/.test(clientId) ? await env.DB.prepare("SELECT 1 AS voted FROM radio_skip_votes WHERE client_id = ? AND video_id = ? AND started_at = ?").bind(clientId, state.video_id, state.started_at).first() : null;
          } catch (voteError) {
            if (!/no such table:\s*radio_skip_votes/i.test(String(voteError?.message || voteError))) throw voteError;
            await env.DB.prepare("CREATE TABLE IF NOT EXISTS radio_skip_votes (client_id TEXT NOT NULL, video_id TEXT NOT NULL, started_at INTEGER NOT NULL, voted_at INTEGER NOT NULL, PRIMARY KEY (client_id, video_id, started_at))").run();
            await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_radio_skip_votes_track ON radio_skip_votes(video_id, started_at)").run();
          }
          return Response.json({ state: state || null, queue, listenerCount: Number(listeners?.count || 0), skipVoteCount: Number(skipVotes?.count || 0), skipVotedByMe: !!ownVote, clueSkipBalance, clueStandardSkipBalance, clueHardSkipBalance, serverNow: now }, {
            headers: { "Cache-Control": "no-store" }
          });
        } catch (err) {
          return Response.json({ error: "Nie udalo sie pobrac radia: " + err.message }, { status: 500 });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          const rawUrl = String(body.url || "").trim();
          const requestedBy = String(body.requestedBy || "").trim().replace(/[<>]/g, "").replace(/\s+/g, " ").slice(0, 20);
          if (requestedBy.length < 2) return Response.json({ error: "Podaj nick (od 2 do 20 znakow), aby dodac utwor." }, { status: 400 });
          let videoId = "";
          try {
            const parsed = new URL(rawUrl);
            if (parsed.hostname === "youtu.be" || parsed.hostname.endsWith(".youtu.be")) videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
            else if (parsed.hostname === "youtube.com" || parsed.hostname.endsWith(".youtube.com") || parsed.hostname === "m.youtube.com") {
              videoId = parsed.searchParams.get("v") || (parsed.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/) || [])[1] || "";
            }
          } catch (_) {}
          if (!/^[\w-]{11}$/.test(videoId)) return Response.json({ error: "Wklej prawidlowy link do filmu YouTube." }, { status: 400 });

          const now = Date.now();

          const bannedTrack = await env.DB.prepare("SELECT video_id FROM radio_banned_tracks WHERE video_id = ?").bind(videoId).first();
          if (bannedTrack) return Response.json({ error: "Ten utwór jest zablokowany i nie można go dodać do kolejki." }, { status: 403, headers: { "Cache-Control": "no-store" } });
          const duplicate = await env.DB.prepare(
            "SELECT id FROM radio_queue WHERE video_id = ? AND status IN ('queued','playing')"
          ).bind(videoId).first();
          if (duplicate) return Response.json({ error: "Ten utwor jest juz w radiu lub kolejce." }, { status: 409 });

          const oembedUrl = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + videoId);
          const metaRes = await fetch(oembedUrl);
          if (!metaRes.ok) return Response.json({ error: "YouTube nie udostepnia tego filmu. Sprawdz link lub ustawienia prywatnosci." }, { status: 422 });
          const meta = await metaRes.json();
          const title = String(meta.title || "Utwor YouTube").slice(0, 180);
          const thumbnail = String(meta.thumbnail_url || "").startsWith("https://") ? meta.thumbnail_url : null;

          const inserted = await env.DB.prepare(
            "INSERT INTO radio_queue (video_id, title, thumbnail_url, requested_by, status, created_at) SELECT ?, ?, ?, ?, 'queued', ? WHERE NOT EXISTS (SELECT 1 FROM radio_banned_tracks WHERE video_id = ?)"
          ).bind(videoId, title, thumbnail, requestedBy, now, videoId).run();
          if (!Number(inserted.meta?.changes || 0)) return Response.json({ error: "Ten utwór jest zablokowany i nie można go dodać do kolejki." }, { status: 403, headers: { "Cache-Control": "no-store" } });
          const current = await env.DB.prepare("SELECT video_id FROM radio_state WHERE id = 1").first();
          if (!current?.video_id) {
            const first = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
            if (first) {
              await env.DB.batch([
                env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ? AND status = 'queued'").bind(first.id),
                env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id IS NULL").bind(first.id, first.video_id, now, now)
              ]);
            }
          }
          return Response.json({ success: true, title, videoId }, { headers: { "Cache-Control": "no-store" } });
        } catch (err) {
          return Response.json({ error: "Nie udalo sie dodac utworu: " + err.message }, { status: 500 });
        }
      }

      return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
    }

    // Automatyczne przejscie po zdarzeniu ENDED; expectedStartedAt zabezpiecza przed starymi klientami.
    if (url.pathname === "/api/radio/advance" && request.method === "POST") {
      await ensureRadioBanTables();
      try {
        const body = await request.json();
        const expectedVideoId = String(body.videoId || "");
        const expectedStartedAt = Number(body.startedAt);
        const state = await env.DB.prepare("SELECT current_queue_id, video_id, started_at FROM radio_state WHERE id = 1").first();
        if (!state?.video_id || state.video_id !== expectedVideoId || Number(state.started_at) !== expectedStartedAt) {
          return Response.json({ success: false, stale: true }, { status: 409 });
        }
        if (Date.now() - expectedStartedAt < 20000) return Response.json({ error: "Utwor nie mogl sie jeszcze zakonczyc." }, { status: 409 });
        const next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
        const now = Date.now();
        const changed = await env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, next?.video_id || null, next ? now : null, now, expectedVideoId, expectedStartedAt).run();
        if (Number(changed.meta?.changes || 0) === 0) return Response.json({ success: false, stale: true }, { status: 409 });
        await env.DB.batch([
          env.DB.prepare("UPDATE radio_queue SET status = 'played' WHERE id = ?").bind(state.current_queue_id),
          env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ?").bind(next?.id || -1)
        ]);
        return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udalo sie zmienic utworu: " + err.message }, { status: 500 });
      }
    }

    // Lista aktywnych blokad i historia moderacji — tylko administrator/DJ.
    if (url.pathname === "/api/radio/bans") {
      if (!(await isDJ(request, env))) return Response.json({ error: "Dostęp tylko dla administratora lub DJ." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      await ensureRadioBanTables();
      if (request.method !== "GET") return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
      try {
        const [banned, history] = await Promise.all([
          env.DB.prepare("SELECT video_id AS videoId, title, thumbnail_url AS thumbnailUrl, banned_by_role AS bannedByRole, banned_at AS bannedAt FROM radio_banned_tracks ORDER BY banned_at DESC").all(),
          env.DB.prepare("SELECT id, video_id AS videoId, title, action, actor_role AS actorRole, created_at AS createdAt FROM radio_ban_history ORDER BY created_at DESC LIMIT 200").all()
        ]);
        return Response.json({ banned: banned.results || [], history: history.results || [] }, { headers: { "Cache-Control": "no-store" } });
      } catch (err) {
        return Response.json({ error: "Nie udało się pobrać listy zbanowanych utworów: " + String(err?.message || err) }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    // Moderacja kolejki dostępna tylko dla administratora lub zalogowanego DJ.
    if (url.pathname === "/api/radio/admin") {
      await ensureRadioBanTables();
      if (!(await isDJ(request, env))) return Response.json({ error: "Wymagane zalogowanie jako administrator lub DJ." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      if (request.method === "DELETE") {
        try {
          const body = await request.json();
          const id = Number(body.id);
          if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Nieprawidlowe ID utworu." }, { status: 400 });
          await env.DB.prepare("DELETE FROM radio_queue WHERE id = ? AND status = 'queued'").bind(id).run();
          return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
        } catch (err) {
          return Response.json({ error: "Nie udalo sie usunac utworu: " + err.message }, { status: 500 });
        }
      }
      if (request.method === "POST") {
        try {
          const body = await request.json().catch(() => ({}));
          const action = String(body.action || "skip");
          if (action === "ban-track") {
            const videoId = String(body.videoId || "");
            if (!/^[\w-]{11}$/.test(videoId)) return Response.json({ error: "Nieprawidłowy identyfikator filmu YouTube." }, { status: 400 });
            const actorRole = await isAdmin(request, env) ? "Administrator" : "DJ";
            const now = Date.now();
            const current = await env.DB.prepare("SELECT s.current_queue_id, s.video_id, s.started_at, q.title, q.thumbnail_url FROM radio_state s LEFT JOIN radio_queue q ON q.id = s.current_queue_id WHERE s.id = 1").first();

            // Banning the current track advances playback in the same D1 batch.
            if (current?.video_id === videoId) {
              const next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
              const nextVideoId = next?.video_id || null, nextStartedAt = next ? now : null;
              const results = await env.DB.batch([
                env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, nextVideoId, nextStartedAt, now, current.video_id, current.started_at),
                env.DB.prepare("INSERT OR IGNORE INTO radio_banned_tracks (video_id, title, thumbnail_url, banned_by_role, banned_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM radio_state WHERE id = 1 AND video_id IS ? AND started_at IS ?)").bind(videoId, String(current.title || videoId), current.thumbnail_url || null, actorRole, now, nextVideoId, nextStartedAt),
                env.DB.prepare("INSERT INTO radio_ban_history (video_id, title, action, actor_role, created_at) SELECT ?, ?, 'ban', ?, ? WHERE changes() > 0").bind(videoId, String(current.title || videoId), actorRole, now),
                env.DB.prepare("DELETE FROM radio_queue_skip_votes WHERE queue_id IN (SELECT id FROM radio_queue WHERE video_id = ? AND status = 'queued')").bind(videoId),
                env.DB.prepare("DELETE FROM radio_queue WHERE video_id = ? AND status IN ('queued','playing') AND EXISTS (SELECT 1 FROM radio_state WHERE id = 1 AND video_id IS ? AND started_at IS ?)").bind(videoId, nextVideoId, nextStartedAt),
                env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ? AND status = 'queued' AND EXISTS (SELECT 1 FROM radio_state WHERE id = 1 AND video_id IS ? AND started_at IS ?)").bind(next?.id || -1, nextVideoId, nextStartedAt),
                env.DB.prepare("DELETE FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(videoId, current.started_at)
              ]);
              if (!Number(results[0]?.meta?.changes || 0)) return Response.json({ error: "Utwór zdążył się zmienić. Odśwież radio i spróbuj ponownie." }, { status: 409 });
              return Response.json({ success: true, banned: true, removedFromPlayback: true, next: !!next }, { headers: { "Cache-Control": "no-store" } });
            }

            const queued = await env.DB.prepare("SELECT id, title, thumbnail_url FROM radio_queue WHERE video_id = ? AND status = 'queued' LIMIT 1").bind(videoId).first();
            if (!queued) {
              const existing = await env.DB.prepare("SELECT video_id FROM radio_banned_tracks WHERE video_id = ?").bind(videoId).first();
              if (existing) return Response.json({ success: true, alreadyBanned: true }, { headers: { "Cache-Control": "no-store" } });
              return Response.json({ error: "Tego utworu nie ma już w kolejce ani w odtwarzaczu." }, { status: 409 });
            }
            const results = await env.DB.batch([
              env.DB.prepare("INSERT OR IGNORE INTO radio_banned_tracks (video_id, title, thumbnail_url, banned_by_role, banned_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM radio_queue WHERE id = ? AND status = 'queued')").bind(videoId, String(queued.title || videoId), queued.thumbnail_url || null, actorRole, now, queued.id),
              env.DB.prepare("INSERT INTO radio_ban_history (video_id, title, action, actor_role, created_at) SELECT ?, ?, 'ban', ?, ? WHERE changes() > 0").bind(videoId, String(queued.title || videoId), actorRole, now),
              env.DB.prepare("DELETE FROM radio_queue_skip_votes WHERE queue_id IN (SELECT id FROM radio_queue WHERE video_id = ? AND status = 'queued')").bind(videoId),
              env.DB.prepare("DELETE FROM radio_queue WHERE video_id = ? AND status = 'queued'").bind(videoId)
            ]);
            if (!Number(results[0]?.meta?.changes || 0)) return Response.json({ error: "Utwór zdążył zmienić miejsce. Odśwież kolejkę." }, { status: 409 });
            return Response.json({ success: true, banned: true, removedFromQueue: true }, { headers: { "Cache-Control": "no-store" } });
          }
          if (action === "unban-track") {
            const videoId = String(body.videoId || "");
            if (!/^[\w-]{11}$/.test(videoId)) return Response.json({ error: "Nieprawidłowy identyfikator filmu YouTube." }, { status: 400 });
            const banned = await env.DB.prepare("SELECT title FROM radio_banned_tracks WHERE video_id = ?").bind(videoId).first();
            if (!banned) return Response.json({ error: "Tego utworu nie ma na liście zbanowanych." }, { status: 404 });
            const actorRole = await isAdmin(request, env) ? "Administrator" : "DJ";
            const now = Date.now();
            const results = await env.DB.batch([
              env.DB.prepare("DELETE FROM radio_banned_tracks WHERE video_id = ?").bind(videoId),
              env.DB.prepare("INSERT INTO radio_ban_history (video_id, title, action, actor_role, created_at) SELECT ?, ?, 'unban', ?, ? WHERE changes() > 0").bind(videoId, banned.title, actorRole, now)
            ]);
            if (!Number(results[0]?.meta?.changes || 0)) return Response.json({ error: "Utwór został już odbanowany." }, { status: 409 });
            return Response.json({ success: true, unbanned: true }, { headers: { "Cache-Control": "no-store" } });
          }
          if (action !== "skip" && action !== "remove-current") return Response.json({ error: "Nieznana operacja radia." }, { status: 400 });
          const state = await env.DB.prepare("SELECT current_queue_id, video_id, started_at FROM radio_state WHERE id = 1").first();
          if (!state?.video_id) return Response.json({ success: true, message: "Radio jest puste." });
          const next = await env.DB.prepare("SELECT id, video_id FROM radio_queue WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = radio_queue.video_id) ORDER BY id ASC LIMIT 1").first();
          const now = Date.now();
          const changed = await env.DB.prepare("UPDATE radio_state SET current_queue_id = ?, video_id = ?, started_at = ?, updated_at = ? WHERE id = 1 AND video_id = ? AND started_at = ?").bind(next?.id || null, next?.video_id || null, next ? now : null, now, state.video_id, state.started_at).run();
          if (Number(changed.meta?.changes || 0) === 0) return Response.json({ error: "Utwór zdążył się zmienić. Odśwież radio." }, { status: 409 });
          if (action === "remove-current") {
            if (state.current_queue_id) await env.DB.prepare("DELETE FROM radio_queue WHERE id = ?").bind(state.current_queue_id).run();
          } else if (state.current_queue_id) {
            await env.DB.prepare("UPDATE radio_queue SET status = 'played' WHERE id = ?").bind(state.current_queue_id).run();
          }
          if (next?.id) await env.DB.prepare("UPDATE radio_queue SET status = 'playing' WHERE id = ? AND status = 'queued'").bind(next.id).run();
          if (state.video_id && state.started_at) await env.DB.prepare("DELETE FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(state.video_id, state.started_at).run().catch(() => {});
          return Response.json({ success: true, removed: action === "remove-current", next: !!next }, { headers: { "Cache-Control": "no-store" } });
        } catch (err) {
          return Response.json({ error: "Nie udalo sie pominac utworu: " + err.message }, { status: 500 });
        }
      }
      return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
    }

    // 4. AKTUALNE CENY PRZEDMIOTÓW GE Z OSRS WIKI API (20997, 22486, 27277, 34717)
    if (url.pathname === "/api/ge-prices" && request.method === "GET") {
      try {
        const wikiRes = await fetch("https://prices.runescape.wiki/api/v1/osrs/latest", {
          headers: {
            "User-Agent": "KonkursChoinkowyOSRS/1.0 (contact: discord-bot)"
          },
          cf: {
            cacheTtl: 60,
            cacheEverything: true
          }
        });

        if (!wikiRes.ok) {
          return Response.json({ error: "Błąd pobierania cen z OSRS Wiki" }, { status: 502 });
        }

        const wikiData = await wikiRes.json();
        const trackedIds = ["20997", "22486", "27277", "34717"];
        const resultData = {};

        for (const id of trackedIds) {
          if (wikiData?.data?.[id]) {
            resultData[id] = wikiData.data[id];
          }
        }

        return Response.json({ data: resultData }, {
          headers: {
            "Cache-Control": "public, max-age=60"
          }
        });
      } catch (err) {
        return Response.json({ error: "Błąd połączenia z OSRS Wiki: " + err.message }, { status: 500 });
      }
    }


    // 6. NEWSY: publiczne pobieranie wpisów i trwały zapis w D1
    if (url.pathname === "/api/news" && request.method === "GET") {
      try {
        const { results } = await env.DB.prepare(
          "SELECT id, title, caption, image_url AS imageUrl, date_label AS dateLabel, created_at AS createdAt FROM news_posts ORDER BY created_at DESC"
        ).all();
        return Response.json(results);
      } catch (err) {
        return Response.json({ error: "Nie udało się pobrać newsów: " + err.message }, { status: 500 });
      }
    }

    if (url.pathname === "/api/admin/news") {
      if (!(await isAdmin(request, env))) return Response.json({ error: "Sesja wygasla. Zaloguj sie ponownie." }, { status: 401 });

      if (request.method === "GET") {
        return Response.json({ success: true, message: "Autoryzacja poprawna!" });
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          const title = String(body.title || "").trim().slice(0, 100);
          const caption = String(body.caption || "").trim().slice(0, 600);
          const imageUrl = String(body.imageUrl || "").trim();
          const dateLabel = String(body.dateLabel || "").trim().slice(0, 40);
          const createdAt = Number(body.createdAt) || Date.now();

          if (!imageUrl || !caption) {
            return Response.json({ error: "Zdjęcie i podpis są wymagane." }, { status: 400 });
          }
          if (imageUrl.length > 1_500_000) {
            return Response.json({ error: "Zdjęcie jest za duże. Wybierz mniejszy plik." }, { status: 413 });
          }
          if (!(imageUrl.startsWith("data:image/") || /^https:\/\//i.test(imageUrl))) {
            return Response.json({ error: "Nieprawidłowy format zdjęcia." }, { status: 400 });
          }

          const result = await env.DB.prepare(
            "INSERT INTO news_posts (title, caption, image_url, date_label, created_at) VALUES (?, ?, ?, ?, ?)"
          ).bind(title, caption, imageUrl, dateLabel, createdAt).run();

          return Response.json({ success: true, id: String(result.meta.last_row_id) });
        } catch (err) {
          return Response.json({ error: "Błąd zapisu newsa: " + err.message }, { status: 500 });
        }
      }

      if (request.method === "DELETE") {
        try {
          const body = await request.json();
          const id = Number(body.id);
          if (!Number.isInteger(id) || id <= 0) {
            return Response.json({ error: "Nieprawidłowe ID wpisu." }, { status: 400 });
          }
          await env.DB.prepare("DELETE FROM news_posts WHERE id = ?").bind(id).run();
          return Response.json({ success: true });
        } catch (err) {
          return Response.json({ error: "Błąd usuwania newsa: " + err.message }, { status: 500 });
        }
      }

      return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
    }

    // 7. PANEL ADMINA: Weryfikacja, dodawanie i usuwanie choinek (/api/admin/trees)
    if (url.pathname === "/api/admin/trees") {
      if (!(await isAdmin(request, env))) return Response.json({ error: "Sesja wygasla. Zaloguj sie ponownie." }, { status: 401 });

      if (request.method === "GET") {
        return Response.json({ success: true, message: "Autoryzacja poprawna!" });
      }

      if (request.method === "POST") {
        try {
          const { name, author, image } = await request.json();
          if (!name || !author || !image) {
            return Response.json({ error: "Wypełnij wszystkie pola." }, { status: 400 });
          }

          await env.DB.prepare(
            "INSERT INTO trees (name, author, image, votes) VALUES (?, ?, ?, 0)"
          ).bind(name.trim(), author.trim(), image.trim()).run();

          return Response.json({ success: true });
        } catch (err) {
          return Response.json({ error: err.message }, { status: 500 });
        }
      }

      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          if (!id) return Response.json({ error: "Brak ID choinki." }, { status: 400 });

          await env.DB.batch([
            env.DB.prepare("DELETE FROM votes WHERE tree_id = ?").bind(id),
            env.DB.prepare("DELETE FROM trees WHERE id = ?").bind(id)
          ]);

          return Response.json({ success: true });
        } catch (err) {
          return Response.json({ error: err.message }, { status: 500 });
        }
      }

      return Response.json({ error: "Metoda niedozwolona." }, { status: 405 });
    }

    // 8. Przekierowanie /admin na public/admin.html
    if (url.pathname === "/admin") {
      const adminUrl = new URL("/admin.html", url.origin);
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    // 9. Pliki statyczne
    return env.ASSETS.fetch(request);
  }
};
