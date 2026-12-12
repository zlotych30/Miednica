(() => {
  const list = document.getElementById("womActivityList");
  if (!list) return;

  const roleLabels = {
    leader: "Leader", "co-leader": "Co-leader", administrator: "Administrator",
    admin: "Admin", moderator: "Moderator", member: "Member",
    iron: "Iron", bronze: "Bronze", silver: "Silver", gold: "Gold",
    platinum: "Platinum", diamond: "Diamond", legend: "Legend",
    achiever: "Achiever", artisan: "Artisan", medic: "Medic",
    ranger: "Ranger", tank: "Tank", skiller: "Skiller", pvm: "PvM"
  };
  const roleMarks = {
    leader: "♛", "co-leader": "♜", administrator: "♜", admin: "♜",
    moderator: "✦", member: "♟", iron: "I", bronze: "B", silver: "S",
    gold: "G", platinum: "P", diamond: "D", legend: "★",
    achiever: "A", artisan: "⚒", medic: "+", ranger: "➶", tank: "◆",
    skiller: "✧", pvm: "⚔"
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
      list.innerHTML = '<div class="wom-activity-state">Brak ostatniej aktywności.</div>';
      return;
    }
    list.innerHTML = items.slice(0, 5).map(item => {
      const player = item.player?.displayName || item.player?.username || "Nieznany gracz";
      const type = String(item.type || "").toLowerCase();
      let mark = "•", action = "activity", role = "", iconClass = "";
      if (type === "joined") { mark = "+"; action = "joined"; iconClass = "joined"; }
      else if (type === "left") { mark = "−"; action = "left"; iconClass = "left"; }
      else if (type === "changed_role") {
        const key = String(item.role || "").toLowerCase();
        mark = roleMarks[key] || "✦";
        action = "changed to";
        role = roleLabels[key] || String(item.role || "Unknown").replace(/[_-]/g, " ");
      }
      return '<div class="wom-activity-row"><span class="wom-activity-icon ' + iconClass + '" aria-hidden="true">' + escapeHtml(mark) +
        '</span><div class="wom-activity-copy"><span class="wom-activity-player">' + escapeHtml(player) +
        '</span> <span class="wom-activity-action">' + escapeHtml(action) + '</span>' +
        (role ? ' <span class="wom-activity-role">' + escapeHtml(role) + '</span>' : '') +
        '<time class="wom-activity-time" datetime="' + escapeHtml(item.createdAt || "") + '">' +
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
      list.innerHTML = '<div class="wom-activity-state error">Nie udało się pobrać aktywności WOM.</div>';
    }
  }

  load();
  window.setInterval(load, 60000);
})();
