'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const name of ['styles.css', 'landing.css']) {
      const before = fs.readFileSync(path.resolve('data/contrast-review/baseline-assets', name), 'utf8'),
        after = fs.readFileSync(path.resolve('public', name), 'utf8');
      const snapshots = await page.evaluate(
        (texts) =>
          texts.map((text) => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(text);
            const out = {};
            function walk(rules, parents = []) {
              for (const rule of rules) {
                if (rule.cssRules)
                  walk(rule.cssRules, [...parents, rule.conditionText || rule.name || 'group']);
                else if (rule.style) {
                  const declarations = [...rule.style]
                    .filter((p) => p !== 'color' && !p.startsWith('--text-'))
                    .map((p) => [p, rule.style.getPropertyValue(p), rule.style.getPropertyPriority(p)]);
                  if (declarations.length) {
                    const key = [...parents, rule.selectorText].join(' / ');
                    (out[key] ||= []).push(declarations);
                  }
                }
              }
            }
            walk(sheet.cssRules);
            return out;
          }),
        [before, after],
      );
      assert.deepEqual(snapshots[1], snapshots[0], name + ' changes a property other than text color');
      console.log(name + ': all non-text-color declarations unchanged');
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
