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

    // 3. PANEL ADMINA: Weryfikacja, dodawanie i usuwanie choinek (/api/admin/trees)
    if (url.pathname === "/api/admin/trees") {
      const authHeader = request.headers.get("Authorization") || "";
      const sentPassword = authHeader.replace("Bearer ", "");
      const serverPassword = env.ADMIN_PASSWORD;

      // Diagnostyka hasła
      if (!serverPassword) {
        return Response.json({
          error: "BŁĄD KONFIGURACJI: Worker nie widzi zmiennej ADMIN_PASSWORD. Dodaj ją w Settings -> Variables and Secrets (Runtime) i kliknij Deploy!"
        }, { status: 500 });
      }

      if (sentPassword !== serverPassword) {
        return Response.json({
          error: `BŁĄD HASŁA: Wpisane hasło (${sentPassword.length} znaków) nie zgadza się z hasłem zapisanym w Cloudflare (${serverPassword.length} znaków). Sprawdź czy nie ma spacji lub literówki.`
        }, { status: 401 });
      }

      // Test samego połączenia i hasła (GET)
      if (request.method === "GET") {
        return Response.json({ success: true, message: "Autoryzacja poprawna! Hasło zgadza się z serwerem." });
      }

      // Dodawanie nowej choinki (POST)
      if (request.method === "POST") {
        try {
          const { name, author, image } = await request.json();
          if (!name || !author || !image) {
            return Response.json({ error: "Wypełnij wszystkie pola (nazwa, autor, link do zdjęcia)." }, { status: 400 });
          }

          await env.DB.prepare(
            "INSERT INTO trees (name, author, image, votes) VALUES (?, ?, ?, 0)"
          ).bind(name.trim(), author.trim(), image.trim()).run();

          return Response.json({ success: true });
        } catch (err) {
          return Response.json({ error: err.message }, { status: 500 });
        }
      }

      // Usuwanie choinki i powiązanych głosów (DELETE)
      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          if (!id) {
            return Response.json({ error: "Brak ID choinki." }, { status: 400 });
          }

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

    // 4. Przekierowanie czystego adresu /admin na plik public/admin.html
    if (url.pathname === "/admin") {
      const adminUrl = new URL("/admin.html", url.origin);
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    // 5. Wszystkie inne żądania kieruj do plików statycznych (public/)
    return env.ASSETS.fetch(request);
  }
};
