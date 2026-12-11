
// --- Bezpieczne logowanie administratora: haslo w D1, sesja w ciasteczku HttpOnly ---
const SESSION_COOKIE = "__Host-admin_session";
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
