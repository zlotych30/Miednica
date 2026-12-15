import { handleSessions } from "./src/routes/sessions.mjs";
import { handleHeaderAnnouncements } from "./src/routes/header-announcements.mjs";
import { handleContest } from "./src/routes/contest.mjs";
import { handleAdminTrees } from "./src/routes/admin-trees.mjs";
import { handleNews } from "./src/routes/news.mjs";
import { handleGePrices } from "./src/routes/ge-prices.mjs";
import { handleRadioModeration } from "./src/routes/radio-moderation.mjs";
import { handleRadioQueue } from "./src/routes/radio-queue.mjs";
import { handleRadioEvents } from "./src/routes/radio-events.mjs";
import { handleRadioListeners } from "./src/routes/radio-listeners.mjs";
import { handleRadioAdminStatus } from "./src/routes/radio-admin-status.mjs";
import { handleClueWallet } from "./src/routes/clue-wallet.mjs";
import { handleQueueSkip } from "./src/routes/radio-queue-skip.mjs";
import { handleRadioSkip } from "./src/routes/radio-skip.mjs";
import { handleRadioPairing } from "./src/routes/radio-pairing.mjs";
import { handleRadioTelemetry } from "./src/routes/radio-telemetry.mjs";
import { handleDropPhotos } from "./src/routes/drop-photos.mjs";
import { handleAchievements } from "./src/routes/achievements.mjs";
import { handleWeeklyReset } from "./src/routes/weekly-reset.mjs";
import { ensureClanAchievementTables as ensureAchievementStorage } from "./src/storage/achievements.mjs";
import { handleDiscordWebhook } from "./src/routes/discord-webhook.mjs";
import { handleDiscordFeed } from "./src/routes/discord-feed.mjs";
import { handleChat } from "./src/routes/chat.mjs";
import { handleWom } from "./src/routes/wom.mjs";
import { SESSION_COOKIE, DJ_SESSION_COOKIE, toHex, fromHex, hashPassword, sha256, cookieValue, isAdmin, sessionCookie, isDJ } from "./src/auth.mjs";
import { getWarsawWeekBounds, getWarsawMonthBounds } from "./src/warsaw-calendar.mjs";
// CLOUDFLARE WORKER — backend API i serwowanie assetów.
// Granice domen: routing, autoryzacja admin/DJ, chat, radio, WOM i pozostałe API.
// Walidacja uprawnień musi pozostać po stronie serwera; UI nie jest zabezpieczeniem.
// Zmiana endpointu/payloadu wymaga sprawdzenia wszystkich klientów frontendu.

// --- Bezpieczne logowanie administratora: haslo w D1, sesja w ciasteczku HttpOnly ---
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

    const ensureClanAchievementTables = () => ensureAchievementStorage(env);

    // The moderation page is a static asset, so Wrangler routes this one path
    // through the Worker first. Unauthenticated visitors are redirected away.
    if (url.pathname === "/radio-banned.html") {
      if (!(await isDJ(request, env))) return Response.redirect(new URL("/", url.origin), 302);
      return env.ASSETS.fetch(request);
    }

    const womResponse = await handleWom(request,url);
    if (womResponse) return womResponse;

    const sessionsResponse = await handleSessions(request,env,url);
    if (sessionsResponse) return sessionsResponse;

    const contestResponse = await handleContest(request,env,url);
    if (contestResponse) return contestResponse;

    const headerAnnouncementsResponse = await handleHeaderAnnouncements(request,env,url);
    if (headerAnnouncementsResponse) return headerAnnouncementsResponse;

    const chatResponse = await handleChat(request,env,url);
    if (chatResponse) return chatResponse;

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

    const weeklyResetResponse = await handleWeeklyReset(request,env,url);
    if (weeklyResetResponse) return weeklyResetResponse;

    const achievementsResponse = await handleAchievements(request,env,url);
    if (achievementsResponse) return achievementsResponse;

    const dropPhotosResponse = await handleDropPhotos(request,env,url);
    if (dropPhotosResponse) return dropPhotosResponse;

    const radioAdminStatusResponse = await handleRadioAdminStatus(request,env,url);
    if (radioAdminStatusResponse) return radioAdminStatusResponse;

    const radioListenersResponse = await handleRadioListeners(request,env,url);
    if (radioListenersResponse) return radioListenersResponse;

    const radioEventsResponse = await handleRadioEvents(request,env,url);
    if (radioEventsResponse) return radioEventsResponse;

    const discordWebhookResponse = await handleDiscordWebhook(request,env,url);
    if (discordWebhookResponse) return discordWebhookResponse;

    const discordFeedResponse = await handleDiscordFeed(request,env,url);
    if (discordFeedResponse) return discordFeedResponse;

    const radioTelemetryResponse = await handleRadioTelemetry(request,env,url);
    if (radioTelemetryResponse) return radioTelemetryResponse;

    const radioPairingResponse = await handleRadioPairing(request,env,url);
    if (radioPairingResponse) return radioPairingResponse;

    const radioSkipResponse = await handleRadioSkip(request,env,url,ensureRadioBanTables);
    if (radioSkipResponse) return radioSkipResponse;

    const queueSkipResponse = await handleQueueSkip(request,env,url);
    if (queueSkipResponse) return queueSkipResponse;

    const clueWalletResponse = await handleClueWallet(request,env,url,ensureRadioBanTables);
    if (clueWalletResponse) return clueWalletResponse;

    const radioQueueResponse = await handleRadioQueue(request,env,url,ensureRadioBanTables);
    if (radioQueueResponse) return radioQueueResponse;

    const radioModerationResponse = await handleRadioModeration(request,env,url,ensureRadioBanTables);
    if (radioModerationResponse) return radioModerationResponse;

    const gePricesResponse = await handleGePrices(request,url);
    if (gePricesResponse) return gePricesResponse;

    const newsResponse = await handleNews(request,env,url);
    if (newsResponse) return newsResponse;

    const adminTreesResponse = await handleAdminTrees(request,env,url);
    if (adminTreesResponse) return adminTreesResponse;

    // 8. Przekierowanie /admin na public/admin.html
    if (url.pathname === "/admin") {
      const adminUrl = new URL("/admin.html", url.origin);
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    // 9. Pliki statyczne
    return env.ASSETS.fetch(request);
  }
};
