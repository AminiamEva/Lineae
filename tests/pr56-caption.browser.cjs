// Step 1 caption rendering truth. The caption string is the serialization
// truth (checked in pr56-caption.test.mjs); this file checks what the reader
// actually sees: math rendered as MathLive fields instead of raw `$...$`,
// explicit `\\` as a real line break, source soft newlines collapsed, styles
// matching the measured line count, and captions that never disappear.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const RASTER = [
  { caption: '改变$R_1$的实验与理论曲线对比（$C_2=0.8\\,\\mu\\mathrm{F}$，$C=0.5\\,\\mu\\mathrm{F}$）。散点为实测数据，实线为理论曲线。', math: ['R_1', 'C_2=0.8\\,\\mu\\mathrm{F}', 'C=0.5\\,\\mu\\mathrm{F}'] },
  { caption: '本实验研究的参数空间散点图。横轴$\\gamma_1/g$，纵轴$\\gamma_2/g$；虚线为$\\gamma_1=\\gamma_2$的$\\mathcal{PT}$对称线。不同颜色代表不同的实验扫描方向。', math: ['\\gamma_1/g', '\\gamma_2/g', '\\gamma_1=\\gamma_2', '\\mathcal{PT}'] },
];

const TIKZ = [
  { caption: 'Montgomery 接线示意：同一块 $a\\times b\\times c$ 长方体单晶上，\n\t电流经一对相对侧面注入/流出、在另一对侧面测电压；(a)(b) 两组构型各测一次，即可自洽分离 $\\rho_a$ 与 $\\rho_b$。', math: ['a\\times b\\times c', '\\rho_a', '\\rho_b'] },
  { caption: 'van der Pauw 接线示意：四个小接触位于任意形状薄样品的周界上，\n\t两种电流/电压构型各测一次即可解出电阻率；加垂直磁场并正反场、正反电流平均可得霍尔载流子浓度与迁移率。', math: [] },
];

const LONG = '这是一段很长的纯文本题注，用来检验浏览器在有限版心宽度下是否按照实际渲染宽度自动折行，而不是根据原始 LaTeX 字符串的长度做出错误判断。题注继续扩展，包含实验条件、样品编号、测量温度与拟合参数的说明，并重复若干次以超过一行：样品编号 A1、A2、A3，测量温度 300K、250K、200K、150K，拟合参数 $\\alpha$ 与 $\\beta$，重复测量三次后取平均。';
const FORMS = [
  { caption: '', math: [], empty: true },
  { caption: '标题在图形上方。', math: [], above: true },
  { caption: '星号标题 $x_1$。', math: ['x_1'], starred: true },
  { caption: '源码软换行\n在这里折叠为空格。', math: [], soft: true },
  { caption: '第一行\\\\第二行', math: [], explicit: true },
  { caption: '价格 \\$5 与行内 \\(y^2\\)。', math: ['y^2'], dollars: 1 },
  { caption: '子图一\n$a_1$', math: ['a_1'], child: true },
  { caption: '总标题 $\\mathcal{PT}$。', math: ['\\mathcal{PT}'], group: true },
  { caption: '环绕图第一行\n第二行 $w_1$', math: ['w_1'], wrap: true },
  { caption: '短题注 $C_2=0.8\\,\\mu\\mathrm{F}$ 与 $R_1$。', math: ['C_2=0.8\\,\\mu\\mathrm{F}', 'R_1'] },
  { caption: '题注 $C_2=0.8\\,\\mu\\mathrm{F}$、$R_1=10\\,\\mathrm{k\\Omega}$、$L_1=2\\,\\mathrm{mH}$、$f=1\\,\\mathrm{kHz}$。', math: ['C_2=0.8\\,\\mu\\mathrm{F}', 'R_1=10\\,\\mathrm{k\\Omega}', 'L_1=2\\,\\mathrm{mH}', 'f=1\\,\\mathrm{kHz}'] },
  { caption: LONG, math: ['\\alpha', '\\beta'], long: true },
];

// Expected visible text: math segments disappear, `\\` becomes a line break,
// `\$` becomes a literal dollar, and source newlines are TeX whitespace.
function plainOf(source) {
  return source
    .replace(/\$[^$]*\$/g, '')
    .replace(/\\\([\s\S]*?\\\)/g, '')
    .replace(/\\\\/g, '')
    .replace(/\\\$/g, '$')
    .replace(/\s+/g, ' ')
    .trim();
}

// Whitespace-insensitive comparison; Chinese source has no meaningful spaces
// and MathLive is free to add thin spaces around operators.
function compact(value) {
  return String(value).replace(/\s+/g, '');
}

function captionsIn(page) {
  return page.evaluate(() => [...document.querySelectorAll('.ProseMirror figcaption')].map((caption, index) => {
    const text = caption.querySelector('.document-caption-text');
    const range = document.createRange();
    if (text) range.selectNodeContents(text);
    const rects = text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : [];
    const tops = [];
    for (const rect of [...rects].map(rect => rect.top).sort((a, b) => a - b)) {
      if (!tops.length || rect - tops[tops.length - 1] > 10) tops.push(rect);
    }
    const block = caption.getBoundingClientRect();
    const computed = getComputedStyle(caption);
    const figure = caption.parentElement;
    const image = figure?.querySelector('img') ?? null;
    const label = caption.querySelector('.document-caption-label');
    const clone = text ? text.cloneNode(true) : caption.cloneNode(true);
    for (const field of clone.querySelectorAll('math-field')) field.remove();
    return {
      index,
      hidden: caption.hasAttribute('hidden') || block.width === 0,
      style: caption.getAttribute('data-caption-style'),
      numbered: caption.getAttribute('data-caption-numbered'),
      value: label?.getAttribute('data-caption-value') ?? null,
      labelTop: label?.getBoundingClientRect().top,
      plain: clone.textContent,
      math: [...caption.querySelectorAll('math-field')].map(field => String(field.getValue?.() ?? '')),
      lines: tops.length,
      tops,
      block: { left: block.left, top: block.top, right: block.right, bottom: block.bottom, width: block.width, height: block.height },
      margins: { top: parseFloat(computed.marginTop), bottom: parseFloat(computed.marginBottom) },
      image: image ? { top: image.getBoundingClientRect().top, width: image.getBoundingClientRect().width, follows: Boolean(caption.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING) } : null,
      lineRects: rects.map(rect => ({ left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right) })),
    };
  }));
}

function checkCaption(name, entry, actual) {
  const label = `${name} caption ${actual.index}`;
  assert.ok(actual, `${label} missing from the rendered document`);
  if (!entry.empty) {
    assert.equal(actual.hidden, false, `${label} is hidden; the figure lost its caption (expected ${JSON.stringify(entry.caption.slice(0, 40))})`);
  }
  if (actual.hidden) return actual;

  if (entry.empty) {
    assert.equal(compact(actual.plain), '', `${label} should keep an empty caption, got ${JSON.stringify(actual.plain)}`);
  } else {
    assert.equal(compact(actual.plain), compact(plainOf(entry.caption)), `${label} visible text differs: ${JSON.stringify(actual.plain)}`);
  }
  assert.equal(actual.plain.includes('\\'), false, `${label} still shows raw TeX: ${JSON.stringify(actual.plain.slice(0, 80))}`);
  const dollars = (actual.plain.match(/\$/g) ?? []).length;
  assert.equal(dollars, entry.dollars ?? 0, `${label} shows ${dollars} raw dollar sign(s)`);

  const canonicalMath = value => compact(value).replace(/\{([^{}])\}/g, '$1');
  assert.equal(actual.math.length, entry.math.length, `${label} renders ${actual.math.length} math fields, expected ${entry.math.length} (${entry.math.join(' | ')})`);
  entry.math.forEach((formula, position) => {
    assert.equal(canonicalMath(actual.math[position]), canonicalMath(formula), `${label} math ${position + 1} is ${JSON.stringify(actual.math[position])}, expected ${JSON.stringify(formula)}`);
  });

  if (entry.explicit) assert.ok(actual.lines >= 2, `${label} explicit \\\\ does not produce two lines (${actual.lines})`);
  if (entry.soft) assert.equal(actual.lines, 1, `${label} source soft newline forced ${actual.lines} lines`);
  if (entry.long) assert.ok(actual.lines >= 2, `${label} long caption stays on one line`);
  if (entry === RASTER[0]) assert.ok(Math.abs(actual.labelTop - actual.tops[0]) < 10,
    'The figure number must share the first line with the caption');
  if (entry.starred) assert.equal(actual.numbered, 'false', `${label} starred caption is numbered`);
  if (!entry.empty && actual.style) {
    assert.equal(actual.style, actual.lines > 1 ? 'multi' : 'single', `${label} style ${actual.style} disagrees with ${actual.lines} rendered line(s)`);
  }
  // Automatic wrapping uses a full-width inline line box: every continuation
  // line must return to the caption container edge, not the first-line text
  // column. Explicit `\\`/`\newline` keeps its own LaTeX line semantics.
  if (!entry.empty && !entry.explicit && actual.lines > 1) {
    // Group inline rects (MathLive fields split a line into several rects) by
    // line, then compare the line's left edge with the caption container.
    const rows = [];
    for (const rect of [...actual.lineRects].sort((a, b) => a.top - b.top || a.left - b.left)) {
      const row = rows.find(candidate => Math.abs(candidate.top - rect.top) <= 10);
      if (row) row.rects.push(rect);
      else rows.push({ top: rect.top, rects: [rect] });
    }
    const firstLeft = Math.min(...rows[0].rects.map(rect => rect.left));
    rows.slice(1).forEach((row, lineIndex) => {
      const left = Math.min(...row.rects.map(rect => rect.left));
      assert.ok(Math.abs(left - actual.block.left) <= 1, `${label} continuation line ${lineIndex + 2} starts at ${left.toFixed(1)}, container left is ${actual.block.left.toFixed(1)} (first line text column ${firstLeft.toFixed(1)})`);
      assert.ok(Math.abs(left - firstLeft) > 1, `${label} continuation line ${lineIndex + 2} still starts at the first-line text column ${firstLeft.toFixed(1)}`);
    });
  }
  if (entry.numbered !== false && !entry.starred && !entry.child && !entry.empty) assert.ok(actual.value, `${label} is numbered but has no caption value`);
  if (entry.above) {
    assert.ok(actual.image?.follows, `${label} caption should precede the image`);
    if (actual.image.width > 0) assert.ok(actual.block.bottom <= actual.image.top + 1, `${label} caption is not above the image`);
  }
  if (!entry.above && actual.image && !entry.child) {
    assert.equal(actual.image.follows, false, `${label} caption should follow the image`);
  }
  // The caption package keeps the 10pt skip between a caption and its body in
  // either position: a top caption carries it below, a bottom caption above.
  if (!entry.group && !entry.empty) {
    const pt = px => Math.round(px * 72 / 96 * 10) / 10;
    const expected = entry.above ? { top: 0, bottom: 10 } : { top: 10, bottom: 0 };
    assert.equal(pt(actual.margins.top), expected.top, `${label} margin-top ${pt(actual.margins.top)}pt, expected ${expected.top}pt`);
    assert.equal(pt(actual.margins.bottom), expected.bottom, `${label} margin-bottom ${pt(actual.margins.bottom)}pt, expected ${expected.bottom}pt`);
  }
  return actual;
}

async function runFixture(page, name, entries) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: `${name}.tex`, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`)),
  });
  await page.waitForFunction(count => document.querySelectorAll('.ProseMirror figcaption').length >= count, entries.length, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const captions = await captionsIn(page);
  assert.equal(captions.length, entries.length, `${name} has ${captions.length} captions, expected ${entries.length}`);
  const failures = [];
  captions.forEach((actual, index) => {
    try {
      const measured = checkCaption(name, entries[index], actual);
      console.log(`[caption] ${name} ${index} lines=${measured?.lines ?? 0} style=${measured?.style} math=${measured?.math.length ?? 0} blockLeft=${measured?.block.left?.toFixed(1)} rects=${JSON.stringify(measured?.lineRects ?? [])} plain=${JSON.stringify((measured?.plain ?? '').slice(0, 50))}`);
    } catch (error) {
      failures.push(error.message);
    }
  });
  for (const failure of failures) console.log(`FAIL ${failure}`);
  if (failures.length) throw new Error(failures.join('; '));
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    for (const [name, entries] of [['pr56-caption-raster-math', RASTER], ['pr56-caption-tikz-multiline', TIKZ], ['pr56-caption-forms', FORMS]]) {
      try {
        await runFixture(page, name, entries);
        console.log(`ok   ${name}`);
      } catch (error) {
        failures.push(`${name}: ${error.message}`);
        console.log(`FAIL ${name}: ${error.message}`);
      } finally {
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} caption failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 captions');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
