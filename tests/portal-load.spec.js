'use strict';
const { test, expect } = require('@playwright/test');
test('portal loads each view without redundant data requests', async ({ page }, info) => {
  const errors = [];
  const calls = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    const p = new URL(req.url()).pathname;
    if (p.startsWith('/api/')) calls.push(p);
  });
  for (const view of ['', 'umowy', 'platnosci', 'nieruchomosci']) {
    calls.length = 0;
    await page.goto('about:blank');
    await page.goto('/' + (view ? '#' + view : ''), { waitUntil: 'networkidle' });
    await expect(page.locator('#view-root')).not.toBeEmpty();
    expect(calls.filter((p) => p === '/api/dashboard/badges')).toHaveLength(1);
    expect(calls.length).toBeLessThanOrEqual({ '': 4, umowy: 3, platnosci: 5, nieruchomosci: 6 }[view]);
    await expect(page.locator('#retry-view')).toHaveCount(0);
    await expect(page.locator('script[src^="/app.js"]')).toHaveAttribute(
      'src',
      /^\/app\.js\?v=[0-9a-f]{20}$/,
    );
    await page.screenshot({ path: info.outputPath((view || 'home') + '.png') });
  }
  expect(errors).toEqual([]);
});
test('unavailable contracts never show empty units and can be retried', async ({ page }) => {
  await page.route('**/api/contracts', (r) => r.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.goto('/#nieruchomosci');
  await expect(page.getByRole('button', { name: 'Spróbuj ponownie' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dodaj najemcę' })).toHaveCount(0);
  await page.unroute('**/api/contracts');
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.locator('#btn-add-prop')).toBeVisible();
});

test('browser script is versioned, compressed and served intact', async ({ request }) => {
  const index = await (await request.get('/')).text();
  const url = index.match(/src="(\/app\.js\?v=[0-9a-f]{20})"/)[1];
  const zipped = await request.get(url, { headers: { 'Accept-Encoding': 'gzip' } });
  const plain = await request.get(url, { headers: { 'Accept-Encoding': 'identity' } });
  expect(zipped.headers()['content-encoding']).toBe('gzip');
  expect(plain.headers()['content-encoding']).toBeUndefined();
  expect(zipped.headers()['vary']).toContain('Accept-Encoding');
  expect(zipped.headers()['cache-control']).toContain('immutable');
  expect((await request.get('/app.js?v=stale')).headers()['cache-control']).toBe('no-cache');
  expect(await zipped.text()).toBe(await plain.text());
  expect(Number(zipped.headers()['content-length'])).toBeLessThan(
    Number(plain.headers()['content-length']) / 2,
  );
});
