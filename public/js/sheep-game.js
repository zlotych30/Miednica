/* SHEEP GAME — logika minigry, portfela, rund i animacji owiec.
 * DOM root: #sheepGamePanel / #sheepGameWorld. Style: /css/sheep-game.css.
 * Komunikacja z radiem/skrzyńką przez namespaced CustomEvent mennica:sheep-*.
 * Endpointy gry są niezależne od API kolejki radia.
 */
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
 function panelOpen(open){panel.classList.toggle('is-open',open);panel.setAttribute('aria-hidden',String(!open));world.classList.toggle('is-active',open);toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'−':'+';toggle.setAttribute('aria-label',open?'Zwiń grę w owce':'Otwórz grę w owce');if(open){placePaddock();run();}}
 const obstacleSelector='header,nav,.osrs-stone-tab,.osrs-chat-tabs,.osrs-tab,[role="tab"],.mennica-radio-dock,.mennica-radio-chest-panel,.mennica-sheep-panel,.mennica-radio-head,.mennica-radio-frame';
 function obstacleRects(){return [...document.querySelectorAll(obstacleSelector)].filter(el=>{const r=el.getBoundingClientRect(),cs=getComputedStyle(el);return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'&&Number(cs.opacity)!==0;}).map(el=>{const r=el.getBoundingClientRect();return {left:r.left-12,top:r.top-12,right:r.right+12,bottom:r.bottom+12};});}
 function overlaps(x,y,w,h,rects){return rects.some(r=>x<r.right&&x+w>r.left&&y<r.bottom&&y+h>r.top);}
 function freeSpot(w,h,rects,tries=500){const maxX=Math.max(0,innerWidth-w),maxY=Math.max(0,innerHeight-h);for(let i=0;i<tries;i++){const x=Math.random()*maxX,y=Math.random()*maxY;if(!overlaps(x,y,w,h,rects))return {x,y};}for(let y=8;y<=maxY;y+=24)for(let x=8;x<=maxX;x+=24)if(!overlaps(x,y,w,h,rects))return {x,y};return null;}
 function placePaddock(){const spot=freeSpot(124,94,obstacleRects());if(spot){paddock.style.left=Math.round(spot.x)+'px';paddock.style.top=Math.round(spot.y)+'px';return true;}return false;}
 function drawSheep(s){s.el.style.left=s.x+'px';s.el.style.top=s.y+'px';s.el.style.transform='scaleX('+(s.vx<0?-1:1)+')';}
 async function startRound(){
  if(starting||wallet.caught>=wallet.maxCaught)return;
  starting=true;paint();
  try{
   const d=await api('/api/sheep/start',{});
   roundSize+=d.sheepCount;activeBatches++;placePaddock();
   for(let i=0;i<d.sheepCount;i++){
    const el=document.createElement('img');el.className='sheep-game-sheep';el.src=sheepImage;el.alt='Owca OSRS';el.draggable=false;actors.appendChild(el);
    const spawnObstacles=obstacleRects(),p=paddock.getBoundingClientRect();spawnObstacles.push({left:p.left-8,top:p.top-8,right:p.right+8,bottom:p.bottom+8});
    const spot=freeSpot(50,50,spawnObstacles)||{x:Math.random()*Math.max(0,innerWidth-50),y:Math.random()*Math.max(0,innerHeight-50)};
    const s={id:i,roundId:d.roundId,x:spot.x,y:spot.y,vx:(Math.random()-.5)*1.8,vy:(Math.random()-.5)*1.8,el,caught:false,saving:false};sheep.push(s);drawSheep(s);
   }
   
   message('Dodano '+d.sheepCount+' owiec. Każda złapana daje 1 GP.');
   run();
  }catch(e){message(e.message,true);}
  finally{starting=false;paint();}
 }
 function inPaddock(s){const p=paddock.getBoundingClientRect();const cx=s.x+23,cy=s.y+23;return cx>=p.left+4&&cx<=p.right-4&&cy>=p.top+4&&cy<=p.bottom-4;}
 async function capture(s){
  if(s.caught||s.saving||!s.roundId)return;s.saving=true;
  try{
   const d=await api('/api/sheep/catch',{roundId:s.roundId,sheepIndex:s.id});
   s.caught=true;s.el.remove();roundCaught++;wallet.gp=d.gp;wallet.caught=d.caught;wallet.skipBalance=d.skipBalance;if(d.finished)activeBatches=Math.max(0,activeBatches-1);paint();
   
   if(activeBatches===0)message('Świetnie! Złapano wszystkie wypuszczone owce. Możesz dodać kolejne.');
  }catch(e){message(e.message,true);}
  finally{s.saving=false;}
 }
 function tick(ts){
  if(!panel.classList.contains('is-open')){raf=0;return;}
  const dt=Math.min(2,(ts-lastFrame)/16.67||1);lastFrame=ts;
  const w=window.innerWidth,h=window.innerHeight;
  const obstacles=obstacleRects();
  for(const s of sheep){
   if(s.caught||s.saving)continue;
   if(pointer){const dx=s.x+23-pointer.x,dy=s.y+23-pointer.y,dist=Math.hypot(dx,dy);if(dist<190&&dist>1){const force=(1-dist/190)*2.1;s.vx+=dx/dist*force*dt;s.vy+=dy/dist*force*dt;}}
   s.vx+=(Math.random()-.5)*.09*dt;s.vy+=(Math.random()-.5)*.09*dt;
   const speed=Math.hypot(s.vx,s.vy);if(speed>3.1){s.vx=s.vx/speed*3.1;s.vy=s.vy/speed*3.1;}
   const nx=s.x+s.vx*dt,ny=s.y+s.vy*dt;
   if(overlaps(nx,ny,46,46,obstacles)){const hit=obstacles.find(r=>nx<r.right&&nx+46>r.left&&ny<r.bottom&&ny+46>r.top);if(hit){const sx=(s.x+23)-(hit.left+hit.right)/2,sy=(s.y+23)-(hit.top+hit.bottom)/2;if(Math.abs(sx)>Math.abs(sy)){s.vx=Math.sign(sx||1)*Math.max(1.4,Math.abs(s.vx));s.vy+=(Math.random()-.5)*1.2;}else{s.vy=Math.sign(sy||1)*Math.max(1.4,Math.abs(s.vy));s.vx+=(Math.random()-.5)*1.2;}}}else{s.x=nx;s.y=ny;}
   if(s.x<0||s.x>w-46){s.vx*=-1;s.x=Math.max(0,Math.min(w-46,s.x));}
   if(s.y<0||s.y>h-46){s.vy*=-1;s.y=Math.max(0,Math.min(h-46,s.y));}
   drawSheep(s);
   if(inPaddock(s))capture(s);
  }
  raf=requestAnimationFrame(tick);
 }
 function run(){if(!raf){lastFrame=performance.now();raf=requestAnimationFrame(tick);}}
 window.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};});
 window.addEventListener('blur',()=>{pointer=null;});
 toggle.addEventListener('click',()=>{const open=!panel.classList.contains('is-open');panelOpen(open);if(open)startRound();});
 ui.add.addEventListener('click',startRound);
 ui.close.addEventListener('click',()=>panelOpen(false));
 ['radioChestToggle','radioChestHardToggle'].forEach(id=>$(id)?.addEventListener('click',()=>setTimeout(()=>{if(!$('radioChestHardPanel')?.classList.contains('is-open'))panelOpen(false);},0)));
 ui.buy.addEventListener('click',async()=>{if(ui.buy.disabled)return;ui.buy.disabled=true;try{const d=await api('/api/sheep/shop',{});wallet.gp=d.gp;wallet.skipBalance=d.skipBalance;wallet.caught=d.caught;message('Kupiono 1 skip za 500 GP.');paint();}catch(e){message(e.message,true);paint();}});
 async function init(){try{const d=await api('/api/sheep/state');wallet={gp:d.gp||0,caught:d.caught||0,skipBalance:d.skipBalance||0,maxCaught:d.maxCaught||1000};roundSize=0;roundCaught=0;activeBatches=0;sheep=[];actors.replaceChildren();world.classList.remove('is-active');paint();}catch(e){message(e.message,true);}}
 init();
})();
