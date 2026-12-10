'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { capture, installCanvasProbe, PNG } = require('./contrast-probe');
const { seed } = require('./contrast-fixture');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'data/contrast-review');
const base = 'http://127.0.0.1:8196';
const phase = process.argv[2] || 'before';
if (!['before', 'after'].includes(phase)) throw new Error('Use before or after');
const folder = path.join(output, phase);
fs.mkdirSync(folder, { recursive: true });

async function main() {
  const fixture = await seed(base, output);
  const browser = await chromium.launch();
  const all = [],
    comparisons = [];
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        deviceScaleFactor: 1,
        timezoneId: 'Europe/Warsaw',
        reducedMotion: 'reduce',
      });
      await context.addInitScript(installCanvasProbe);
      await context.addInitScript(() =>
        document.addEventListener('DOMContentLoaded', () => {
          const s = document.createElement('style');
          s.nonce = document.querySelector('meta[name=csp-style-nonce]')?.content || '';
          s.textContent =
            '*,*::before,*::after{animation:none!important;transition:none!important;overflow-anchor:none!important}';
          document.head.append(s);
        }),
      );
      if (phase === 'before')
        for (const name of ['app.js', 'styles.css', 'landing.css'])
          await context.route('**/' + name + '*', (route) =>
            route.fulfill({
              path: path.join(output, 'baseline-assets', name),
              contentType: name.endsWith('.js') ? 'application/javascript' : 'text/css',
            }),
          );
      const page = await context.newPage();
      page.on('pageerror', (error) => {
        throw error;
      });
      const cases = [
        'dashboard',
        'najemcy',
        'platnosci',
        'nieruchomosci',
        'umowy',
        'raporty',
        'koszty',
        'zadania',
        'dokumenty',
        'ustawienia',
      ];
      async function record(name, keepPointer = false) {
        const existing = path.join(folder, `${name}-${width}.json`);
        if (process.env.CONTRAST_RESUME === '1' && fs.existsSync(existing)) {
          const data = JSON.parse(fs.readFileSync(existing, 'utf8'));
          all.push(...data.records.map((row) => ({ ...row, screen: `${name}-${width}` })));
          return;
        }
        if (!keepPointer) await page.mouse.move(width - 2, 2);
        await page.evaluate(async () => {
          await document.fonts.ready;
          if (window.Chart)
            Object.values(Chart.instances).forEach((c) => {
              c.stop();
              c.update('none');
            });
        });
        await page.waitForTimeout(150);
        const geometry = await page.evaluate(() =>
          [...document.querySelectorAll('body *')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width > 0 &&
                r.height > 0 &&
                r.x < innerWidth &&
                r.y < innerHeight &&
                r.right > 0 &&
                r.bottom > 0
              );
            })
            .map((el) => {
              const r = el.getBoundingClientRect(),
                s = getComputedStyle(el);
              return {
                tag: el.tagName,
                cls: String(el.className?.baseVal ?? el.className)
                  .replace(/csp-style-\d+/g, '')
                  .trim(),
                text: el.childElementCount ? '' : el.textContent?.trim().slice(0, 80),
                rect: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100),
                background: s.background,
                border: parseFloat(s.borderWidth) > 0 ? s.border : 'none',
                font: s.font,
                opacity: s.opacity,
              };
            }),
        );
        const result = await capture(page);
        const id = `${name}-${width}`;
        fs.writeFileSync(path.join(folder, id + '.png'), result.normal);
        fs.writeFileSync(path.join(folder, id + '-background.png'), result.background);
        fs.writeFileSync(path.join(folder, id + '-surfaces.png'), result.surfaces);
        fs.writeFileSync(
          path.join(folder, id + '.json'),
          JSON.stringify({ geometry, records: result.records }, null, 2),
        );
        all.push(...result.records.map((row) => ({ ...row, screen: id })));
        if (phase === 'after') {
          const before = JSON.parse(fs.readFileSync(path.join(output, 'before', id + '.json'), 'utf8'));
          const beforePNG = PNG.sync.read(fs.readFileSync(path.join(output, 'before', id + '-surfaces.png'))),
            afterPNG = PNG.sync.read(result.surfaces);
          let changedPixels = 0;
          for (let i = 0; i < beforePNG.data.length; i += 4)
            if ([0, 1, 2].some((c) => Math.abs(beforePNG.data[i + c] - afterPNG.data[i + c]) > 2))
              changedPixels++;
          const geometryChanges = geometry
            .map((row, index) => ({ row, old: before.geometry[index] }))
            .filter(
              ({ row, old }) =>
                !old ||
                row.tag !== old.tag ||
                row.cls !== old.cls ||
                row.text !== old.text ||
                row.rect.some((v, i) => Math.abs(v - old.rect[i]) > 0.1) ||
                row.background !== old.background ||
                row.border !== old.border ||
                row.font !== old.font ||
                row.opacity !== old.opacity,
            );
          comparisons.push({
            screen: id,
            backgroundChangedPixels: changedPixels,
            geometryChanges: geometryChanges.slice(0, 8),
            geometryChangeCount: geometryChanges.length,
            elementCountBefore: before.geometry.length,
            elementCountAfter: geometry.length,
          });
        }
        console.log(
          id,
          'text',
          result.records.length,
          'fail',
          result.records.filter((row) => row.fails).length,
        );
      }
      for (const view of cases) {
        await page.goto(base + '/?contrast=' + view + '#' + view);
        await page.waitForFunction(() => document.querySelector('.content')?.textContent.trim().length > 40);
        await page.waitForTimeout(300);
        await page.evaluate(() => {
          document.querySelector('.content').scrollTop = 0;
        });
        await record(view + '-top');
        await page.evaluate(() => {
          const el = document.querySelector('.content');
          el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
        });
        await page.waitForTimeout(80);
        await record(view + '-middle');
        await page.evaluate(() => {
          const el = document.querySelector('.content');
          el.scrollTop = el.scrollHeight;
        });
        await page.waitForTimeout(80);
        await record(view + '-bottom');
      }
      if (width === 1440) {
        await page.goto(base + '/#dashboard');
        await page.locator('.rail').hover();
        await page.waitForTimeout(500);
        await record('rail-expanded', true);
      }
      const modals = [
        ['payment', () => page.evaluate((id) => window.editPayment(id), fixture.payments[0].id)],
        ['tenant', () => page.evaluate((id) => window.openTenantDetails(id), fixture.tenants[0].id)],
        ['contract', () => page.evaluate((id) => window.editContract(id), fixture.contracts[0].id)],
        ['property', () => page.evaluate((id) => window.editProperty(id), fixture.properties[0].id)],
      ];
      for (const [name, open] of modals) {
        await page.goto(base + '/#dashboard');
        await page.waitForSelector('#dashboard-revenue');
        await open();
        await page.waitForSelector('#modal-root .modal');
        await record('modal-' + name);
        await page.evaluate(() => document.getElementById('modal-root').replaceChildren());
      }
      await page.goto(base + '/#dashboard');
      await page.waitForSelector('#dashboard-revenue');
      await page.locator('#dashboard-revenue').click();
      await record('modal-revenue');
      await page.evaluate(() => document.getElementById('modal-root').replaceChildren());
      await page.goto(base + '/#platnosci');
      await page.waitForSelector('[data-pay-id]');
      await page.locator('[data-pay-id]').first().click();
      await page.waitForSelector('#m-form [name=amount]');
      await record('modal-receipt');
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const failures = all.filter((row) => row.fails);
  const groups = {};
  for (const row of failures) {
    const key = row.color + ' | ' + row.selector;
    const previous = groups[key];
    if (!previous || row.ratio < previous.ratio)
      groups[key] = {
        color: row.color,
        selector: row.selector,
        ratio: row.ratio,
        background: row.background,
        text: row.text,
        size: row.size,
        opacity: row.opacity,
        screen: row.screen,
        kind: row.kind,
      };
  }
  fs.writeFileSync(
    path.join(folder, 'summary.json'),
    JSON.stringify(
      {
        phase,
        textSamples: all.length,
        failures: failures.length,
        groups: Object.values(groups).sort((a, b) => a.ratio - b.ratio),
        comparisons,
      },
      null,
      2,
    ),
  );
  if (
    phase === 'after' &&
    (failures.length ||
      comparisons.some((c) => c.geometryChangeCount || c.elementCountBefore !== c.elementCountAfter))
  ) {
    process.exitCode = 1;
  }
  console.log(
    'SUMMARY',
    JSON.stringify({
      phase,
      textSamples: all.length,
      failures: failures.length,
      groups: Object.keys(groups).length,
      layoutChanges: comparisons.filter((c) => c.geometryChangeCount).length,
      backgroundChanges: comparisons.filter((c) => c.backgroundChangedPixels).length,
    }),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
