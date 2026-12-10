'use strict';
// Render the application's real public templates with synthetic feature flags.
// Route fulfillment is confined to this Playwright context, never the running app.
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { capture, installCanvasProbe, PNG } = require('./contrast-probe');
const views = require('../src/views/landing');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'data/contrast-review'),
  phase = process.argv[2] || 'before';
async function main() {
  const browser = await chromium.launch();
  const rows = [],
    comparisons = [];
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        reducedMotion: 'reduce',
      });
      await context.addInitScript(installCanvasProbe);
      if (phase === 'before')
        await context.route('**/landing.css*', (r) =>
          r.fulfill({ path: path.join(out, 'baseline-assets/landing.css'), contentType: 'text/css' }),
        );
      await context.route('https://challenges.cloudflare.com/**', (r) => r.abort());
      const templates = {
        landing: views.renderLanding({
          registrationEnabled: true,
          passwordResetEnabled: true,
          encodedNext: '%2F',
          isLoginPath: false,
        }),
        login: views.renderLanding({
          registrationEnabled: true,
          passwordResetEnabled: true,
          encodedNext: '%2F',
          isLoginPath: true,
        }),
        registration: views.renderRegistration({ registrationEnabled: true, turnstileSiteKey: '' }),
        reset: views.renderPasswordReset({ passwordResetEnabled: true, turnstileSiteKey: '' }),
      };
      const page = await context.newPage();
      for (const [name, html] of Object.entries(templates)) {
        await context.route('**/__contrast-public', (r) =>
          r.fulfill({ body: html, contentType: 'text/html' }),
        );
        await page.goto('http://127.0.0.1:8196/__contrast-public');
        await page.mouse.move(width - 2, 2);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(100);
        for (const state of ['top', 'bottom', 'hover']) {
          if (state === 'bottom')
            await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          if (state === 'hover') {
            const button = page.locator('.submit').first();
            if (!(await button.count())) continue;
            await button.hover();
          }
          const id = `public-${name}-${state}-${width}`,
            result = await capture(page);
          for (const suffix of ['normal', 'surfaces'])
            fs.writeFileSync(
              path.join(out, phase, id + (suffix === 'normal' ? '' : '-surfaces') + '.png'),
              result[suffix],
            );
          fs.writeFileSync(path.join(out, phase, id + '.json'), JSON.stringify(result.records, null, 2));
          rows.push(...result.records.map((r) => ({ ...r, screen: id })));
          if (phase === 'after') {
            const a = PNG.sync.read(fs.readFileSync(path.join(out, 'before', id + '-surfaces.png'))),
              b = PNG.sync.read(result.surfaces);
            let changed = 0;
            for (let i = 0; i < a.data.length; i += 4)
              if ([0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[i + c]) > 2)) changed++;
            comparisons.push({ screen: id, changedPixels: changed });
          }
          console.log(
            id,
            result.records.filter((r) => r.fails).map((r) => [r.text, r.ratio, r.selector]),
          );
        }
        await context.unroute('**/__contrast-public');
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(
    path.join(out, phase, 'public-summary.json'),
    JSON.stringify({ failures: rows.filter((r) => r.fails), comparisons }, null, 2),
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
