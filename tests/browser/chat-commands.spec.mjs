import {test,expect} from '@playwright/test';
test('retired coffer command is absent',async({page})=>{
 await page.goto('/radio-banned.html');
 await page.addScriptTag({url:'/js/chat-commands.js'});
 const names=await page.evaluate(()=>window.OSRS_CHAT_COMMANDS.suggestions('/',true).map(c=>c.name));
 expect(names).toEqual(['/pomoc','/ogloszenia','/reset']);
});
