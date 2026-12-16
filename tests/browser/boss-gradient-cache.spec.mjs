import {test,expect} from '@playwright/test';
test('constant boss gradients are reused until resize',async({page})=>{
 await page.goto('/radio-banned.html');
 await page.evaluate(()=>{
  document.body.innerHTML='<div id="fixture" style="width:1440px;height:360px"><canvas id="headerBiomesCanvas"></canvas></div><canvas id="worldBgCanvas"></canvas>';
  window.constantGlows=0;window.dynamicGlows=0;
  const original=CanvasRenderingContext2D.prototype.createRadialGradient;
  CanvasRenderingContext2D.prototype.createRadialGradient=function(...args){
   if(this.canvas.id==='headerBiomesCanvas'){
    if(args[1]===-64||args[1]===-70||args[1]===-66)window.constantGlows++;
    else window.dynamicGlows++;
   }
   return original.apply(this,args);
  };
 });
 await page.addScriptTag({url:'/js/background-effects.js'});
 await page.evaluate(()=>OSRS_WORLD_POLY_BG.init());
 await expect.poll(()=>page.evaluate(()=>window.dynamicGlows)).toBeGreaterThan(4);
 expect(await page.evaluate(()=>window.constantGlows)).toBe(3);
 await page.evaluate(()=>{document.querySelector('#fixture').style.width='1450px';window.dispatchEvent(new Event('resize'));});
 await expect.poll(()=>page.evaluate(()=>window.constantGlows)).toBe(6);
});
