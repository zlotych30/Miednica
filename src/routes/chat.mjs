import { isAdmin } from "../auth.mjs";
export async function handleChat(request,env,url){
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


  return null;
}
