import { isAdmin } from "../auth.mjs";
import { ensureClanAchievementTables } from "../storage/achievements.mjs";
export async function handleWeeklyReset(request,env,url){
    // Admin-only manual recovery controls for the two weekly panels.
    if (url.pathname === "/api/admin/clan/weekly-reset" && request.method === "POST") {
      try {
        if (!(await isAdmin(request, env))) return Response.json({ error: "Wymagana sesja administratora." }, { status: 401, headers: { "Cache-Control": "no-store" } });
        await ensureClanAchievementTables(env);
        const body = await request.json();
        const mode = String(body.mode || "");
        if (!["topweekly", "allweekly", "weeklyrecord", "liczniki"].includes(mode)) return Response.json({ error: "Nieprawidlowa komenda resetu." }, { status: 400 });
        const now = Date.now();
        if (mode === "liczniki") {
          await env.DB.batch([
            env.DB.prepare("UPDATE clan_weekly_reset_state SET top_reset_at = ?, all_reset_at = ? WHERE id = 1").bind(now, now),
            env.DB.prepare("UPDATE clan_weekly_aggregate_record SET value_gp = 0, week_start = 0, updated_at = ? WHERE id = 1").bind(now),
            env.DB.prepare("UPDATE clan_weekly_record_reset_state SET reset_at = ? WHERE id = 1").bind(now),
            env.DB.prepare("UPDATE clan_monthly_gp_reset_state SET reset_at = ? WHERE id = 1").bind(now)
          ]);
        } else if (mode === "weeklyrecord") {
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

  return null;
}
