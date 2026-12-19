import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

test('capture isolated API request attempts', async ({ page }, testInfo) => {
  test.setTimeout(150000);
  const records = [];
  let phase = 'startup';
  let started = Date.now();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== 'http://127.0.0.1:4173' || !url.pathname.startsWith('/api/')) return;
    records.push({ phase, elapsedMs: Date.now() - started, method: request.method(), path: url.pathname });
  });
  // Never send traffic to production or external services.
  // This scenario measures failure-mode request attempts, not successful API traffic.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1:4173') return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"isolated audit fixture"}' });
    return route.continue();
  });
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.locator('#mennicaRadioDock')).toHaveCount(1);
  await page.waitForTimeout(10000);
  phase = 'steady';
  started = Date.now();
  await page.waitForTimeout(65000);
  const elapsedMs = Date.now() - started;
  phase = 'finished';
  const counts = {};
  for (const r of records.filter(r => r.phase === 'steady')) {
    const key = r.method + ' ' + r.path;
    counts[key] = (counts[key] || 0) + 1;
  }
  const total = Object.values(counts).reduce((a,b) => a+b, 0);
  const report = { scenario: 'isolated HTTP 503 fixture; not production usage', project: testInfo.project.name, elapsedMs, total, requestsPerMinute: total * 60000 / elapsedMs, counts, records };
  const path = testInfo.outputPath('request-audit.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(report, null, 2));
  console.log('REQUEST_AUDIT ' + JSON.stringify(report));
  expect(records.length).toBeGreaterThan(0);
});

test('compare combined opt-in HTTP polling and shared realtime', async ({page},info)=>{
 test.setTimeout(220000);
 const origin='http://127.0.0.1:4173';
 let enabled=false,counts={},connections=0;
 await page.routeWebSocket('**/*',ws=>{if(new URL(ws.url()).pathname==='/api/realtime')connections++;else ws.close();});
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin)return route.abort();
  if(u.pathname.startsWith('/api/')){
   const key=route.request().method()+' '+u.pathname;counts[key]=(counts[key]||0)+1;
   return route.fulfill({status:503,contentType:'application/json',body:'{"error":"isolated audit fixture"}'});
  }
  return route.continue();
 });
 await page.addInitScript(()=>{if(sessionStorage.getItem('combined-audit')==='true'){
  for(const flag of ['REALTIME_RADIO','REALTIME_CHAT','REALTIME_BOSS_WEEK','REALTIME_ANNOUNCEMENTS','ADAPTIVE_ADMIN','SHARED_HEARTBEAT','ADAPTIVE_TELEMETRY','SHARED_TELEMETRY'])window['OSRS_'+flag+'_ENABLED']=true;
 }});
 await page.route(origin+'/',async route=>{
  if(!enabled)return route.fallback();
  const response=await route.fetch();
  const html=(await response.text()).replace(/<head[^>]*>/i,m=>m+'<script src="/js/realtime-client.js"></script><script src="/js/realtime-polling.js"></script><script src="/js/realtime-shared.js"></script>');
  return route.fulfill({response,body:html});
 });
 async function measure(){await page.waitForTimeout(10000);counts={};const start=Date.now();await page.waitForTimeout(65000);const elapsedMs=Date.now()-start;return {counts:{...counts},elapsedMs,total:Object.values(counts).reduce((a,b)=>a+b,0),connections};}
 await page.goto('/');await expect(page.locator('#mennicaRadioDock')).toHaveCount(1);
 const before=await measure();
 enabled=true;await page.evaluate(()=>sessionStorage.setItem('combined-audit','true'));await page.reload();
 await expect.poll(()=>connections).toBeGreaterThan(0);
 const after=await measure();
 expect(after.total).toBeLessThan(before.total);
 const report={scenario:'combined opt-in, HTTP 503 fixture, mocked websocket, no active player',project:info.project.name,before,after,reduction:1-(after.total/after.elapsedMs)/(before.total/before.elapsedMs)};
 const path=info.outputPath('combined-request-audit.json');mkdirSync(dirname(path),{recursive:true});writeFileSync(path,JSON.stringify(report,null,2));console.log('COMBINED_REQUEST_AUDIT '+JSON.stringify(report));
});
