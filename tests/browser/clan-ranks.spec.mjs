import {test,expect} from '@playwright/test';
test('one shared snapshot, normalized names, safe markup and proportional icon',async({page})=>{
 let calls=0;
 await page.route('**/rank-fixture',r=>r.fulfill({contentType:'text/html',body:
  '<!doctype html><link rel="stylesheet" href="/css/clan-ranks.css"><span id="small" style="font-size:10px"></span><span id="large" style="font-size:20px"></span><span id="unknown"></span><span id="safe"></span><script src="/js/clan-ranks.js"></script>'}));
 await page.route('**/api/clan/roster',r=>{calls++;return r.fulfill({json:[{name:'30zl',rank:'Owner'},{name:'A B',rank:'Captain'}]});});
 await page.goto('/rank-fixture');
 await page.evaluate(async()=>{
  const api=window.OSRS_CLAN_RANKS;
  api.set(document.getElementById('small'),'30ZL');
  api.set(document.getElementById('large'),'A_B');
  api.set(document.getElementById('unknown'),'Unknown');
  document.getElementById('safe').innerHTML=api.html('<img src=x>');
  await api.ready;
 });
 await expect(page.locator('#small img')).toHaveAttribute('src','/images/clan-ranks/3063.webp');
 await expect(page.locator('#large img')).toHaveAttribute('src','/images/clan-ranks/3102.webp');
 await expect(page.locator('#unknown img,#safe img')).toHaveCount(0);
 await expect(page.locator('#safe')).toHaveText('<img src=x>');
 const sizes=await page.locator('#small img,#large img').evaluateAll(imgs=>imgs.map(i=>parseFloat(getComputedStyle(i).width)));
 expect(sizes[1]/sizes[0]).toBeCloseTo(2);
 expect(calls).toBe(1);
});
