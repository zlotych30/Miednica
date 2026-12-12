(() => {
  // MENU ZMIAN NICKU — pięć najnowszych zmian grupy Wise Old Man #14406.
  const panel = document.getElementById("clanNameChangesPanel");
  const list = document.getElementById("clanNameChangesList");
  const toggle = document.getElementById("clanNameChangesToggle");
  if (!panel || !list || !toggle) return;

  // Bez zapamiętywania stanu: po każdym wejściu menu startuje rozwinięte.
  panel.classList.remove("is-collapsed");
  toggle.setAttribute("aria-expanded", "true");
  toggle.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("is-collapsed");
    toggle.textContent = collapsed ? "+" : "−";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", collapsed ? "Rozwiń zmiany nicku" : "Zwiń zmiany nicku");
  });

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }
  function render(items) {
    if (!Array.isArray(items) || !items.length) {
      list.innerHTML = '<div class="clan-name-changes-state">Brak ostatnich zmian nicku.</div>';
      return;
    }
    list.innerHTML = items.slice(0, 5).map(item => {
      const oldName = item.oldName || item.oldUsername || "Nieznany nick";
      const newName = item.newName || item.newUsername || item.player?.displayName || item.player?.username || "Nieznany nick";
      return '<div class="clan-name-changes-row"><span class="clan-name-changes-mark" aria-hidden="true">↳</span><span><span class="clan-name-changes-old">' +
        escapeHtml(oldName) + '</span><span class="clan-name-changes-arrow">→</span><span class="clan-name-changes-new">' +
        escapeHtml(newName) + '</span></span></div>';
    }).join("");
  }
  async function getNameChanges() {
    const urls = [
      "https://api.wiseoldman.net/v2/groups/14406/name-changes?limit=5",
      "/api/wom/name-changes"
    ];
    let lastError;
    for (const url of urls) {
      try {
        const response = await fetch(url, { headers: { "Accept": "application/json" }, cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Nieprawidłowy format danych");
        return data.slice(0, 5);
      } catch (error) { lastError = error; }
    }
    throw lastError || new Error("Wise Old Man niedostępny");
  }
  async function load() {
    try { render(await getNameChanges()); }
    catch (_) { list.innerHTML = '<div class="clan-name-changes-state error">Nie udało się pobrać zmian nicku WOM.</div>'; }
  }
  load();
  window.setInterval(load, 60000);
})();