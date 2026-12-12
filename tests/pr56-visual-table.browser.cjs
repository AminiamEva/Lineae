// Step 1 table truth. XeLaTeX coordinates come from expected/pr56-visual-table.json
// (pdftotext bboxes plus pdftocairo rule paths). The browser side measures each
// cell's first-line baseline with a zero-size inline-block probe instead of
// using the CJK ink box top, and records the line box, math field rects and row
// tops. A row whose cells disagree by more than 1px fails. Column centres,
// shrink-to-fit width and the math-bearing data-row pitch are also checked
// against XeLaTeX so MathLive cannot stretch the table or its array strut.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const { openXeReference } = require('./xe-reference-page.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const PDF_TO_CSS = 96 / 72;
const PT_PER_PX = 72 / 96;

function expected() {
  return JSON.parse(readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'expected', 'pr56-visual-table.json'), 'utf8'));
}

function describeExpected(data) {
  const rules = (data.rules?.[0] ?? []).map(rule => ({
    y: rule.y,
    yCss: Number((rule.y * PDF_TO_CSS).toFixed(2)),
    x: rule.x,
    xMax: rule.xMax,
    width: rule.width,
  }));
  return { rules, lines: data.pages[0].lines };
}

async function measure(page) {
  return page.evaluate(() => {
    const baselineOf = p => {
      if (!p) return null;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0;overflow:hidden;vertical-align:baseline';
      p.insertBefore(probe, p.firstChild);
      const bottom = probe.getBoundingClientRect().bottom;
      probe.remove();
      return bottom;
    };
    const rectOf = element => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { x: Number(rect.x.toFixed(2)), y: Number(rect.y.toFixed(2)), width: Number(rect.width.toFixed(2)), height: Number(rect.height.toFixed(2)) };
    };
    const sheet = document.querySelector('.document-sheet')?.getBoundingClientRect();
    const zoom = sheet ? sheet.width / (595.28 * 96 / 72) : 1;
    const pageRelative = top => sheet ? Number(((top - sheet.top) / zoom).toFixed(2)) : null;
    return [...document.querySelectorAll('.ProseMirror table')].map((table, index) => ({
      index,
      columns: table.dataset.columns ?? null,
      stretch: table.dataset.arrayStretch ?? null,
      trailingRule: table.dataset.trailingRule ?? null,
      rect: rectOf(table), pageWidth: Number((table.getBoundingClientRect().width / zoom).toFixed(2)), pageTop: pageRelative(table.getBoundingClientRect().top), pageBottom: pageRelative(table.getBoundingClientRect().bottom),
      rows: [...table.rows].map((row, rowIndex) => ({
        rowIndex,
        height: Number(row.getBoundingClientRect().height.toFixed(2)),
        top: Number(row.getBoundingClientRect().top.toFixed(2)),
        pageTop: pageRelative(row.getBoundingClientRect().top),
        pageBottom: pageRelative(row.getBoundingClientRect().bottom),
        cells: [...row.cells].map(cell => {
          const p = cell.querySelector('p');
          const style = p ? getComputedStyle(p) : null;
          const cellStyle = getComputedStyle(cell);
          const backgroundSize = cellStyle.backgroundSize.split(' ');
          const backgroundPosition = cellStyle.backgroundPosition.split(' ');
          return {
            tag: cell.tagName.toLowerCase(),
            text: cell.textContent.slice(0, 40),
            baseline: baselineOf(p),
            pageBaseline: baselineOf(p) == null ? null : pageRelative(baselineOf(p)),
            pRect: rectOf(p),
            breaks: cell.querySelectorAll('.tex-paragraph-break').length,
            ruleThickness: Number.parseFloat(backgroundSize[1]) / zoom,
            ruleOffset: Number.parseFloat(backgroundPosition[1]) / zoom,
            lineHeight: style ? Number.parseFloat(style.lineHeight) : null,
            align: style?.textAlign ?? null,
            paddingTop: Number.parseFloat(getComputedStyle(cell).paddingTop),
            paddingBottom: Number.parseFloat(getComputedStyle(cell).paddingBottom),
            strutTop: style ? Number.parseFloat(style.top) : null,
            fontSize: style ? Number.parseFloat(style.fontSize) : null,
            math: [...cell.querySelectorAll('math-field')].map(field => ({
              value: String(field.getValue?.() ?? ''),
              rect: rectOf(field),
              height: Number(field.getBoundingClientRect().height.toFixed(2)),
            })),
          };
        }),
      })),
    }));
  });
}

function rowSpread(row) {
  const baselines = row.cells.map(cell => cell.baseline).filter(value => value != null);
  return baselines.length > 1 ? Math.max(...baselines) - Math.min(...baselines) : 0;
}

function logTable(table, rules) {
  const pitch = [];
  for (let index = 1; index < table.rows.length; index++) {
    const previous = table.rows[index - 1];
    const current = table.rows[index];
    pitch.push(Number((current.top - previous.top).toFixed(3)));
  }
  const baselines = table.rows.map(row => row.cells.map(cell => cell.baseline == null ? null : Number(cell.baseline.toFixed(3))));
  console.log(`[table] ${table.index} stretch=${table.stretch} columns=${table.columns} width=${table.rect.width} pageTop=${table.pageTop} rows=${table.rows.length} rowHeights=${JSON.stringify(table.rows.map(row => row.height))} rowPitchPx=${JSON.stringify(pitch)} rowPitchPt=${JSON.stringify(pitch.map(value => Number((value * 72 / 96).toFixed(3))))}`);
  console.log(`[table] ${table.index} pageTops=${JSON.stringify(table.rows.map(row => row.pageTop))} pageBaselines=${JSON.stringify(table.rows.map(row => row.cells.map(cell => cell.pageBaseline)))} rowTops=${JSON.stringify(table.rows.map(row => row.top))} baselines=${JSON.stringify(baselines)} spreads=${JSON.stringify(table.rows.map(row => Number(rowSpread(row).toFixed(3))))}`);
  const math = table.rows.map(row => row.cells.map(cell => cell.math.map(field => field.value)));
  console.log(`[table] ${table.index} math=${JSON.stringify(math)} mathHeights=${JSON.stringify(table.rows.map(row => row.cells.map(cell => cell.math.map(field => field.height))))}`);
  if (rules) console.log(`[table] ${table.index} pdfRules=${JSON.stringify(rules)}`);
}

function checkTable(table, name, expectedMath) {
  const label = `${name} table ${table.index}`;
  const messages = [];
  table.rows.forEach(row => {
    const spread = rowSpread(row);
    if (spread > 1) messages.push(`${label} row ${row.rowIndex} first baselines differ by ${spread.toFixed(2)}px: ${JSON.stringify(row.cells.map(cell => ({ text: cell.text.slice(0, 16), baseline: cell.baseline == null ? null : Number(cell.baseline.toFixed(2)), math: cell.math.map(field => field.value) })))}`);
  });
  if (messages.length) throw new Error(messages.join('; '));
  const math = table.rows.flatMap(row => row.cells.flatMap(cell => cell.math.map(field => field.value)));
  assert.equal(math.length, expectedMath.length, `${label} renders ${math.length} math fields, expected ${expectedMath.length}`);
  expectedMath.forEach((formula, position) => {
    assert.equal(math[position].replace(/\s+/g, ''), formula.replace(/\s+/g, ''), `${label} math ${position + 1} is ${JSON.stringify(math[position])}`);
  });
  table.rows.forEach(row => row.cells.forEach(cell => {
    if (cell.math.length) assert.ok(cell.lineHeight > 0, `${label} row ${row.rowIndex} math cell has no line box`);
  }));
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1200 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'pr56-visual-table.tex',
      mimeType: 'text/plain',
      buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'pr56-visual-table.tex')),
    });
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror table').length === 5, null, { timeout: 30000 });
    await page.waitForTimeout(1600);
    const tables = await measure(page);
    const data = expected();
    const reference = describeExpected(data);
    assert.equal(tables.length, 5, `rendered ${tables.length} tables, expected 5`);
    assert.equal(reference.rules.length, 15, `expected 15 booktabs rules, got ${reference.rules.length}`);

    const names = ['fa', 'dvd', 'pump', 'control', 'control1.5'];
    const stretches = ['0.7', '1', '0.7', '1', '1.5'];
    const columns = ['lccc', 'cccccc', 'lrrrrrrrrrr', 'p{3.2cm}llp{3.2cm}', 'p{3.2cm}llp{3.2cm}'];
    const math = [['\\Omega', '\\Omega'], ['\\lambda', '|z^{*}|', '\\delta\\lambda_{\\mathrm{geo}}^{\\mathrm{2mm}}', '\\delta\\lambda_{\\mathrm{diff}}^{\\mathrm{2mm}}', '\\delta\\lambda_{\\mathrm{tot}}^{\\mathrm{2mm}}', '\\delta\\lambda_{\\mathrm{tot}}^{\\mathrm{7mm}}', '7.3', '17.3', '26.5'], ['t/\\mathrm{s}', 'p_1/\\mathrm{Pa}', 'p_2/\\mathrm{Pa}', 't/\\mathrm{s}', 'p_1/\\mathrm{Pa}', 'p_2/\\mathrm{Pa}'], ['x^2', 'y_1'], ['x^2', 'y_1']];
    tables.forEach((table, index) => {
      try {
        if (stretches[index] !== '1') assert.equal(table.stretch, stretches[index], `${names[index]} arraystretch is ${table.stretch}`);
        assert.equal(table.columns, columns[index], `${names[index]} columns are ${table.columns}`);
        assert.equal(table.trailingRule, 'bottomrule', `${names[index]} lost its trailing bottomrule`);
        checkTable(table, names[index], math[index]);
      } catch (error) {
        failures.push(error.message);
      }
      logTable(table, reference.rules);
    });

    // Step 5: compare booktabs rule centres in both coordinate systems. Rule
    // thickness is part of the TeX vertical list, so the same rule must apply
    // to td and th, and the array strut must scale with the actual arraystretch.
    const ruleGroups = [0, 1, 2, 3, 4].map(index => reference.rules.slice(index * 3, index * 3 + 3));
    try {
      const fano = tables[0];
      const expectedWidth = (ruleGroups[0][0].xMax - ruleGroups[0][0].x) * PDF_TO_CSS;
      assert.ok(Math.abs(fano.pageWidth - expectedWidth) <= 4, `fa table width is ${fano.pageWidth}px, XeLaTeX ${expectedWidth.toFixed(2)}px`);
      fano.rows.forEach(row => {
        assert.equal(row.cells[0].align, 'left', 'fa l column is not left aligned');
        row.cells.forEach(cell => assert.equal(cell.breaks, 0, `fa natural-width cell wrapped: ${cell.text}`));
        row.cells.slice(1).forEach(cell => assert.equal(cell.align, 'center', 'fa c column is not centered'));
      });
      for (let column = 1; column < 4; column++) {
        const centers = fano.rows.map(row => {
          const rect = row.cells[column].pRect;
          return rect.x + rect.width / 2;
        });
        assert.ok(Math.max(...centers) - Math.min(...centers) <= .1, `fa c column ${column} cell centers differ: ${JSON.stringify(centers)}`);
      }
      const actualPitch = fano.rows[2].cells[0].pageBaseline - fano.rows[1].cells[0].pageBaseline;
      const expectedPitch = (reference.lines[4].baseline - reference.lines[3].baseline) * PDF_TO_CSS;
      assert.ok(Math.abs(actualPitch - expectedPitch) <= 1, `fa data-row pitch is ${actualPitch.toFixed(2)}px, XeLaTeX ${expectedPitch.toFixed(2)}px`);
      console.log(`[table] 0 width=${fano.pageWidth}px (xelatex ${expectedWidth.toFixed(2)}px) dataRowPitch=${actualPitch.toFixed(2)}px (xelatex ${expectedPitch.toFixed(2)}px)`);
    } catch (error) { failures.push(error.message); }
    [0, 3, 4].forEach(index => {
      const table = tables[index];
      try {
        const tops = new Set(table.rows.flatMap(row => row.cells.map(cell => cell.strutTop)));
        assert.equal(tops.size, 1, `${names[index]} cells do not share one array strut: ${JSON.stringify([...tops])}`);
        assert.notEqual([...tops][0], 0, `${names[index]} has no strut offset (td/th rule missing)`);
        const topCell = table.rows[0].cells[0];
        const midCell = table.rows[1].cells[0];
        const topCentre = table.pageTop + topCell.ruleThickness / 2;
        const midCentre = table.rows[1].pageTop + midCell.ruleOffset + midCell.ruleThickness / 2;
        const actual = midCentre - topCentre;
        const wanted = (ruleGroups[index][1].y - ruleGroups[index][0].y) * PDF_TO_CSS;
        assert.ok(Math.abs(actual - wanted) <= .12, `${names[index]} toprule→midrule centres are ${actual.toFixed(3)}px, XeLaTeX ${wanted.toFixed(3)}px`);
        if (index === 0) {
          const lastRow = table.rows.at(-1);
          const bottomCell = lastRow.cells[0];
          assert.ok(bottomCell.paddingBottom > bottomCell.ruleThickness, 'fa bottomrule spacing is not part of the last row box');
          const bottomCentre = lastRow.pageBottom - bottomCell.ruleThickness / 2;
          const actualBottom = bottomCentre - midCentre;
          const wantedBottom = (ruleGroups[index][2].y - ruleGroups[index][1].y) * PDF_TO_CSS;
          assert.ok(Math.abs(actualBottom - wantedBottom) <= .5, `fa midrule→bottomrule centres are ${actualBottom.toFixed(3)}px, XeLaTeX ${wantedBottom.toFixed(3)}px`);
        }
        console.log(`[table] ${index} strut=${[...tops][0]}px headerRuleSpan=${actual.toFixed(3)}px (xelatex ${wanted.toFixed(3)}px)`);
      } catch (error) { failures.push(error.message); }
    });
    try {
      const actual = tables[2].rows[2].top - tables[2].rows[1].top;
      const wanted = (reference.lines[15].baseline - reference.lines[13].baseline) * PDF_TO_CSS;
      assert.ok(Math.abs(actual - wanted) <= 1, `pump data-row pitch is ${actual.toFixed(2)}px, XeLaTeX ${wanted.toFixed(2)}px`);
      console.log(`[table] 2 pumpDataRowPitch=${actual.toFixed(2)}px (xelatex ${wanted.toFixed(2)}px)`);
    } catch (error) { failures.push(error.message); }

    // The absolute strut / rule geometry is recorded, not enforced: Step 5
    // calibrates it against these XeLaTeX coordinates.
    console.log(`[table] pdfRulesCss=${JSON.stringify(reference.rules.map(rule => ({ y: rule.yCss, x: rule.x, xMax: rule.xMax, width: rule.width })))}`);
    const command=String.fromCharCode(92);
    const smallTable=(groups,caption)=>{
      const block=[
        '$t/'+command+'mathrm{s}$ & '+Array(10).fill('1200').join(' & '),
        '$p_1/'+command+'mathrm{Pa}$ & '+Array(10).fill('0.0048').join(' & '),
        '$p_2/'+command+'mathrm{Pa}$ & '+Array(10).fill('0.0048').join(' & '),
      ].map(row=>row+' '+command.repeat(2)).join('\n');
      return [
        command+'begin{table}[H]',command+'centering',command+'small',
        command+'renewcommand{'+command+'arraystretch}{0.7}',command+'caption{'+caption+'}',
        command+'begin{tabular}{lrrrrrrrrrr}',command+'toprule',
        Array(groups).fill(block).join('\n'+command+'midrule\n'),
        command+'bottomrule',command+'end{tabular}',command+'end{table}',
      ].join('\n');
    };
    const sizedSource=[
      command+'documentclass[12pt]{article}',command+'usepackage{geometry,caption,booktabs,float}',
      command+'usepackage[UTF8,fontset=fandol]{ctex}',command+'geometry{a4paper,margin=1.2cm}',
      command+'begin{document}', '表格前的普通段落。', '',
      smallTable(6,'第一组数据'), '', smallTable(2,'第二组数据'), '', '表格后的普通段落。',
      command+'end{document}',
    ].join('\n');
    await openXeReference(page,`http://127.0.0.1:${server.address().port}`);
    await page.locator('input[type=file]').first().setInputFiles({
      name:'sized-booktabs.tex',mimeType:'text/plain',buffer:Buffer.from(sizedSource),
    });
    const small=page.locator('.ProseMirror table[data-table-font-size=small]');
    await small.nth(1).waitFor();
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);});
    const sized=await small.evaluateAll(nodes=>nodes.map(node=>{
      const rect=node.getBoundingClientRect();
      const zoom=parseFloat(getComputedStyle(node.closest('.document-page')).zoom)||1;
      return {height:rect.height/zoom,width:rect.width/zoom,top:rect.top/zoom,bottom:rect.bottom/zoom,
        pitch:node.rows[1].getBoundingClientRect().height/zoom,font:parseFloat(getComputedStyle(node).fontSize)};
    }));
    const texToCss=96/72.27;
    for(const [index,table] of sized.entries()){
      assert.ok(Math.abs(table.font-10.95*texToCss)<.02,JSON.stringify(table));
      assert.ok(Math.abs(table.pitch-17.68004*.7*texToCss)<.05,JSON.stringify(table));
      assert.ok(Math.abs(table.height-[260.27032,87.63678][index]*texToCss)<.35,JSON.stringify(table));
      assert.ok(Math.abs(table.width-464.85739*texToCss)<.25,JSON.stringify(table));
    }
    assert.ok(Math.abs(sized[1].top-sized[0].bottom-76.845)<.5,JSON.stringify(sized));
    console.log('PASS XeLaTeX small booktabs font, dimensions and consecutive H spacing');
    // With this page goal XeLaTeX shrinks the [H] skips to retain the final
    // sentence on page 1. The uncompressed float boxes exceed the page goal.
    const fittedSource=sizedSource.replace(command+'geometry{a4paper,margin=1.2cm}',
      command+'geometry{a4paper,left=1.2cm,right=1.2cm,top=1.2cm,textheight=490pt}');
    await page.locator('input[type=file]').first().setInputFiles({
      name:'sized-booktabs-page-fit.tex',mimeType:'text/plain',buffer:Buffer.from(fittedSource),
    });
    await small.nth(1).waitFor();
    const fit=await page.locator('.document-page').evaluate(paper=>{
      const [first,second]=paper.querySelectorAll('table[data-table-font-size=small]');
      const paragraph=second.closest('.tableWrapper').nextElementSibling;
      const zoom=paper.getBoundingClientRect().width/parseFloat(getComputedStyle(paper).width);
      return {pages:Number(paper.dataset.pageCount),text:paragraph.textContent,
        gap:(second.getBoundingClientRect().top-first.getBoundingClientRect().bottom)/zoom};
    });
    assert.equal(fit.pages,1,JSON.stringify(fit));
    assert.equal(fit.text,'表格后的普通段落。');
    assert.ok(fit.gap<76.845,JSON.stringify(fit));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} table failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 table baselines');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
