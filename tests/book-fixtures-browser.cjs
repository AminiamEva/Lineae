const {openXeReference}=require('./xe-reference-page.cjs');
﻿const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{const pn=new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html');const p=resolve(root,'.'+pn);if(!p.startsWith(root+sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(p)]??'application/octet-stream');res.end(await readFile(p));}catch{res.writeHead(404).end();}});
(async()=>{await new Promise(d=>server.listen(0,'127.0.0.1',d));const browser=await chromium.launch({headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await openXeReference(page,`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});await page.waitForTimeout(700);
const load = async (name, source) => {
  await page.locator('input[type=file]').setInputFiles({
    name, mimeType:'text/plain', buffer:Buffer.from(source),
  });
  await page.waitForTimeout(1200);
};

await load('chinese-book.tex', String.raw`\documentclass[openany]{ctexbook}
\begin{document}
\frontmatter
\tableofcontents
\chapter*{序言}
\addcontentsline{toc}{chapter}{序言}
测试前置页码。
\mainmatter
\chapter{测试章}
测试正文页码。
\end{document}`);
assert.equal(await page.locator('.toc-title').textContent(),'目录');
assert.match(await page.locator('.toc-entry').filter({hasText:'序言'}).innerText(),/ii/);
assert.match(await page.locator('.toc-entry').filter({hasText:'测试章'}).innerText(),/1/);

await load('english-book.tex', String.raw`\documentclass[openany]{book}
\usepackage{lipsum}
\pagestyle{headings}
\begin{document}
\frontmatter
\tableofcontents
\chapter{Preface}
Front matter.
\mainmatter
\chapter{Chapter}
\lipsum[1-22]
\end{document}`);
assert.equal(await page.locator('.toc-title').textContent(),'Contents');
assert.ok(await page.locator('.lipsum-paragraph').count()>=20);
assert.ok(await page.locator('.ProseMirror [data-matter-start]').count()>=2);

await load('chinese-report.tex', String.raw`\documentclass{ctexrep}
\begin{document}
\tableofcontents
\chapter{测试章}
测试正文。
\end{document}`);
assert.equal(await page.locator('.toc-title').textContent(),'目录');
assert.equal(await page.locator('.ProseMirror h1').first().getAttribute('data-section-number'),'1');
assert.deepEqual(errors,[]);console.log('PASS book/report fixtures');}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
