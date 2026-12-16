import {test,expect} from '@playwright/test';

// Compare the actual browser-composited header, including CSS blur and transform,
// at identical random seeds and animation times. Keep the experiment opt-in.
test('measure visual differences in static world compositor',async({browser},info)=>{
 test.setTimeout(120000);
 const results=[];
 for(const height of [600,800,1000]){
  const captures=[];
  for(const experimental of [false,true]){
   const page=await browser.newPage({...info.project.use,viewport:{width:1440,height},baseURL:'http://127.0.0.1:4173'});
   try{
    await page.goto('/radio-banned.html');
    await page.evaluate(({height,experimental})=>{
     document.body.style.cssText='margin:0;background:#171717';document.body.innerHTML='<canvas id="worldBgCanvas" style="position:fixed;inset:0;width:100vw;height:100vh;display:block"></canvas>';
     let seed=123456;
     Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
     window.__OSRS_WORLD_LAYER_EXPERIMENT__=experimental;
     window.frames=[];window.requestAnimationFrame=cb=>{window.frames.push(cb);return window.frames.length};
     window.IntersectionObserver=class{constructor(){}observe(){}};
    },{height,experimental});
    await page.addScriptTag({url:'/js/background-effects.js'});
    await page.evaluate(()=>OSRS_WORLD_POLY_BG.init());
    if(experimental)await expect(page.locator('#worldBgCanvas')).toHaveCSS('background-image',/data:image\/png/);
    const frames=[];
    for(const time of [1000,2370,5110]){
     await page.evaluate(time=>window.frames.splice(0).forEach(cb=>cb(time)),time);
     frames.push((await page.locator('#worldBgCanvas').screenshot({scale:'css'})).toString('base64'));
    }
    captures.push(frames);
   }finally{await page.close();}
  }
  const page=await browser.newPage();
  try{
   for(let i=0;i<3;i++){
    const metrics=await page.evaluate(async({a,b})=>{
     async function decode(s){const im=new Image();im.src='data:image/png;base64,'+s;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
     const x=await decode(a),y=await decode(b);let sum=0,max=0,changed=0;
     for(let j=0;j<x.length;j+=4){let d=0;for(let k=0;k<3;k++){const v=Math.abs(x[j+k]-y[j+k]);sum+=v;d=Math.max(d,v);}max=Math.max(max,d);if(d>8)changed++;}
     return {meanAbsoluteError:sum/(x.length/4*3),maxChannelDifference:max,pixelsAbove8:changed/(x.length/4)};
    },{a:captures[0][i],b:captures[1][i]});
    results.push({height,frame:i,...metrics});
    await info.attach('world-'+height+'-'+i+'-original',{body:Buffer.from(captures[0][i],'base64'),contentType:'image/png'});
    await info.attach('world-'+height+'-'+i+'-experiment',{body:Buffer.from(captures[1][i],'base64'),contentType:'image/png'});
   }
  }finally{await page.close();}
 }
 console.log('WORLD_VISUAL_PROFILE '+info.project.name+' '+JSON.stringify(results));
 // Diagnostic only: a passing run is not an equivalence verdict.
 expect(results).toHaveLength(9);
 for(const result of results){expect(result.meanAbsoluteError).toBeLessThan(1);expect(result.pixelsAbove8).toBeLessThan(0.005);}
});
