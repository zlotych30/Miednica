'use strict';
(()=>{
 const root=document.getElementById('mennicaBoss'), label=document.getElementById('bwTitle');
 const colors={Scurrius:'#956337',Zulrah:'#507938',Vorkath:'#40768c'};
 const names={active:'',paused:'Wstrzymany',planned:'Zaplanowany',ended:'Zakończony'};
 const fmt=n=>n.toLocaleString('pl-PL');
 const box=document.createElement('aside');
 box.className='bw-detail';box.hidden=true;document.body.append(box);
 let round,opened,pinned=false,hideTimer,timer,loading=false;
 function hide(){clearTimeout(hideTimer);box.hidden=true;opened=null;pinned=false}
 function leave(){if(!pinned)hideTimer=setTimeout(hide,180)}
 box.onmouseenter=()=>clearTimeout(hideTimer);box.onmouseleave=leave;
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
 document.addEventListener('pointerdown',e=>{if(!box.contains(e.target)&&!root.contains(e.target))hide()});
 window.addEventListener('resize',hide);
 function detail(boss,card){
   clearTimeout(hideTimer);opened=boss;box.replaceChildren();
   const add=(tag,str)=>{const el=document.createElement(tag);el.textContent=str;box.append(el);return el};
   add('button','×').onclick=hide;
   add('strong',boss+' • '+round.title);
   const rows=round.scores.filter(x=>x.boss===boss),total=rows.reduce((s,x)=>s+x.kc,0);
   add('p',fmt(total)+' / '+fmt(round.goals[boss])+' KC · '+rows.length+' graczy');
   add('p','Do celu '+fmt(Math.max(0,round.goals[boss]-total))+' KC');
   add('p',(round.phase==='planned'?'Start ':'Koniec ')+new Date(round.phase==='planned'?round.start:round.end).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}));
   if(rows.length)add('h3','Największy wkład');
   rows.slice(0,5).forEach((x,i)=>add('p',(i+1)+'. '+x.player+' • '+fmt(x.kc)+' KC'));
   const recent=round.recent.filter(x=>x.boss===boss).slice(0,3);
   if(recent.length)add('h3','Ostatnie zabójstwa');
   recent.forEach(x=>add('p',x.player+' +1 KC • '+new Date(x.ts).toLocaleTimeString('pl-PL',{timeZone:'Europe/Warsaw'})));
   box.hidden=false;
   const r=card.getBoundingClientRect();
   box.style.left=Math.max(4,Math.min(innerWidth-box.offsetWidth-5,r.left))+'px';
   box.style.top=Math.max(5,Math.min(innerHeight-box.offsetHeight-5,r.bottom+4))+'px';
 }
 function render(next){
   if(!round||round.id!==next?.id||!next){hide();root.replaceChildren()}
   round=next;
   label.textContent=round?round.title+(round.stale&&round.phase==='active'?' · Oczekiwanie na skład':'')+(names[round.phase]?' · '+names[round.phase]:''):'Boss tygodnia';
   if(!round){root.innerHTML='<div class="bw-note">Brak aktywnego wyzwania</div>';return}
   for(const [boss,goal] of Object.entries(round.goals)){
     if(!Object.hasOwn(colors,boss))continue;
     let card=root.querySelector('[data-name="'+boss+'"]');
     if(!card){
       card=document.createElement('button');card.type='button';card.className='bw-card';card.dataset.name=boss;
       card.innerHTML='<img alt=""><span class="bw-copy"><span class="bw-top"><strong></strong><span></span></span><span class="bw-track"><i></i><b></b></span></span>';
       card.querySelector('img').src='/boss-week/'+boss+'.png';
       card.querySelector('strong').textContent=boss;
       card.onmouseenter=()=>{if(!pinned)detail(boss,card)};
       card.onmouseleave=leave;
       card.onclick=()=>{if(pinned&&opened===boss)return hide();pinned=true;detail(boss,card)};
       root.append(card);
     }
     const total=round.scores.filter(x=>x.boss===boss).reduce((s,x)=>s+x.kc,0);
     const ratio=Math.min(1,total/goal);
     card.style.setProperty('--tone',ratio===1?'#ba8c30':colors[boss]);
     card.querySelector('.bw-top span').textContent=fmt(total)+' / '+fmt(goal)+' KC';
     card.querySelector('i').style.transform='scaleX('+ratio+')';
     card.querySelector('b').textContent=ratio===1?'✓ Cel osiągnięty':Math.floor(ratio*100)+'%';
     if(opened===boss)detail(boss,card);
   }
 }
 async function refresh(){
   clearTimeout(timer);
   if(document.hidden||loading)return;
   loading=true;
   try{
     const r=await fetch('/api/boss-week',{cache:'no-store',signal:AbortSignal.timeout(10000)});
     if(!r.ok)throw Error();
     render((await r.json()).round);
   }catch{label.textContent='Boss tygodnia · brak połączenia';if(!round)root.textContent='Nie udało się pobrać wyników.'}
   finally{loading=false;if(!document.hidden)timer=setTimeout(refresh,round?.phase==='active'?15000:60000)}
 }
 document.addEventListener('visibilitychange',refresh);refresh();
})();