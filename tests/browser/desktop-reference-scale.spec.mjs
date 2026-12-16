import { test, expect } from '@playwright/test';

test('desktop reference scales proportionally and retains compact mobile fit', async ({page}) => {
  await page.goto('/radio-banned.html');
  const source = await page.evaluate(async () => (await fetch('/js/responsive-scale.js')).text());
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}#sample{position:absolute;left:400px;top:200px;width:800px;height:100px}</style><div id="sample"></div>');
  await page.setViewportSize({width:2560,height:1440});
  await page.addScriptTag({content:source});
  const root=page.locator('html');
  await expect(root).toHaveAttribute('data-mennica-scale','desktop-reference');
  await expect(root).toHaveCSS('zoom','1');
  const reference=await page.locator('#sample').boundingBox();
  await page.setViewportSize({width:1920,height:1080});
  await expect(root).toHaveCSS('zoom','0.75');
  const scaled=await page.locator('#sample').boundingBox();
  for(const key of ['x','y','width','height']) expect(scaled[key]).toBeCloseTo(reference[key]*0.75,1);
  await page.setViewportSize({width:390,height:844});
  await expect(root).toHaveAttribute('data-mennica-scale','scroll');
  await expect(root).toHaveCSS('zoom','0.55');
});
