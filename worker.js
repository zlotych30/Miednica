export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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

    // 3. CZAT OSRS: Pobieranie i wysyłanie wiadomości (/api/chat)
    if (url.pathname === "/api/chat") {
      if (request.method === "GET") {
        try {
          const { results } = await env.DB.prepare(
            "SELECT id, username, content, created_at FROM messages ORDER BY id DESC LIMIT 40"
          ).all();
          return Response.json(results.reverse());
        } catch (err) {
          return Response.json({ error: "Nie udało się pobrać wiadomości." }, { status: 500 });
        }
      }

      if (request.method === "POST") {
        try {
          const { content, accessToken } = await request.json();

          if (!accessToken) {
            return Response.json({ error: "Zaloguj się przez Discord, aby pisać na czacie!" }, { status: 401 });
          }

          const cleanText = (content || "").trim();
          if (!cleanText || cleanText.length > 140) {
            return Response.json({ error: "Wiadomość musi mieć od 1 do 140 znaków." }, { status: 400 });
          }

          const discordRes = await fetch("https://discord.com/api/users/@me", {
            headers: { Authorization: `Bearer ${accessToken}` }
          });

          if (!discordRes.ok) {
            return Response.json({ error: "Sesja Discord wygasła. Zaloguj się ponownie." }, { status: 401 });
          }

          const discordUser = await discordRes.json();
          const username = discordUser.global_name || discordUser.username;

          const lastMsg = await env.DB.prepare(
            "SELECT created_at FROM messages WHERE discord_id = ? ORDER BY id DESC LIMIT 1"
          ).bind(discordUser.id).first();

          if (lastMsg) {
            const lastTime = new Date(lastMsg.created_at + "Z").getTime();
            if (Date.now() - lastTime < 3000) {
              return Response.json({ error: "Piszesz za szybko! Odczekaj 3 sekundy." }, { status: 429 });
            }
          }

          await env.DB.prepare(
            "INSERT INTO messages (discord_id, username, content) VALUES (?, ?, ?)"
          ).bind(discordUser.id, username, cleanText).run();

          return Response.json({ success: true });
        } catch (err) {
          return Response.json({ error: "Błąd czatu: " + err.message }, { status: 500 });
        }
      }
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
      const authHeader = request.headers.get("Authorization") || "";
      const sentPassword = authHeader.replace(/^Bearer\s+/i, "");
      const serverPassword = env.ADMIN_PASSWORD;

      if (!serverPassword) {
        return Response.json({ error: "Worker nie ma ustawionej zmiennej ADMIN_PASSWORD." }, { status: 500 });
      }
      if (!sentPassword || sentPassword !== serverPassword) {
        return Response.json({ error: "Nieprawidłowe hasło administratora." }, { status: 401 });
      }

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
      const authHeader = request.headers.get("Authorization") || "";
      const sentPassword = authHeader.replace("Bearer ", "");
      const serverPassword = env.ADMIN_PASSWORD;

      if (!serverPassword) {
        return Response.json({
          error: "BŁĄD KONFIGURACJI: Worker nie widzi zmiennej ADMIN_PASSWORD."
        }, { status: 500 });
      }

      if (sentPassword !== serverPassword) {
        return Response.json({
          error: "Nieprawidłowe hasło administratora!"
        }, { status: 401 });
      }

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
