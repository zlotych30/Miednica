import {test,expect} from '@playwright/test';
test('cached brazier sprites preserve flame appearance across themes',async({page})=>{
 test.setTimeout(180000);
 const results=[];
 for(const experimental of [false,true]){
  await page.goto('/radio-banned.html');
  await page.evaluate(experimental=>{
   document.body.innerHTML='<canvas id="osrsBrazierLeft" width="300" height="500"></canvas><canvas id="osrsBrazierRight" width="300" height="500"></canvas>';
   let seed=123456;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
   window.__OSRS_BRAZIER_SPRITE_EXPERIMENT__=experimental;
   window.frames=[];window.requestAnimationFrame=cb=>{window.frames.push(cb);return window.frames.length};
   window.gradientCount=0;
   const radial=CanvasRenderingContext2D.prototype.createRadialGradient;
   CanvasRenderingContext2D.prototype.createRadialGradient=function(...args){if(this.canvas.id.startsWith('osrsBrazier'))window.gradientCount++;return radial.apply(this,args)};
  },experimental);
  await page.addScriptTag({content:'const OSRS_CORE = { showToast() {} };'});
  await page.addScriptTag({url:'/js/braziers.js'});
  results.push(await page.evaluate(()=>{
   OSRS_BRAZIERS.init();
   const snapshots=[];
   for(let i=0;i<90;i++){
    if(i===30||i===60)OSRS_BRAZIERS.cycleTheme();
    window.frames.splice(0).forEach(cb=>cb(1000+i*137));
    if([1,15,29,31,45,59,61,75,89].includes(i)){
     for(const canvas of document.querySelectorAll('canvas'))snapshots.push(canvas.toDataURL());
    }
   }
   return {snapshots,count:window.gradientCount};
  }));
 }
 expect(results[1].count).toBeLessThan(results[0].count*0.1);
 const metrics=await page.evaluate(async({before,after})=>{
  async function pixels(src){const img=new Image();img.src=src;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data}
  const out=[];
  for(let i=0;i<before.length;i++){
   const a=await pixels(before[i]),b=await pixels(after[i]);let sum=0,large=0,max=0;
   for(let j=0;j<a.length;j+=4){let pixelMax=0;for(let k=0;k<4;k++){const d=Math.abs(a[j+k]-b[j+k]);sum+=d;pixelMax=Math.max(pixelMax,d)}max=Math.max(max,pixelMax);if(pixelMax>8)large++}
   out.push({mean:sum/a.length,above8:large/(a.length/4),max});
  }return out;
 },{before:results[0].snapshots,after:results[1].snapshots});
 console.log('BRAZIER_SPRITE_VISUAL_PROFILE '+JSON.stringify({counts:results.map(r=>r.count),metrics}));
 for(const m of metrics){expect(m.mean).toBeLessThan(1);expect(m.above8).toBeLessThan(0.005)}
});
