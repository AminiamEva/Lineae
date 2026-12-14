const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const root = resolve('apps/web');
const server = createServer(async (req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html');const path=resolve(root,'.'+pathname);if(!path.startsWith(root+sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}});
(async()=>{await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({headless:true});try{const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});await page.waitForTimeout(700);const input=page.locator('input[type=file]');await input.setInputFiles({name:'math.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\nSelection $abc$\n\n\\end{document}\n')});await page.waitForFunction(()=>document.querySelector('math-field')?.value==='abc');const field=page.locator('math-field');await field.click();await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');await field.evaluate(el=>el.executeCommand('moveToMathfieldStart'));await page.keyboard.press('Shift+ArrowRight');await page.waitForTimeout(400);const bar=page.locator('.math-float-toolbar');assert.equal(await bar.isVisible(),true,'partial math selection opens toolbar');assert.equal(await bar.locator('.mft-swatch').count(),19,'19 xcolor base colors');assert.equal(await bar.locator('.mft-font').count()>0,true,'font choices visible');const orangeSwatch=bar.locator('.mft-swatch[data-color=orange]');const orange=await orangeSwatch.evaluate(el=>getComputedStyle(el).backgroundColor);await orangeSwatch.click();await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('textcolor'));const value=await field.evaluate(el=>el.value);assert.match(value.toLowerCase(),/\\textcolor\{#ff8000\}\{a\}/);const painted=await field.evaluate(el=>[...el.shadowRoot.querySelectorAll('.ML__mathit,.ML__mord,.ML__cmr,.ML__mathnormal')].map(e=>getComputedStyle(e).color));assert.ok(painted.includes(orange),`MathLive paints the swatch color ${orange}: ${painted}`);const box=await bar.boundingBox();assert.ok(box&&box.width>0,'toolbar has geometry');await field.evaluate(el=>{el.selection={ranges:[[0,0]],direction:'forward'};el.dispatchEvent(new Event('selection-change',{bubbles:true}));});await page.waitForTimeout(1300);assert.equal(await bar.isVisible(),false,'collapsed selection hides toolbar');
// Regression: MathLive selection offsets are model offsets, not raw string
// indices.  A command selection must not be sliced into \ma + thbb{...}.
await page.locator('input[type=file]').setInputFiles({name:'mathbb.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\nSelection $\\mathbb{sdf}$\n\n\\end{document}\n')});
await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('mathbb'));
const field2=page.locator('math-field');
await field2.click();await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointerdown',{pointerId:41,button:0})));
await field2.evaluate(el=>el.executeCommand('selectAll'));
await page.waitForTimeout(380);
assert.equal(await bar.isVisible(),false,'Selection toolbar must stay hidden while the pointer is held');
await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointerup',{pointerId:41})));
assert.equal(await bar.isVisible(),false);
await page.waitForTimeout(400);
await bar.locator('.mft-swatch[data-color=lime]').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('textcolor'));
assert.equal((await field2.evaluate(el=>el.value)).replace(/#[0-9a-f]{6}/gi,m=>m.toLowerCase()),'\\textcolor{#bfff00}{\\mathbb{sdf}}');
// U toggles off on the second click, and the clear button strips math fonts.
await field2.evaluate(el=>el.executeCommand('selectAll'));await page.waitForTimeout(400);
await bar.locator('.mft-underline').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value.startsWith('\\underline'));
assert.equal((await field2.evaluate(el=>el.value)).replace(/#[0-9a-f]{6}/gi,m=>m.toLowerCase()),'\\underline{\\textcolor{#bfff00}{\\mathbb{sdf}}}');
await field2.evaluate(el=>el.executeCommand('selectAll'));await page.waitForTimeout(400);
await bar.locator('.mft-underline').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value.replace(/#[0-9a-f]{6}/gi,m=>m.toLowerCase())==='\\textcolor{#bfff00}{\\mathbb{sdf}}');
await field2.evaluate(el=>el.executeCommand('selectAll'));await page.waitForTimeout(400);
await bar.locator('.mft-clear').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value.replace(/#[0-9a-f]{6}/gi,m=>m.toLowerCase())==='\\textcolor{#bfff00}{sdf}');
assert.equal((await field2.evaluate(el=>el.value)).replace(/#[0-9a-f]{6}/gi,m=>m.toLowerCase()),'\\textcolor{#bfff00}{sdf}');
// A matrix range must be colored per cell. Wrapping the selected getValue()
// text in one \textcolor corrupts the matrix because it drops & and \\.
await page.locator('input[type=file]').setInputFiles({name:'matrix.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\\[\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}\\]\n\n\\end{document}\n')});
await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('pmatrix'));
const matrix=page.locator('math-field');
await matrix.click();await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
await matrix.evaluate(el=>{el.selection={ranges:[[2,8]],direction:'forward'};el.dispatchEvent(new Event('selection-change',{bubbles:true}));});
await page.waitForTimeout(400);
assert.equal(await bar.isVisible(),true,'matrix cell range opens the toolbar');
await bar.locator('.mft-swatch[data-color=red]').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('textcolor'));
const matrixValue=await matrix.evaluate(el=>el.value);
assert.match(matrixValue.toLowerCase(),/a & \\textcolor\{#ff0000\}\{b\}/);
assert.match(matrixValue.toLowerCase(),/\\textcolor\{#ff0000\}\{c\} & \\textcolor\{#ff0000\}\{d\}/);
assert.equal((matrixValue.match(/&/g)||[]).length,2,'Matrix cells stay separated after coloring a range');
// Switching math fonts replaces the old font instead of stacking wrappers.
await page.locator('input[type=file]').setInputFiles({name:'fonts.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n$\\mathbf{x}$\n\n\\end{document}\n')});
await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\mathbf{x}');
const fontField=page.locator('math-field');
await fontField.click();await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
await fontField.evaluate(el=>el.executeCommand('selectAll'));
await page.waitForTimeout(400);
await bar.locator('.mft-font[title="\\\\mathbb"]').click();
await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\mathbb{x}');
assert.equal(await fontField.evaluate(el=>el.value),'\\mathbb{x}','Font change replaces the existing outer font');
assert.deepEqual(errors,[]);console.log('PASS partial math toolbar');}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
