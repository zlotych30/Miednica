/* CLAN ROSTER — cyclic viewport-sized window of the full shuffled roster.
 * Retains the 900-second cycle, rank icons, names, edge fades and hover pause.
 * Only a bounded window of entries exists as moving DOM nodes.
 * Firefox uses native transform animations between infrequent roster rotations.
 */
(async function(){
 'use strict';
 const rankIcon={
  "Owner":3063,"Deputy Owner":3064,"Administrator":3065,"Kitten":3067,
  "Imp":3077,"Lieutenant":3100,"Proselyte":3101,"Captain":3102,
  "Major":3103,"General":3104,"Master":3105,"Defiler":3287
 };
 const root=document.getElementById("clan-roster-ticker");
 if(!root || root.dataset.rosterInitialized==="true")return;
 const viewport=root.querySelector(".ticker-window");
 const track=root.querySelector("#clan-roster-track");
 const group=root.querySelector("#clan-roster-group");
 const copy=root.querySelector("#clan-roster-copy");
 if(!viewport||!track||!group||!copy)return;
 root.dataset.rosterInitialized="true";
 try{
  const response=await fetch("/clan-members.json",{cache:"force-cache"});
  if(!response.ok)throw new Error("Roster unavailable");
  const source=await response.json();
  if(!Array.isArray(source))throw new Error("Invalid roster response");
  const members=source.filter(m=>m&&rankIcon[m.rank]&&typeof m.name==="string");
  if(!members.length)return;
  for(let i=members.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));[members[i],members[j]]=[members[j],members[i]];
  }
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const measure=document.createElement("canvas").getContext("2d");
  let widths=[],cycleWidth=0,speed=0,index=0,offset=0,poolSize=0;
  let visible=true,hover=root.matches(":hover"),frame=null,last=null,resizePending=false;
  const nativeMotion=/Firefox\//.test(navigator.userAgent)&&typeof track.animate==="function";
  let animation=null,segmentStart=0,segmentDistance=0,segmentDuration=0;
  if(nativeMotion)root.dataset.tickerRenderer="native";
  root.classList.add("ticker-virtual");
  copy.replaceChildren();
  function createItem(){
   const item=document.createElement("span");item.className="ticker-member";
   const icon=document.createElement("img");icon.decoding="async";icon.draggable=false;
   const name=document.createElement("span");item.append(icon,name);return item;
  }
  function bind(item,i,fixed){
   const member=members[i],icon=item.firstElementChild,name=item.lastElementChild;
   const src="/images/clan-ranks/"+rankIcon[member.rank]+".webp";
   if(icon.getAttribute("src")!==src)icon.src=src;
   icon.alt=member.rank;name.textContent=member.name;item.title=member.rank;
   if(fixed)item.style.width=widths[i]+"px";else item.style.removeProperty("width");
  }
  const px=v=>Number.parseFloat(v)||0;
  function measureWidths(){
   // Measure the font and box metrics once per resize/font change, not per animation frame.
   const probe=createItem();bind(probe,0,false);group.replaceChildren(probe);
   const itemStyle=getComputedStyle(probe),iconStyle=getComputedStyle(probe.firstElementChild),nameStyle=getComputedStyle(probe.lastElementChild);
   const chrome=px(itemStyle.paddingLeft)+px(itemStyle.paddingRight)+px(itemStyle.borderLeftWidth)+px(itemStyle.borderRightWidth)+px(itemStyle.columnGap)+px(iconStyle.width)+px(iconStyle.marginLeft)+px(iconStyle.marginRight)+px(nameStyle.marginLeft)+px(nameStyle.marginRight);
   if(measure){
    measure.font=[nameStyle.fontStyle,nameStyle.fontWeight,nameStyle.fontSize,nameStyle.fontFamily].join(" ");
    if("fontKerning" in measure)measure.fontKerning=nameStyle.fontKerning;
    if("letterSpacing" in measure)measure.letterSpacing=nameStyle.letterSpacing==="normal"?"0px":nameStyle.letterSpacing;
    widths=members.map(member=>Math.max(1,Math.ceil(chrome+measure.measureText(member.name).width+("letterSpacing" in measure?0:px(nameStyle.letterSpacing)*member.name.length))));
   }else{
    // Canvas-less fallback: measure one item at a time; never create a giant animated layer.
    widths=members.map((_,i)=>{bind(probe,i,false);return Math.max(1,probe.offsetWidth);});
   }
   cycleWidth=widths.reduce((sum,w)=>sum+w,0);speed=cycleWidth/900000;
  }
  function draw(){
   track.style.transform="translate3d("+(-offset).toFixed(3)+"px,0,0)";
  }
  function stop(){
   if(frame!==null)cancelAnimationFrame(frame);
   frame=null;last=null;
   if(animation&&animation.playState!=="finished")animation.pause();
   root.classList.remove("ticker-running");
  }
  function advance(distance){
   offset+=distance;
   while(offset>=widths[index]){
    offset-=widths[index];index=(index+1)%members.length;
    const item=group.firstElementChild;
    bind(item,(index+poolSize-1)%members.length,true);
    group.append(item);
   }
  }
  function cancelSegment(){
   if(!animation)return;
   const elapsed=Number(animation.currentTime)||0;
   const distance=segmentDistance*Math.max(0,Math.min(1,elapsed/segmentDuration));
   animation.onfinish=null;animation.cancel();animation=null;
   offset=segmentStart;
   advance(distance);
   draw();
  }
  function startSegment(){
   if(!active()||animation||!speed)return;
   // Animate approximately one viewport of travel, then recycle the hidden rows.
   // Native transform animation does not require JavaScript on every frame.
   segmentStart=offset;
   segmentDistance=Math.max(1,viewport.clientWidth);
   segmentDuration=segmentDistance/speed;
   const current=track.animate([
    {transform:"translate3d("+(-segmentStart)+"px,0,0)"},
    {transform:"translate3d("+(-(segmentStart+segmentDistance))+"px,0,0)"}
   ],{duration:segmentDuration,easing:"linear",fill:"forwards"});
   animation=current;
   current.onfinish=()=>{
    if(animation!==current)return;
    cancelSegment();
    sync();
   };
  }
  function active(){return visible&&!hover&&!document.hidden&&!motion.matches&&poolSize>0;}
  function sync(){
   if(!active()){stop();return;}
   root.classList.add("ticker-running");
   if(nativeMotion){
    if(animation){if(animation.playState==="paused")animation.play();}
    else startSegment();
    return;
   }
   if(frame===null)frame=requestAnimationFrame(tick);
  }
  function tick(now){
   frame=null;
   if(!active()){stop();return;}
   if(last!==null){
    advance((Math.max(0,now-last)*speed)%cycleWidth);
    draw();
   }
   last=now;frame=requestAnimationFrame(tick);
  }
  function rebuild(){
   stop();
   cancelSegment();
   const fraction=widths[index]?offset/widths[index]:0;
   root.classList.toggle("ticker-manual",motion.matches);
   group.replaceChildren();
   if(motion.matches){
    // Reduced motion keeps a manually scrollable, single complete list.
    poolSize=0;track.style.transform="none";
    const fragment=document.createDocumentFragment();
    members.forEach((_,i)=>{const item=createItem();bind(item,i,false);fragment.append(item);});
    group.append(fragment);return;
   }
   viewport.scrollLeft=0;
   measureWidths();
   offset=Math.min(widths[index]-.01,Math.max(0,fraction*widths[index]));
   const min=Math.min(...widths),max=Math.max(...widths);
   // Enough items even when all consecutive entries are the shortest names.
   poolSize=Math.max(2,Math.ceil(((nativeMotion?2:1)*viewport.clientWidth+2*max)/min)+1);
   const fragment=document.createDocumentFragment();
   for(let i=0;i<poolSize;i++){const item=createItem();bind(item,(index+i)%members.length,true);fragment.append(item);}
   group.replaceChildren(fragment);draw();sync();
  }
  function scheduleRebuild(){
   if(resizePending)return;
   resizePending=true;
   requestAnimationFrame(()=>{resizePending=false;rebuild();});
  }
  root.addEventListener("mouseenter",()=>{hover=true;sync();});
  root.addEventListener("mouseleave",()=>{hover=false;sync();});
  document.addEventListener("visibilitychange",sync);
  if(typeof IntersectionObserver==="function"){
   new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync();}).observe(root);
  }
  if(typeof ResizeObserver==="function"){
   let previousWidth=viewport.clientWidth;
   new ResizeObserver(()=>{const w=viewport.clientWidth;if(w!==previousWidth){previousWidth=w;scheduleRebuild();}}).observe(viewport);
  }
  window.addEventListener("resize",scheduleRebuild,{passive:true});
  if(motion.addEventListener)motion.addEventListener("change",scheduleRebuild);
  else if(motion.addListener)motion.addListener(scheduleRebuild);
  if(document.fonts){
   document.fonts.ready.then(scheduleRebuild);
   if(document.fonts.addEventListener)document.fonts.addEventListener("loadingdone",scheduleRebuild);
  }
  rebuild();
 }catch(error){console.warn("Nie udało się wczytać listy członków klanu",error);}
})();
