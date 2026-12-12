(function(){
 const $=id=>document.getElementById(id);
 const toggle=$('sheepGameToggle'),panel=$('sheepGamePanel'),world=$('sheepGameWorld'),actors=$('sheepGameActors'),paddock=$('sheepGamePaddock');
 if(!toggle||!panel||!world||!actors||!paddock)return;
 const sheepImage='https://oldschool.runescape.wiki/images/thumb/Sheep_%28dark_grey%2C_2%29.png/1280px-Sheep_%28dark_grey%2C_2%29.png?25270';
 const ui={gp:$('sheepGpBalance'),caught:$('sheepCaughtCount'),round:$('sheepRoundCount'),skip:$('sheepSkipBalance'),hint:$('sheepGameHint'),message:$('sheepGameMessage'),add:$('sheepGameAdd'),buy:$('sheepGameBuy'),close:$('sheepGameClose')};
 let wallet={gp:0,caught:0,skipBalance:0,maxCaught:1000},roundSize=0,roundCaught=0,activeBatches=0,sheep=[],pointer=null,lastFrame=0,raf=0,starting=false;
 const api=async(path,body)=>{const r=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});let d={};try{d=await r.json()}catch(_){}if(!r.ok)throw Error(d.error||'Błąd połączenia z grą.');return d;};
 function paint(){ui.gp.textContent=String(wallet.gp);ui.caught.textContent=String(wallet.caught);ui.skip.textContent=String(wallet.skipBalance);ui.round.textContent=roundSize?roundCaught+'/'+roundSize:'0/5';ui.buy.disabled=wallet.skipBalance>0||wallet.gp<500;ui.buy.textContent=wallet.skipBalance?'MASZ JUŻ SKIP • 1/1':'KUP SKIP • 500 GP';ui.add.disabled=starting||wallet.caught>=wallet.maxCaught;toggle.disabled=starting||wallet.caught>=wallet.maxCaught;window.dispatchEvent(new CustomEvent('mennica:sheep-balance',{detail:{skipBalance:wallet.skipBalance,gp:wallet.gp}}));}
 function message(t,error){ui.message.textContent=t;ui.message.style.color=error?'#ff9b80':'';}
 window.addEventListener('mennica:sheep-skip-updated',e=>{wallet.skipBalance=Math.max(0,Math.min(1,Number(e.detail?.skipBalance)||0));paint();});
 function panelOpen(open){panel.classList.toggle('is-open',open);panel.setAttribute('aria-hidden',String(!open));toggle.setAttribute('aria-expanded',String(open));toggle.textContent='+';toggle.setAttribute('aria-label','Dodaj kolejne 5 owiec');}
 function placePaddock(){const maxX=Math.min(132,Math.max(0,world.clientWidth-112)),maxY=Math.min(150,Math.max(40,world.clientHeight-84));paddock.style.left=Math.round(Math.random()*maxX)+'px';paddock.style.top=Math.round(40+Math.random()*Math.max(0,maxY-40))+'px';}
 function drawSheep(s){s.el.style.left=s.x+'px';s.el.style.top=s.y+'px';s.el.style.transform='scaleX('+(s.vx<0?-1:1)+')';}
 async function startRound(){
  if(starting||wallet.caught>=wallet.maxCaught)return;
  starting=true;paint();
  try{
   const d=await api('/api/sheep/start',{});
   roundSize+=d.sheepCount;activeBatches++;placePaddock();
   for(let i=0;i<d.sheepCount;i++){
    const el=document.createElement('img');el.className='sheep-game-sheep';el.src=sheepImage;el.alt='Owca OSRS';el.draggable=false;actors.appendChild(el);
    const maxX=Math.max(0,world.clientWidth-48),maxY=Math.max(0,world.clientHeight-48),spawnMinX=Math.min(126,maxX);
    const s={id:i,roundId:d.roundId,x:spawnMinX+Math.random()*Math.max(0,maxX-spawnMinX),y:Math.random()*maxY,vx:(Math.random()-.5)*1.8,vy:(Math.random()-.5)*1.8,el,caught:false,saving:false};sheep.push(s);drawSheep(s);
   }
   ui.hint.textContent='Uciekają przed kursorem — zagnaj je do zagrody!';
   message('Dodano '+d.sheepCount+' owiec. Każda złapana daje 1 GP.');
   run();
  }catch(e){message(e.message,true);}
  finally{starting=false;paint();}
 }
 function inPaddock(s){const a=world.getBoundingClientRect(),p=paddock.getBoundingClientRect();const cx=a.left+s.x+23,cy=a.top+s.y+23;return cx>=p.left+4&&cx<=p.right-4&&cy>=p.top+4&&cy<=p.bottom-4;}
 async function capture(s){
  if(s.caught||s.saving||!s.roundId)return;s.saving=true;
  try{
   const d=await api('/api/sheep/catch',{roundId:s.roundId,sheepIndex:s.id});
   s.caught=true;s.el.remove();roundCaught++;wallet.gp=d.gp;wallet.caught=d.caught;wallet.skipBalance=d.skipBalance;if(d.finished)activeBatches=Math.max(0,activeBatches-1);paint();
   ui.hint.textContent=activeBatches===0?'Wszystkie owce zagnane! Kliknij + po kolejne.':'Złapano '+roundCaught+'/'+roundSize+' — zaganiaj pozostałe!';
   if(activeBatches===0)message('Świetnie! Złapano wszystkie wypuszczone owce. Możesz dodać kolejne.');
  }catch(e){message(e.message,true);}
  finally{s.saving=false;}
 }
 function tick(ts){
  if(!panel.classList.contains('is-open')){raf=0;return;}
  const dt=Math.min(2,(ts-lastFrame)/16.67||1);lastFrame=ts;
  const w=world.clientWidth,h=world.clientHeight,p=world.getBoundingClientRect();
  const paddockRect=paddock.getBoundingClientRect();
  for(const s of sheep){
   if(s.caught||s.saving)continue;
   if(pointer){const dx=p.left+ s.x+23-pointer.x,dy=p.top+s.y+23-pointer.y,dist=Math.hypot(dx,dy);if(dist<132&&dist>1){const force=(1-dist/132)*.8;s.vx+=dx/dist*force*dt;s.vy+=dy/dist*force*dt;}}
   s.vx+=(Math.random()-.5)*.09*dt;s.vy+=(Math.random()-.5)*.09*dt;
   const speed=Math.hypot(s.vx,s.vy);if(speed>2.65){s.vx=s.vx/speed*2.65;s.vy=s.vy/speed*2.65;}
   s.x+=s.vx*dt;s.y+=s.vy*dt;
   if(s.x<0||s.x>w-46){s.vx*=-1;s.x=Math.max(0,Math.min(w-46,s.x));}
   if(s.y<0||s.y>h-46){s.vy*=-1;s.y=Math.max(0,Math.min(h-46,s.y));}
   drawSheep(s);
   if(inPaddock(s))capture(s);
  }
  raf=requestAnimationFrame(tick);
 }
 function run(){if(!raf){lastFrame=performance.now();raf=requestAnimationFrame(tick);}}
 world.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};});
 world.addEventListener('pointerleave',()=>{pointer=null;});
 toggle.addEventListener('click',()=>{panelOpen(true);startRound();});
 ui.add.addEventListener('click',startRound);
 ui.close.addEventListener('click',()=>panelOpen(false));
 ['radioChestToggle','radioChestHardToggle'].forEach(id=>$(id)?.addEventListener('click',()=>setTimeout(()=>{if(!$('radioChestHardPanel')?.classList.contains('is-open'))panelOpen(false);},0)));
 ui.buy.addEventListener('click',async()=>{if(ui.buy.disabled)return;ui.buy.disabled=true;try{const d=await api('/api/sheep/shop',{});wallet.gp=d.gp;wallet.skipBalance=d.skipBalance;wallet.caught=d.caught;message('Kupiono 1 skip za 500 GP.');paint();}catch(e){message(e.message,true);paint();}});
 async function init(){try{const d=await api('/api/sheep/state');wallet={gp:d.gp||0,caught:d.caught||0,skipBalance:d.skipBalance||0,maxCaught:d.maxCaught||1000};roundSize=0;roundCaught=0;activeBatches=0;sheep=[];actors.replaceChildren();ui.hint.textContent='Naciśnij +, aby wypuścić 5 owiec.';paint();}catch(e){message(e.message,true);}}
 init();
})();
