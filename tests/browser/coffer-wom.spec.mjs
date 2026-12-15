import {test,expect} from '@playwright/test';
test('coffer displays fixture amount and WOM activity uses local fallback',async({page})=>{
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin!=='http://127.0.0.1:4173')return route.abort();
  if(u.pathname==='/api/clan-coffer')return route.fulfill({json:{amount:123456}});
  if(u.pathname==='/api/wom/activity')return route.fulfill({json:[{type:'joined',player:{displayName:'Fixture Player'}}]});
  if(u.pathname.startsWith('/api/'))return route.abort();
  return route.continue();
 });
 await page.goto('/',{waitUntil:'domcontentloaded'});
 await expect(page.locator('#clanActivityList')).toContainText('Fixture Player');
 const trigger=page.locator('#clanCofferTrigger');
 await expect(trigger).toBeEnabled();
 // Exercise the module handler independently of page overlays and responsive layout.
 await trigger.evaluate(el=>el.click());
 await expect(page.locator('#clanCofferValue')).toHaveText('123,456 GP');
 await expect(trigger).toHaveAttribute('aria-expanded','true');
 await expect(trigger).toHaveAttribute('aria-expanded','false',{timeout:6000});
});
