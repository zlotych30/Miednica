/* CLAN ROSTER — pobieranie i renderowanie listy członków oraz tickera.
 * DOM: #clan-roster-group i #clan-roster-copy. Dane: /clan-members.json.
 * Nie modyfikuje list Wise Old Man ani innych paneli.
 */
(async function(){
 const rankIcon={
  "Owner":3063,"Deputy Owner":3064,"Administrator":3065,"Kitten":3067,
  "Imp":3077,"Lieutenant":3100,"Proselyte":3101,"Captain":3102,
  "Major":3103,"General":3104,"Master":3105,"Defiler":3287
 };
 const iconUrl=id=>"https://osrsclans.cc/api/v1/osrs/sprites/"+id+".webp?scale=8";
 const root=document.getElementById("clan-roster-ticker");
 if(!root || root.dataset.rosterInitialized==="true") return;
 const group=root.querySelector("#clan-roster-group");
 const copy=root.querySelector("#clan-roster-copy");
 if(!group || !copy) return;
 root.dataset.rosterInitialized="true";
 try{
  const response=await fetch("/clan-members.json",{cache:"force-cache"});
  if(!response.ok) throw new Error("Roster unavailable");
  const members=await response.json();
  if(!Array.isArray(members)) throw new Error("Invalid roster response");
  // Losowa kolejność przy każdym wejściu/odświeżeniu; Fisher-Yates.
  for(let i=members.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));
   [members[i],members[j]]=[members[j],members[i]];
  }
  function fill(target){
   const fragment=document.createDocumentFragment();
   members.forEach(member=>{
    const item=document.createElement("span");item.className="ticker-member";
    const icon=document.createElement("img");
    const spriteId=rankIcon[member.rank];
    if(!spriteId) return;
    icon.src=iconUrl(spriteId);
    icon.alt=member.rank;icon.loading="lazy";
    const name=document.createElement("span");name.textContent=member.name;
    item.title=member.rank;item.append(icon,name);fragment.append(item);
   });
   target.append(fragment);
  }
  fill(group);fill(copy);
 }catch(error){console.warn("Nie udało się wczytać listy członków klanu",error);}
})();
