import {test,expect} from '@playwright/test';
for(const fallback of [false,true]){
 test('GE prices '+(fallback?'direct fallback':'filtered proxy'),async({page})=>{
  const data=Object.fromEntries(['20997','22486','27277','34717'].map(id=>[id,{high:123456,low:120000}]));
  let direct=0,proxy=0;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/api/ge-prices'){proxy++;return route.fulfill({status:fallback?502:200,json:{data}});}
   if(u.hostname==='prices.runescape.wiki'){direct++;return route.fulfill({json:{data}});}
   if(u.hostname!=='127.0.0.1'&&u.hostname!=='localhost'||u.pathname.startsWith('/api/'))return route.abort();
   return route.continue();
  });
  await page.goto('/');
  await expect(page.locator('#high-20997')).toHaveText('123,456 gp');
  expect(proxy).toBeGreaterThan(0);
  if(fallback)expect(direct).toBeGreaterThan(0);
 });
}
