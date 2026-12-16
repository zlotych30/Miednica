(() => {
  const root = document.getElementById("discordCalendar");
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized = "true";
  const zone = "Europe/Warsaw";
  const dayKey = date => new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
  const today = dayKey(new Date());
  let [year,month] = today.split("-").map(Number); month--;
  let events = [], loading = false, failed = false, selected = null;
  const grid = root.querySelector(".dc-grid"), heading = root.querySelector(".dc-month"), detail = root.querySelector(".dc-detail");
  let hideTimer;
  function cancelHide(){clearTimeout(hideTimer);}
  function hide(){cancelHide();selected=null;detail.hidden=true;}
  function scheduleHide(){cancelHide();hideTimer=setTimeout(()=>{if(!detail.matches(":hover") && !detail.contains(document.activeElement))hide();},500);}
  detail.addEventListener("mouseenter",cancelHide);
  detail.addEventListener("mouseleave",scheduleHide);
  detail.addEventListener("focusin",cancelHide);
  detail.addEventListener("focusout",scheduleHide);
  root.addEventListener("keydown",e=>{if(e.key==="Escape")hide();});
  function show(key) {
    cancelHide();
    selected = key;
    detail.replaceChildren();
    for (const e of events.filter(e => dayKey(new Date(e.start)) === key)) {
      const link = document.createElement("a");
      link.href = e.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = e.name;
      const item = document.createElement("div");
      item.className = "dc-event-detail";
      item.append(link);
      const addRow = (label, value) => {
        const row = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = label + ": ";
        row.append(strong, document.createTextNode(String(value)));
        item.append(row);
      };
      const start = new Date(e.start);
      addRow("Data", start.toLocaleDateString("pl-PL",{timeZone:zone,day:"2-digit",month:"2-digit",year:"numeric"}));
      addRow("Godzina", start.toLocaleTimeString("pl-PL",{timeZone:zone,hour:"2-digit",minute:"2-digit"}));
      if(e.location) addRow("Lokalizacja",e.location);
      if(e.interested != null) addRow("Zainteresowani",e.interested);
      if(e.description) {
        const desc = document.createElement("div");
        desc.className = "dc-description";
        const label = document.createElement("strong");
        label.textContent = "Opis wydarzenia";
        const body = document.createElement("div");
        body.textContent = e.description;
        desc.append(label,body);
        item.append(desc);
      }
      detail.append(item);
    }
    detail.hidden = !detail.childElementCount;
  }
  function render() {
    heading.textContent = new Date(year,month,1).toLocaleDateString("pl-PL",{month:"long",year:"numeric"});
    grid.replaceChildren();
    for (const d of ["Pn","Wt","Śr","Cz","Pt","So","Nd"]) { const s=document.createElement("span"); s.textContent=d; grid.append(s); }
    const offset=(new Date(year,month,1).getDay()+6)%7;
    for(let i=0;i<offset;i++) grid.append(document.createElement("span"));
    for(let d=1;d<=new Date(year,month+1,0).getDate();d++){
      const key=year+"-"+String(month+1).padStart(2,"0")+"-"+String(d).padStart(2,"0");
      const b=document.createElement("button"); b.type="button"; b.textContent=d;
      if(key===dayKey(new Date())) b.classList.add("dc-today");
      const matches=events.filter(e=>dayKey(new Date(e.start))===key);
      if(matches.length){b.classList.add("dc-event"); b.title=matches.map(e=>e.name).join("\n"); b.setAttribute("aria-label",key+": "+b.title); b.addEventListener("mouseenter",()=>show(key)); b.addEventListener("mouseleave",scheduleHide); b.addEventListener("blur",scheduleHide); b.addEventListener("focus",()=>show(key)); b.addEventListener("click",()=>show(key));}
      else b.disabled=true;
      grid.append(b);
    }
    root.querySelector(".dc-status").textContent=failed?"Nie udało się pobrać wydarzeń":events.length?"Wydarzenia Discord":"Brak zaplanowanych wydarzeń";
    if(selected && detail.hidden) show(selected);
  }
  for(const b of root.querySelectorAll("[data-dc-step]")) b.addEventListener("click",()=>{const date=new Date(year,month+Number(b.dataset.dcStep),1);year=date.getFullYear();month=date.getMonth();hide();render();});
  async function load(){if(loading)return;loading=true;try{const r=await fetch("/api/discord/calendar");if(!r.ok)throw Error();const data=await r.json();events=Array.isArray(data.events)?data.events:[];failed=false;}catch{failed=true;}finally{loading=false;render();}}
  render();load();setInterval(()=>{if(!document.hidden)load();},60000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)load();});
})();
