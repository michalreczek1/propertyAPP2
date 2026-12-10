'use strict';
const path = require('path');
const { PNG } = require(path.resolve(__dirname, '../node_modules/playwright-core/lib/utilsBundle.js'));

function luminance(rgb) {
  return rgb
    .map((v) => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    })
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function parseColor(value) {
  if (value.startsWith('#')) {
    let hex = value.slice(1);
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const nums = value.match(/[\d.]+/g)?.map(Number);
  return nums?.length >= 3 ? [nums[0], nums[1], nums[2], nums[3] ?? 1] : null;
}
function ratio(fg, bg, opacity = 1) {
  const alpha = (fg[3] ?? 1) * opacity;
  const paint = fg.slice(0, 3).map((v, i) => v * alpha + bg[i] * (1 - alpha));
  const a = luminance(paint),
    b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function installCanvasProbe() {
  window.__contrastCanvasRecords = [];
  const original = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
    if (window.__contrastHideCanvasText === 'all') return;
    if (
      window.__contrastHideCanvasText === 'visible' &&
      document.elementFromPoint(
        this.canvas.getBoundingClientRect().x + this.canvas.clientWidth / 2,
        this.canvas.getBoundingClientRect().y + this.canvas.clientHeight / 2,
      ) === this.canvas
    )
      return;
    const m = this.getTransform(),
      metrics = this.measureText(text),
      box = this.canvas.getBoundingClientRect();
    const corners = [
      [x - metrics.actualBoundingBoxLeft, y - metrics.actualBoundingBoxAscent],
      [x + metrics.actualBoundingBoxRight, y + metrics.actualBoundingBoxDescent],
    ].map(([px, py]) => ({
      x: box.x + ((m.a * px + m.c * py + m.e) * box.width) / this.canvas.width,
      y: box.y + ((m.b * px + m.d * py + m.f) * box.height) / this.canvas.height,
    }));
    const size = Number(this.font.match(/([\d.]+)px/)?.[1] || 12);
    window.__contrastCanvasRecords.push({
      kind: 'canvas',
      text: String(text),
      selector: 'canvas#' + this.canvas.id,
      color: String(this.fillStyle),
      opacity: this.globalAlpha,
      font: this.font,
      size,
      weight: /bold|[7-9]00/.test(this.font) ? 700 : 400,
      rects: [
        {
          x: Math.min(...corners.map((p) => p.x)),
          y: Math.min(...corners.map((p) => p.y)),
          width: Math.abs(corners[1].x - corners[0].x),
          height: Math.abs(corners[1].y - corners[0].y),
        },
      ],
    });
    if (window.__contrastCanvasRecords.length > 10000) window.__contrastCanvasRecords.splice(0, 5000);
    return original.call(this, text, x, y, ...rest);
  };
}

async function capture(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.__contrastCanvasRecords = [];
    if (window.Chart)
      Object.values(Chart.instances).forEach((chart) => {
        chart.stop();
        chart.update('none');
      });
  });
  const records = await page.evaluate(() => {
    const records = [],
      targets = [];
    const opacity = (el) => {
      let a = 1;
      for (let p = el; p; p = p.parentElement) a *= Number(getComputedStyle(p).opacity);
      return a;
    };
    const descriptor = (el) =>
      [
        el.parentElement?.tagName.toLowerCase() + '.' + [...(el.parentElement?.classList || [])].join('.'),
        el.tagName.toLowerCase() + (el.id ? '#' + el.id : '.' + [...el.classList].join('.')),
      ].join(' > ');
    const visible = (el, r) => {
      if (
        r.width < 1 ||
        r.height < 1 ||
        r.x + r.width < 0 ||
        r.y + r.height < 0 ||
        r.x >= innerWidth ||
        r.y >= innerHeight
      )
        return false;
      if (getComputedStyle(el).visibility !== 'visible' || opacity(el) < 0.05) return false;
      const x = Math.max(0, Math.min(innerWidth - 1, r.x + r.width / 2)),
        y = Math.max(0, Math.min(innerHeight - 1, r.y + r.height / 2));
      const hit = document.elementFromPoint(x, y);
      return hit && (el.contains(hit) || hit.contains(el));
    };
    const add = (el, text, rects, kind, color, extra = {}) => {
      rects = rects
        .filter((r) => visible(el, r))
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
      if (!rects.length || !text.trim()) return;
      const cs = getComputedStyle(el);
      records.push({
        kind,
        text: text.trim(),
        selector: descriptor(el),
        color: color || cs.webkitTextFillColor || cs.color,
        opacity: opacity(el),
        size: parseFloat(cs.fontSize),
        weight: Number(cs.fontWeight) || 400,
        rects,
        exempt: !!el.closest(':disabled'),
        ...extra,
      });
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode,
        el = node.parentElement;
      if (!el || !node.textContent.trim() || el.closest('script,style,select,svg,noscript')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const prefix = node.textContent.match(/^[\s＋+]+(?=[\p{L}])/u);
      if (prefix) range.setStart(node, prefix[0].length);
      const old = records.length;
      add(el, node.textContent, [...range.getClientRects()], 'dom');
      targets.push({ kind: 'node', node, visible: records.length > old });
    }
    for (const el of document.querySelectorAll('svg text')) {
      const old = records.length;
      add(el, el.textContent, [el.getBoundingClientRect()], 'svg', getComputedStyle(el).fill);
      targets.push({ kind: 'svg', el, visible: records.length > old });
    }
    for (const el of document.querySelectorAll(
      'input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea',
    )) {
      const placeholder = !el.value && el.placeholder,
        style = placeholder ? getComputedStyle(el, '::placeholder') : getComputedStyle(el);
      const r = el.getBoundingClientRect();
      r.x += parseFloat(getComputedStyle(el).paddingLeft) || 0;
      r.y += 4;
      r.width -= 16;
      r.height -= 8;
      const old = records.length;
      add(el, el.value || el.placeholder || '', [r], 'input', style.color, {
        opacity: opacity(el) * (placeholder ? Number(style.opacity) : 1),
      });
      targets.push({ kind: 'input', el, visible: records.length > old });
    }
    for (const el of document.querySelectorAll('[data-label]')) {
      const cs = getComputedStyle(el, '::before');
      if (cs.display === 'none' || cs.content === 'none' || !el.dataset.label) continue;
      const b = el.getBoundingClientRect(),
        r = { x: b.x + 12, y: b.y + 8, width: Math.min(120, b.width * 0.36), height: b.height - 16 };
      const old = records.length;
      add(el, el.dataset.label, [r], 'pseudo', cs.color, {
        size: parseFloat(cs.fontSize),
        weight: Number(cs.fontWeight) || 400,
      });
      targets.push({ kind: 'pseudo', el, visible: records.length > old });
    }
    window.__contrastTargets = targets;
    window.__contrastScroll = document.querySelector('.content')?.scrollTop || 0;
    return records.concat(
      window.__contrastCanvasRecords.filter((row) =>
        row.rects.some((r) => {
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return hit?.tagName === 'CANVAS';
        }),
      ),
    );
  });
  const normal = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => {
    const sheet = document.createElement('style');
    sheet.nonce = document.querySelector('meta[name=csp-style-nonce]')?.content || '';
    sheet.id = 'contrast-probe-style';
    sheet.textContent =
      '[data-contrast-input]::placeholder,[data-contrast-pseudo]::before { color:transparent!important; -webkit-text-fill-color:transparent!important; text-shadow:none!important }';
    document.head.append(sheet);
    window.__contrastErase = function (all) {
      for (const target of window.__contrastTargets) {
        if (target.erased || (!all && !target.visible)) continue;
        target.erased = true;
        if (target.kind === 'node') {
          const span = document.createElement('contrast-probe-text');
          span.style.display = 'contents';
          span.style.color = 'transparent';
          span.style.webkitTextFillColor = 'transparent';
          span.style.textShadow = 'none';
          target.node.replaceWith(span);
          span.append(target.node);
          target.span = span;
        } else {
          target.style = target.el.getAttribute('style');
          if (target.kind === 'svg') target.el.style.setProperty('fill', 'transparent', 'important');
          if (target.kind === 'input') {
            target.el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
            target.el.setAttribute('data-contrast-input', '');
          }
          if (target.kind === 'pseudo') target.el.setAttribute('data-contrast-pseudo', '');
        }
      }
    };
    window.__contrastErase(false);
    if (document.querySelector('.content'))
      document.querySelector('.content').scrollTop = window.__contrastScroll;
    window.__contrastHideCanvasText = 'visible';
    if (window.Chart)
      Object.values(Chart.instances).forEach((c) => {
        c.stop();
        c.update('none');
      });
  });
  const background = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => {
    window.__contrastErase(true);
    window.__contrastHideCanvasText = 'all';
    if (window.Chart)
      Object.values(Chart.instances).forEach((c) => {
        c.stop();
        c.update('none');
      });
    if (document.querySelector('.content'))
      document.querySelector('.content').scrollTop = window.__contrastScroll;
  });
  const surfaces = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => {
    for (const target of window.__contrastTargets) {
      if (!target.erased) continue;
      if (target.span) target.span.replaceWith(target.node);
      else {
        if (target.style === null) target.el.removeAttribute('style');
        else target.el.setAttribute('style', target.style);
        target.el.removeAttribute('data-contrast-input');
        target.el.removeAttribute('data-contrast-pseudo');
      }
    }
    document.getElementById('contrast-probe-style').remove();
    window.__contrastHideCanvasText = false;
    if (window.Chart)
      Object.values(Chart.instances).forEach((c) => {
        c.stop();
        c.update('none');
      });
  });
  const a = PNG.sync.read(normal),
    b = PNG.sync.read(background);
  const mask = new Uint8Array(a.width * a.height);
  for (let i = 0; i < mask.length; i++)
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]))) > 3) mask[i] = 1;
  for (const record of records) {
    const color = parseColor(record.color);
    if (!color) continue;
    let min = Infinity,
      max = 0,
      worst = null,
      samples = 0;
    for (const rect of record.rects)
      for (
        let y = Math.max(0, Math.floor(rect.y));
        y < Math.min(a.height, Math.ceil(rect.y + rect.height));
        y++
      )
        for (
          let x = Math.max(0, Math.floor(rect.x));
          x < Math.min(a.width, Math.ceil(rect.x + rect.width));
          x++
        ) {
          const pixel = y * a.width + x;
          if (!mask[pixel]) continue;
          const bg = [...b.data.subarray(pixel * 4, pixel * 4 + 3)],
            r = ratio(color, bg, record.opacity);
          samples++;
          if (r < min) {
            min = r;
            worst = bg;
          }
          max = Math.max(max, r);
        }
    record.ratio = Number.isFinite(min) ? min : null;
    record.maxRatio = max;
    record.background = worst;
    record.samples = samples;
    record.threshold = record.size >= 24 || (record.size >= 18.667 && record.weight >= 700) ? 3 : 4.5;
    record.decorative = /^[·×›←→+＋−]$/.test(record.text);
    record.fails =
      !record.decorative &&
      record.ratio !== null &&
      record.ratio + 0.000001 < record.threshold &&
      !record.exempt;
  }
  return { normal, background, surfaces, records, mask, width: a.width, height: a.height };
}
module.exports = { capture, installCanvasProbe, ratio, parseColor, PNG };
