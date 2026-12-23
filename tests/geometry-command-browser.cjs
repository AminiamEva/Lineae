// A runtime \geometry{...} command must drive the page metrics, and text
// directly before an environment must still import the environment.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const source = String.raw`\documentclass{article}
\usepackage{geometry}
\geometry{a4paper, left=1.2cm, right=1.2cm, top=1.2cm, bottom=1.8cm}
\begin{document}
Text before
\begin{itemize}
\item One
\item Two
\end{itemize}
After
\end{document}
`;

const orderedGeometry=String.raw`\documentclass{article}
\usepackage[letterpaper,top=0.7in,bottom=0.9in,left=0.7in,right=0.7in]{geometry}
\geometry{margin=0.5in}
\begin{document}
\noindent First reference line.\par
\noindent Second reference line.
\end{document}
`;

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'geometry-command.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(() => document.querySelector('.ProseMirror'), { timeout: 30000 });
    await page.waitForTimeout(1000);
    const result = await page.evaluate(() => {
      const pageElement = document.querySelector('.document-page');
      const style = getComputedStyle(pageElement);
      const items = [...document.querySelectorAll('.ProseMirror ul li')].map(item => item.textContent.trim());
      return {
        width: style.getPropertyValue('--page-width').trim(),
        height: style.getPropertyValue('--page-height').trim(),
        top: style.getPropertyValue('--page-margin-top').trim(),
        right: style.getPropertyValue('--page-margin-right').trim(),
        bottom: style.getPropertyValue('--page-margin-bottom').trim(),
        left: style.getPropertyValue('--page-margin-left').trim(),
        items,
        rawHasItemize: [...document.querySelectorAll('.ProseMirror pre[data-raw]')].some(pre => pre.textContent.includes('\\begin{itemize}')),
        paragraphs: [...document.querySelectorAll('.ProseMirror > p')].map(paragraph => paragraph.textContent.trim()),
      };
    });
    const cssPx=value=>{const match=/^([\d.]+)(px|mm|cm|in|pt)$/.exec(value);if(!match)return NaN;
      return Number(match[1])*{px:1,mm:96/25.4,cm:96/2.54,in:96,pt:96/72.27}[match[2]];};
    const near=(actual,expected,label)=>assert.ok(Math.abs(cssPx(actual)-expected)<.02,`${label}: ${actual} != ${expected}px`);
    near(result.width,210*96/25.4,'a4page width');
    near(result.height,297*96/25.4,'a4paper height');
    near(result.top,1.2*96/2.54,'a4 top margin');
    near(result.right,1.2*96/2.54,'a4 right margin');
    near(result.bottom,1.8*96/2.54,'a4 bottom margin');
    near(result.left,1.2*96/2.54,'a4 left margin');
    assert.deepEqual(result.items, ['One', 'Two'], 'list without a preceding blank line imports');
    assert.equal(result.rawHasItemize, false, 'no raw fallback for the list');
    assert.deepEqual(result.paragraphs.slice(0, 3), ['Text before', 'After'], 'surrounding paragraphs are preserved');
    await chooseEngine(page,'lualatex');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.dataset.paragraphProfile==='lualatex');
    await page.locator('#file').setInputFiles({name:'ordered-geometry.tex',mimeType:'text/plain',buffer:Buffer.from(orderedGeometry)});
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='ordered-geometry.tex');
    const ordered=await page.evaluate(()=>{
      const style=getComputedStyle(document.querySelector('.document-page'));
      return Object.fromEntries(['top','right','bottom','left'].map(side=>{
        const control=document.querySelector('input[aria-label="'+side[0].toUpperCase()+side.slice(1)+' margin"]');
        return [side,{value:control.value,rendered:style.getPropertyValue('--page-margin-'+side).trim()}];
      }));
    });
    for(const [side,actual] of Object.entries(ordered)){
      assert.equal(actual.value,'0.5in','LuaLaTeX reads the last geometry declaration for '+side);
      near(actual.rendered,48,'LuaLaTeX paper follows the geometry margin for '+side);
    }
    const withRegisters=orderedGeometry.replace('\\begin{document}',
      '\\setlength{\\headheight}{2.2cm}\n\\addtolength\\textheight{-1.62cm}\n\\begin{document}');
    const measureBody=async(name,tex)=>{
      await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(tex)});
      await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name,name);
      await page.evaluate(()=>document.fonts.ready);
      return page.locator('.ProseMirror p').first().evaluate(node=>{
        const sheet=document.querySelector('.document-sheet').getBoundingClientRect();
        return node.getBoundingClientRect().top-sheet.top;
      });
    };
    for(const engine of ['xelatex','lualatex']){
      await chooseEngine(page,engine);
      await page.waitForFunction(engine=>document.querySelector('.ProseMirror')?.dataset.paragraphProfile===engine,engine);
      const stock=await measureBody('geometry-stock.tex',orderedGeometry);
      const adjusted=await measureBody('geometry-registers.tex',withRegisters);
      assert.ok(Math.abs(adjusted-stock-50.407*96/72)<.2,
        engine+' positions the first body line using the final geometry registers');
    }
    const koma=String.raw`\documentclass{scrartcl}
\begin{document}
\noindent Reference paragraph.
\end{document}
`;
    await measureBody('koma-paper.tex',koma);
    for(const engine of ['xelatex','lualatex']){
      await chooseEngine(page,engine);
      await page.waitForFunction(engine=>document.querySelector('.ProseMirror')?.dataset.paragraphProfile===engine,engine);
      const measured=await page.evaluate(()=>{
        const sheet=document.querySelector('.document-sheet').getBoundingClientRect();
        const paragraph=document.querySelector('.ProseMirror > p');
        return {width:sheet.width,height:sheet.height,left:paragraph.getBoundingClientRect().left-sheet.left,
          paper:document.querySelector('select[aria-label="Paper"]').value};
      });
      assert.equal(measured.paper,'a4',engine+' KOMA paper control');
      assert.ok(Math.abs(measured.width-595.276*96/72)<.1,engine+' KOMA physical paper width');
      assert.ok(Math.abs(measured.height-841.89*96/72)<.1,engine+' KOMA physical paper height');
      assert.ok(Math.abs(measured.left-89.291*96/72)<.1,engine+' KOMA first-page text origin');
    }
    assert.deepEqual(errors, []);
    console.log('PASS runtime geometry command and blank-line-free environments');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
