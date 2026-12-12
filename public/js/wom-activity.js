(() => {
  // MENU AKTYWNOŚCI KLANU — dane z grupy Wise Old Man #14406.
  const list = document.getElementById("clanActivityList");
  if (!list) return;

  const rankIcons = {
    "Owner":3063, "Deputy Owner":3064, "Administrator":3065, "Kitten":3067,
    "Imp":3077, "Lieutenant":3100, "Proselyte":3101, "Captain":3102,
    "Major":3103, "General":3104, "Master":3105, "Defiler":3287
  };
  const rankIconUrl = id => "https://osrsclans.cc/api/v1/osrs/sprites/" + id + ".webp?scale=8";

  const roleLabels = {
    owner: "Owner", "deputy owner": "Deputy Owner", administrator: "Administrator",
    kitten: "Kitten", imp: "Imp", lieutenant: "Lieutenant", proselyte: "Proselyte",
    captain: "Captain", major: "Major", general: "General", master: "Master", defiler: "Defiler"
  };
  const roleMarks = {
    owner: "♛", "deputy owner": "♜", administrator: "♜", kitten: "✦",
    imp: "✧", lieutenant: "★", proselyte: "✦", captain: "★", major: "★",
    general: "★", master: "★", defiler: "★"
  };

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function relativeTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 60) return "przed chwilą";
    if (seconds < 3600) return Math.floor(seconds / 60) + " min temu";
    if (seconds < 86400) return Math.floor(seconds / 3600) + " godz. temu";
    if (seconds < 604800) return Math.floor(seconds / 86400) + " dni temu";
    return date.toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit" });
  }

  function render(items) {
    if (!Array.isArray(items) || !items.length) {
      list.innerHTML = '<div class="clan-activity-state">Brak ostatniej aktywności.</div>';
      return;
    }
    list.innerHTML = items.slice(0, 5).map(item => {
      const player = item.player?.displayName || item.player?.username || "Nieznany gracz";
      const type = String(item.type || "").toLowerCase();
      let mark = "•", action = "activity", role = "", iconClass = "";
      if (type === "joined") { mark = "+"; action = "joined"; iconClass = "joined"; }
      else if (type === "left") { mark = "−"; action = "left"; iconClass = "left"; }
      else if (type === "changed_role") {
        const rawRole = String(item.role || "").trim();
        const key = rawRole.toLowerCase().replace(/[_-]/g, " ");
        mark = roleMarks[key] || "✦";
        action = "changed to";
        role = roleLabels[key] || rawRole.replace(/[_-]/g, " ");
      }
      return '<div class="clan-activity-row"><span class="clan-activity-icon ' + iconClass + '" aria-hidden="true">' + escapeHtml(mark) +
        '</span><div class="clan-activity-copy"><span class="clan-activity-player">' + escapeHtml(player) +
        '</span> <span class="clan-activity-action">' + escapeHtml(action) + '</span>' +
        (role ? ' <span class="clan-activity-role">' + (rankIcons[role] ? '<img class="clan-activity-rank-icon" src="' + rankIconUrl(rankIcons[role]) + '" alt="" title="' + escapeHtml(role) + '" loading="lazy">' : '') + escapeHtml(role) + '</span>' : '') +
        '<time class="clan-activity-time" datetime="' + escapeHtml(item.createdAt || "") + '">' +
        escapeHtml(relativeTime(item.createdAt)) + '</time></div></div>';
    }).join("");
  }

  async function getActivity() {
    // Główne źródło: oficjalne API WOM. Proxy Workera pozostaje awaryjnym fallbackiem.
    const urls = [
      "https://api.wiseoldman.net/v2/groups/14406/activity?limit=5",
      "/api/wom/activity"
    ];
    let lastError;
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          method: "GET",
          headers: { "Accept": "application/json" },
          cache: "no-store"
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Nieprawidłowy format danych");
        return data.slice(0, 5);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("Wise Old Man niedostępny");
  }

  async function load() {
    try {
      render(await getActivity());
    } catch (_) {
      list.innerHTML = '<div class="clan-activity-state error">Nie udało się pobrać aktywności WOM.</div>';
    }
  }

  load();
  window.setInterval(load, 60000);
})();
