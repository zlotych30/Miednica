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
