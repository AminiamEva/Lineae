const {openXeReference}=require('./xe-reference-page.cjs');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});
const pageSource = (title, date, documentClass = '\\documentclass{article}') => `${documentClass}\n\\title{${title}}\n\\author{Author}\n${date === null ? '' : '\\date{' + date + '}\n'}\\begin{document}\n\\maketitle\n\nBody.\n\n\\end{document}\n`;

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale:'en-US', timezoneId:'Asia/Shanghai' });
    await page.clock.setFixedTime(new Date('2026-12-09T16:30:00Z'));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page,'http://127.0.0.1:' + server.address().port);
    await page.waitForTimeout(600);
    const date = page.locator('#document-meta .doc-date');
    const dateInput=page.locator('.editor-dialog input');
    const marks=page.locator('.rb-marks');
    const dateMark=()=>date.evaluate(el=>getComputedStyle(el,'::after').content);
    const showMarks=async show=>{
      if((await marks.getAttribute('aria-pressed')==='true')!==show)await marks.click();
    };
    const checkSelected=async value=>{
      await dateInput.waitFor();
      assert.equal(await dateInput.inputValue(),value);
      assert.deepEqual(await dateInput.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),
        [true,0,value.length]);
    };
    const openDateCommand=async()=>{
      await page.locator('.ProseMirror p').first().click();
      await page.keyboard.type('\\');
      const menu=page.locator('.command-menu input');
      await menu.fill('date');
      await menu.press('Enter');
    };
    const load = async (name, title, value, documentClass) => {
      await page.locator('input[type=file]').setInputFiles({ name: name + '.tex', mimeType: 'text/plain', buffer: Buffer.from(pageSource(title, value, documentClass)) });
      await page.waitForFunction(expected => document.querySelector('#document-meta .doc-title')?.textContent === expected, title);
      await page.waitForTimeout(300);
      return { text: (await date.textContent()).trim(), visible: await date.isVisible(),
        fontSize: await date.evaluate(element => parseFloat(getComputedStyle(element).fontSize)),
        boxes: await page.locator('#document-meta > *').evaluateAll(elements=>elements.map(element=>{
          const box=element.getBoundingClientRect();
          const style=getComputedStyle(element);
          const line=document.createElement('span'),baseline=document.createElement('i');
          line.style.cssText='position:fixed;visibility:hidden;white-space:pre;top:0;left:0;';
          for(const key of ['fontFamily','fontStyle','fontSize','fontWeight','lineHeight'])line.style[key]=style[key];
          baseline.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
          line.append(document.createTextNode(element.textContent.slice(0,64)),baseline);
          document.body.append(line);
          const ascent=baseline.getBoundingClientRect().top-line.getBoundingClientRect().top;
          line.remove();
          return {top:box.top,bottom:box.bottom,baseline:box.top+ascent};
        })) };
    };
    const assertFontSize = (actual, expected, label) => {
      assert.ok(Math.abs(actual - expected) < 0.02, `${label}: expected ${expected}px, received ${actual}px`);
    };

    const today = await load('today', 'Today', '\\today');
    assert.equal(today.visible, true, '\\today date is displayed');
    assert.equal(today.text,'December 10, 2026','\\today is resolved using the local day');
    await showMarks(true);
    assert.match(await dateMark(),/today ¶/);
    await showMarks(false);
    assert.equal(await dateMark(),'none');
    await showMarks(true);
    await page.emulateMedia({media:'print'});
    assert.equal(await dateMark(),'none');
    await page.emulateMedia({media:'screen'});
    await date.click();
    await checkSelected('\\today');
    await dateInput.press('Escape');
    assert.equal(await date.textContent(),today.text);

    const literal = await load('literal', 'Literal', '2026.11.22');
    assert.equal(literal.visible, true, 'literal date is displayed');
    assert.equal(literal.text, '2026.11.22', 'literal date is preserved');
    assertFontSize(literal.fontSize, 12 * 96 / 72.27, '10pt article date uses 12 TeX points');
    const [literalTitle,literalAuthor,literalDate]=literal.boxes;
    const texPx=96/72.27;
    assert.ok(Math.abs((literalAuthor.baseline-literalTitle.baseline)/texPx-29)<.05,
      '\@maketitle title-to-author baseline glue is 1.5em plus the 14pt baselineskip: '+JSON.stringify(literal.boxes));
    assert.ok(Math.abs((literalDate.baseline-literalAuthor.baseline)/texPx-23.18)<.2,
      '\@maketitle author-to-date baseline glue is 1em plus lineskip and the date height: '+JSON.stringify(literal.boxes));
    assert.equal(await dateMark(),'"¶"');
    await date.click();
    await checkSelected('2026.11.22');
    await page.keyboard.type('2026.12.11');
    await dateInput.press('Enter');
    assert.equal(await date.textContent(),'2026.12.11');
    await page.locator('[data-source-mode=source]').click();
    assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n'),
      pageSource('Literal','2026.12.11'));
    await page.locator('[data-source-mode=body]').click();

    const expression = await load('expression', 'Expression', '$2+2$');
    assert.equal(expression.text,'$2+2$');
    await date.click();
    await checkSelected('$2+2$');
    await dateInput.press('Enter');
    await page.locator('[data-source-mode=source]').click();
    assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n'),
      pageSource('Expression','$2+2$'));
    await page.locator('[data-source-mode=body]').click();

    for (const [label, documentClass, expected] of [
      ['11pt article', '\\documentclass[11pt]{article}', 12 * 96 / 72.27],
      ['12pt article', '\\documentclass[12pt]{article}', 14.4 * 96 / 72.27],
      ['default ctexart', '\\documentclass[fontset=fandol]{ctexart}', 16],
      ['ctexart zihao=-4', '\\documentclass[fontset=fandol,zihao=-4]{ctexart}', 20],
    ]) {
      const sized = await load('size', label, '2026.11.22', documentClass);
      assertFontSize(sized.fontSize, expected, label);
    }

    const automatic = await load('automatic', 'Automatic', null);
    assert.equal(automatic.visible, true, 'a title without \\date shows the default date');
    assert.ok(automatic.text.length > 0, 'default date is not empty');

    const suppressed = await load('suppressed', 'Suppressed', '');
    assert.equal(suppressed.visible, false, '\\date{} suppresses the date');
    await openDateCommand();
    await checkSelected('\\today');
    await dateInput.press('Enter');
    assert.equal(await date.textContent(),today.text);
    assert.match(await dateMark(),/today ¶/);
    assert.ok(await page.locator('.ProseMirror').evaluate(el=>el.contains(document.activeElement)));
    await page.keyboard.type('abc def');
    await page.locator('[data-source-mode=source]').click();
    const dynamicSource=await page.locator('.cm-content').innerText();
    assert.match(dynamicSource,/\\date\{\\today\}/);
    assert.match(dynamicSource,/abc def/);
    await page.locator('[data-source-mode=body]').click();

    const fresh='\\documentclass{article}\n\\begin{document}\nBody.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({name:'untitled.tex',mimeType:'text/plain',buffer:Buffer.from(fresh)});
    await page.waitForFunction(()=>document.querySelector('#document-meta .doc-title')?.textContent==='');
    const title=page.locator('#document-meta .doc-title');
    await title.fill('Yield 50%');
    await title.press('Control+Shift+j');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').contains(document.activeElement));
    await page.locator('[data-source-mode=source]').click();
    const generated=await page.locator('.cm-content').innerText();
    assert.match(generated,/\\title\{Yield 50\\%\}/);
    assert.ok(generated.includes('\\date{}'));
    assert.equal(generated.match(/\\maketitle\b/g)?.length,1);

    assert.deepEqual(errors, []);
    console.log('PASS title date metadata');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
