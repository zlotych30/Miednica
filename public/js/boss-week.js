'use strict';
(()=>{
 const root=document.getElementById('mennicaBoss'), label=document.getElementById('bwTitle');
 const colors={Scurrius:'#956337',Zulrah:'#507938',Vorkath:'#40768c'};
 const names={active:'',paused:'Wstrzymany',planned:'Zaplanowany',ended:'Zakończony'};
 const fmt=n=>n.toLocaleString('pl-PL');
 const box=document.createElement('aside');
 box.className='bw-detail';box.id='bwBossDetail';box.hidden=true;document.body.append(box);
 let round,opened,pinned=false,hideTimer,timer,loading=false;
 function hide(){clearTimeout(hideTimer);box.hidden=true;root.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded','false');opened=null;pinned=false}
 function leave(){if(!pinned)hideTimer=setTimeout(hide,180)}
 box.onmouseenter=()=>clearTimeout(hideTimer);box.onmouseleave=leave;
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
 document.addEventListener('pointerdown',e=>{if(!box.contains(e.target)&&!root.contains(e.target))hide()});
 window.addEventListener('resize',hide);
 function detail(boss,card){
   clearTimeout(hideTimer);
   root.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded','false');
   opened=boss;
   const scroll=box.scrollTop;
   box.replaceChildren();
   const rows=round.scores.filter(x=>x.boss===boss);
   const total=rows.reduce((sum,row)=>sum+row.kc,0), goal=round.goals[boss];
   const percent=Math.min(100,Math.floor(total/goal*100));
   const date=(time,options)=>new Date(time).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw',...options});
   const node=(tag,className,value)=>{
     const el=document.createElement(tag);
     if(className)el.className=className;
     if(value!==undefined)el.textContent=value;
     return el;
   };
   const head=node('header','bw-detail-head'), image=node('img'), title=node('div');
   image.src='/boss-week/'+boss+'.png';
   image.alt='';
   const heading=node('h2','',boss);
   heading.id='bwDetailTitle';
   title.append(heading,node('div','bw-muted',round.title));
   const close=node('button','bw-detail-close','×');
   close.type='button';
   close.setAttribute('aria-label','Zamknij podgląd bossa');
   close.onclick=()=>{hide();card.focus()};
   head.append(image,title,close);
   box.setAttribute('aria-labelledby',heading.id);
   box.style.setProperty('--tone',colors[boss]);

   const score=node('div','bw-detail-score');
   score.append(node('strong','',fmt(total)),node('span','bw-muted','/ '+fmt(goal)+' KC'));
   const meter=node('progress','bw-detail-meter');
   meter.max=goal;
   meter.value=Math.min(total,goal);
   meter.setAttribute('aria-label','Postęp celu KC');
   const summary=node('div','bw-detail-meta');
   summary.append(node('span','',total>=goal?'Cel osiągnięty':percent+'% · pozostało '+fmt(goal-total)+' KC'),
     node('span','bw-muted','Gracze: '+fmt(rows.length)));
   const planned=round.phase==='planned';
   const timing=node('div','bw-detail-timing');
   timing.append(node('span','bw-phase',names[round.phase]||'Aktywny'),
     node('span','bw-muted',(planned?'Start ':'Koniec ')+date(planned?round.start:round.end,{dateStyle:'medium',timeStyle:'short'})));
   box.append(head,score,meter,summary,timing);

   function list(heading,items,renderRow){
     if(!items.length)return;
     const list=node('ul','bw-detail-list');
     items.forEach((item,index)=>{
       const line=node('li');
       line.append(...renderRow(item,index));
       list.append(line);
     });
     box.append(node('h3','',heading),list);
   }
   list('Największy wkład',rows.slice(0,5),(row,index)=>[
     node('span','bw-place',String(index+1)),node('span','bw-player',row.player),node('b','',''+fmt(row.kc)+' KC')
   ]);
   list('Ostatnie zabójstwa',round.recent.filter(x=>x.boss===boss).slice(0,3),row=>[
     node('span','bw-place','+1'),node('span','bw-player',row.player),node('time','bw-muted',date(row.ts,{timeStyle:'short'}))
   ]);
   if(!rows.length)box.append(node('p','bw-detail-empty','Brak zaliczonych zabójstw.'));
   card.setAttribute('aria-expanded','true');
   box.hidden=false;
   box.scrollTop=scroll;
   const r=card.getBoundingClientRect();
   const below=innerHeight-r.bottom-14, above=r.top-14;
   box.style.maxHeight=Math.max(0,Math.max(below,above))+'px';
   box.style.left=Math.max(7,Math.min(innerWidth-box.offsetWidth-7,r.left))+'px';
   box.style.top=(box.offsetHeight<=below||below>=above?r.bottom+6:r.top-box.offsetHeight-6)+'px';
 }
 function render(next){
   if(!round||round.id!==next?.id||!next){hide();root.replaceChildren()}
   round=next;
   label.textContent=round?round.title+(names[round.phase]?' · '+names[round.phase]:''):'Boss tygodnia';
   if(!round){root.innerHTML='<div class="bw-note">Brak aktywnego wyzwania</div>';return}
   for(const [boss,goal] of Object.entries(round.goals)){
     if(!Object.hasOwn(colors,boss))continue;
     let card=root.querySelector('[data-name="'+boss+'"]');
     if(!card){
       card=document.createElement('button');card.type='button';card.className='bw-card';card.dataset.name=boss;
       card.setAttribute('aria-controls',box.id);
       card.setAttribute('aria-expanded','false');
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