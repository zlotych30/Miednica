import {test,expect} from '@playwright/test';
test('dirty snow preserves every pixel through motion and resizing',async({page})=>{
 test.setTimeout(180000);
 const results=[];
 for(const experimental of [false,true]){
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/radio-banned.html');
  await page.evaluate(experimental=>{
   document.body.innerHTML='<canvas id="snowCanvas"></canvas>';
   let seed=123456;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
   window.__OSRS_SNOW_DIRTY_EXPERIMENT__=experimental;
   window.snowFrames=[];window.requestAnimationFrame=cb=>{window.snowFrames.push(cb);return window.snowFrames.length};
   window.snowCleared=0;
   const clear=CanvasRenderingContext2D.prototype.clearRect;
   CanvasRenderingContext2D.prototype.clearRect=function(x,y,w,h){if(this.canvas.id==='snowCanvas')window.snowCleared+=w*h;return clear.call(this,x,y,w,h)};
  },experimental);
  await page.addScriptTag({url:'/js/background-effects.js'});
  await page.evaluate(()=>OSRS_SNOW.init());
  const hashes=[];
  for(const [width,height] of [[1440,900],[390,844],[1280,720]]){
   await page.evaluate(({width,height})=>{
    Object.defineProperty(window,'innerWidth',{configurable:true,value:width});
    Object.defineProperty(window,'innerHeight',{configurable:true,value:height});
    window.dispatchEvent(new Event('resize'));
   },{width,height});
   await expect.poll(()=>page.evaluate(()=>{const c=document.querySelector('#snowCanvas');return [c.width,c.height,innerWidth,innerHeight]})).toEqual([width,height,width,height]);
   hashes.push(...await page.evaluate(async()=>{
    const canvas=document.querySelector('#snowCanvas'),ctx=canvas.getContext('2d'),out=[];
    for(let i=0;i<180;i++){
     window.snowFrames.splice(0).forEach(cb=>cb(i*16.667));
     if([0,1,29,89,179].includes(i)){
      const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const hash=await crypto.subtle.digest('SHA-256',data);
      out.push(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
     }
    }return out;
   }));
  }
  results.push({hashes,cleared:await page.evaluate(()=>window.snowCleared)});
 }
 console.log('SNOW_DIRTY_PROFILE '+JSON.stringify(results.map(r=>({cleared:r.cleared}))));
 expect(results[1].hashes).toEqual(results[0].hashes);
 expect(results[1].cleared).toBeLessThan(results[0].cleared*0.05);
});
