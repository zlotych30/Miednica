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
          return Response.json({ error: err.message }, { status: 500 });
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

    // 4. AKTUALNA CENA TWISTED BOW (ID: 20997) Z OSRS WIKI API
    if (url.pathname === "/api/tbow-price" && request.method === "GET") {
      try {
        const wikiRes = await fetch("https://prices.runescape.wiki/api/v1/osrs/latest?id=20997", {
          headers: {
            // OSRS Wiki API wymaga opisowego User-Agenta
            "User-Agent": "KonkursChoinkowyOSRS/1.0 (contact: discord-bot)"
          },
          cf: {
            cacheTtl: 60,
            cacheEverything: true
          }
        });

        if (!wikiRes.ok) {
          return Response.json({ error: "Błąd pobierania ceny z OSRS Wiki" }, { status: 502 });
        }

        const wikiData = await wikiRes.json();
        const itemData = wikiData?.data?.["20997"];

        if (!itemData) {
          return Response.json({ error: "Brak danych dla przedmiotu 20997" }, { status: 404 });
        }

        return Response.json({
          id: 20997,
          name: "Twisted bow",
          high: itemData.high,
          highTime: itemData.highTime,
          low: itemData.low,
          lowTime: itemData.lowTime
        }, {
          headers: {
            "Cache-Control": "public, max-age=60"
          }
        });
      } catch (err) {
        return Response.json({ error: "Błąd połączenia z OSRS Wiki: " + err.message }, { status: 500 });
      }
    }

    // 5. PANEL ADMINA: Weryfikacja, dodawanie i usuwanie choinek (/api/admin/trees)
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
    }

    // 6. Przekierowanie /admin na public/admin.html
    if (url.pathname === "/admin") {
      const adminUrl = new URL("/admin.html", url.origin);
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    // 7. Pliki statyczne
    return env.ASSETS.fetch(request);
  }
};export default {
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
      // Pobierz ostatnie 40 wiadomości (GET)
      if (request.method === "GET") {
        try {
          const { results } = await env.DB.prepare(
            "SELECT id, username, content, created_at FROM messages ORDER BY id DESC LIMIT 40"
          ).all();
          // Odwracamy kolejność, aby najnowsze były na dole jak w OSRS
          return Response.json(results.reverse());
        } catch (err) {
          return Response.json({ error: err.message }, { status: 500 });
        }
      }

      // Wyślij nową wiadomość (POST)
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

          // Weryfikacja użytkownika w Discord API
          const discordRes = await fetch("https://discord.com/api/users/@me", {
            headers: { Authorization: `Bearer ${accessToken}` }
          });

          if (!discordRes.ok) {
            return Response.json({ error: "Sesja Discord wygasła. Zaloguj się ponownie." }, { status: 401 });
          }

          const discordUser = await discordRes.json();
          const username = discordUser.global_name || discordUser.username;

          // Prosty anty-spam (blokada wysyłania częściej niż co 3 sekundy)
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

    // 4. PANEL ADMINA: Weryfikacja, dodawanie i usuwanie choinek (/api/admin/trees)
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
    }

    // 5. Przekierowanie /admin na public/admin.html
    if (url.pathname === "/admin") {
      const adminUrl = new URL("/admin.html", url.origin);
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    // 6. Pliki statyczne
    return env.ASSETS.fetch(request);
  }
};
