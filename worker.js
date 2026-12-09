JavaScript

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

    // 3. Wszystkie inne żądania kieruj do plików statycznych (public/index.html)
    return env.ASSETS.fetch(request);
  }
};