import {test,expect} from '@playwright/test';
test('partial world restoration preserves every canvas pixel',async({page})=>{
 test.setTimeout(180000);
 for(const [width,height,dpr] of [[1440,900,1],[1920,1080,1],[1280,720,2],[1000,400,1],[1440,901,1.25],[899,700,1]]){
  const frames=[];
  for(const experimental of [false,true]){
   await page.goto('/radio-banned.html');
   await page.evaluate(({width,height,dpr,experimental})=>{
    document.body.innerHTML='<canvas id="worldBgCanvas"></canvas>';
    for(const [key,value] of Object.entries({innerWidth:width,innerHeight:height,devicePixelRatio:dpr}))Object.defineProperty(window,key,{value,configurable:true});
    let seed=123456;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
    window.__OSRS_WORLD_DIRTY_EXPERIMENT__=experimental;
    window.frames=[];window.requestAnimationFrame=cb=>{window.frames.push(cb);return window.frames.length};
    window.partialCopies=0;
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(...args){if(this.canvas.id==='worldBgCanvas'&&args.length===9)window.partialCopies++;return draw.apply(this,args)};
   },{width,height,dpr,experimental});
   await page.addScriptTag({url:'/js/background-effects.js'});
   await page.evaluate(()=>OSRS_WORLD_POLY_BG.init());
   frames.push(await page.evaluate(async()=>{
    const canvas=document.querySelector('#worldBgCanvas'),ctx=canvas.getContext('2d'),hashes=[];
    for(let i=0;i<48;i++){
     window.frames.splice(0).forEach(cb=>cb(1000+i*137));
     if([0,1,7,23,47].includes(i)){
      const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const hash=await crypto.subtle.digest('SHA-256',data);
      hashes.push(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join(''));
     }
    }
    return {hashes,partialCopies:window.partialCopies};
   }));
  }
  expect(frames[1].hashes,JSON.stringify({width,height,dpr})).toEqual(frames[0].hashes);
  if(width>=900&&Number.isInteger(width*dpr)&&Number.isInteger(height*dpr))expect(frames[1].partialCopies).toBeGreaterThan(0);
 }
});
