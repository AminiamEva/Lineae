// report/book classes print the standard thebibliography with \chapter*, so it
// must clear to a new sheet like XeLaTeX. This source compiles to 6 sheets with
// the reference list on sheet 6 (XeLaTeX 2025, TeX Live frozen reference).
const fs=require('node:fs');
const {openEngineReference,openXeReference, createXeReferenceServer} = require('./xe-reference-page.cjs');
const {openFileRibbon,revealToolbar} = require('./workspace-ui-helpers.cjs');
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

const source = String.raw`\documentclass[12pt]{report}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{wrapfig}
\title{Report Title}
\author{Author Name}
\date{\today}
\begin{document}
\maketitle
\begin{abstract}
The abstract of the report goes here.
\end{abstract}
\tableofcontents
\chapter{Introduction}
\section{Background}
Body text with inline math $e^{i\pi}+1=0$.
\chapter{Methods}
\section{Setup}
A short paragraph before the reference list.
\begin{thebibliography}{9}
\bibitem{ref1} A. Author, \emph{Title}, Journal, Year.
\end{thebibliography}
\end{document}
`;
const expectedPages = 6;
const expectedBibliographyPage = 6;
const expectedMethodsPage = 5;

async function pageIndex(page, selector, text = '') {
  return page.evaluate(({selector, text}) => {
    const page = document.querySelector('.document-page');
    const sheets = [...document.querySelectorAll('.document-sheet,.document-sheet-placeholder')];
    const element = [...document.querySelectorAll(selector)].find(node => !text || node.textContent.includes(text));
    if (!element || sheets.length < 2) return null;
    const zoom = page.getBoundingClientRect().width / parseFloat(getComputedStyle(page).width);
    const first = sheets[0].getBoundingClientRect();
    const pitch = sheets[1].getBoundingClientRect().top - first.top;
    if (!(pitch > 0)) return null;
    return Math.max(1, Math.floor((element.getBoundingClientRect().top - first.top) / pitch + 1e-6) + 1);
  }, {selector, text});
}

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({viewport: {width: 1450, height: 1050}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await revealToolbar(page);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'report.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.waitForFunction(() =>
      document.fonts.status === 'loaded' &&
      document.querySelector('.toc-block') &&
      document.querySelector('[data-latex-environment="thebibliography"]') &&
      document.querySelector('h1[data-heading-command="chapter"]'), null, {timeout: 20000});
    await page.waitForTimeout(800);
    const sheets = await page.locator('.document-sheet,.document-sheet-placeholder').count();
    const bibliography = await pageIndex(page, '[data-latex-environment="thebibliography"]');
    const methods = await pageIndex(page, 'h1[data-heading-command="chapter"]', 'Methods');
    console.log(`REPORT-PAGINATION sheets=${sheets} bibliography=${bibliography} methods=${methods}`);
    assert.equal(sheets, expectedPages, 'the report paginates to the XeLaTeX sheet count');
    assert.equal(methods, expectedMethodsPage, 'chapter 2 starts on sheet 5');
    assert.equal(bibliography, expectedBibliographyPage, 'thebibliography clears to a new sheet');
    assert.deepEqual(errors, []);
    console.log('PASS report thebibliography starts on its own sheet');
    for(const engine of ['xelatex','lualatex'])await checkChineseArticle(browser,'http://127.0.0.1:'+server.address().port,engine);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

async function checkChineseArticle(browser,url,engine){
  const page=await browser.newPage({viewport:{width:1350,height:920},locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await openEngineReference(page,url,engine,{waitUntil:'networkidle'});
  await openFileRibbon(page);
  // Adjacent movable floats, with another image inside the booktabs table.
  const main=fs.readFileSync('apps/web/templates/projects/academic-paper-zh/main.tex','utf8')
    .replaceAll('\r\n','\n')
    .replace('\\begin{table}',String.raw`\begin{figure}[htbp]
\centering
\includegraphics[width=0.32\linewidth]{optic.jpg}
\caption{图像去噪后的干涉条纹}\label{fig:optic}
\end{figure}

\begin{table}`)
    .replace('\\bottomrule',String.raw`对照样本 & \includegraphics[width=18mm]{optic.jpg} & 0.902 & 1.67 \\
    \bottomrule`)
    .replace(/\\bibliographystyle[\s\S]*?(?=\\end\{document\})/,String.raw`\begin{thebibliography}{99}
\bibitem{elad2010sparse} Michael Elad. \emph{Sparse and Redundant Representations}. Springer, 2010.
\bibitem[2]{donoho2006compressed} D. Donoho. Compressed sensing. IEEE, 2006.
\end{thebibliography}

`);
  const image=fs.readFileSync('tests/fixtures/optics-report/imgs/1-1-i-re.jpg').toString('base64');
  await page.evaluate(async([tex,image])=>{
    const folder=await navigator.storage.getDirectory();
    window.showDirectoryPicker=async()=>folder;
    for(const [name,data] of [['main.tex',tex],['optic.jpg',Uint8Array.from(atob(image),c=>c.charCodeAt(0))]]){
      const handle=await folder.getFileHandle(name,{create:true});
      const stream=await handle.createWritable();
      await stream.write(data);
      await stream.close();
    }
  },[main,image]);
  await page.locator('#project-open').click();
  await page.waitForFunction(()=>document.fonts.status==='loaded'&&
    document.querySelector('.document-page[data-float-convergence=stable]')&&
    document.querySelector('.ProseMirror figure img')?.naturalWidth&&
    document.querySelector('.ProseMirror td img')?.naturalWidth&&
    document.querySelector('.space-overlay circle'));
  const table=page.locator('.ProseMirror table');
  assert.equal(await table.count(),1);
  assert.equal(await page.locator('.ProseMirror img').count(),2);
  const cell=await table.locator('tr:last-child').evaluate(row=>{
    const image=row.querySelector('img').getBoundingClientRect();
    const label=row.querySelector('p').getBoundingClientRect();
    return {width:image.width,offset:image.bottom-label.top,line:label.height};
  });
  assert.ok(Math.abs(cell.width-18*96/25.4)<1&&cell.offset>0&&cell.offset<cell.line,JSON.stringify(cell));
  const list=page.locator('ol[data-latex-environment=thebibliography]');
  assert.equal(await list.evaluate(el=>getComputedStyle(el,'::before').content),'"参考文献"');
  assert.equal(await list.locator('.tex-item-label').innerText(),'[2]');
  const figure=await pageIndex(page,'.ProseMirror > figure');
  const grid=await pageIndex(page,'.ProseMirror table');
  assert.equal(figure,2);
  // Xe breaks the final lemma across two lines. LuaTeX-ja keeps it
  // together, leaving room for the table but not the following paragraph.
  const lemma=page.locator('.ProseMirror [data-theorem] > p').filter({hasText:'在迭代中保持不变'}).first();
  const layout=await lemma.evaluate(p=>{
    const rect=node=>node.getBoundingClientRect();
    const figure=document.querySelector('.ProseMirror figure');
    return {breaks:p.querySelectorAll('.tex-paragraph-break').length,
      indent:rect(p).left-rect(p.parentElement).left,headSpace:getComputedStyle(p).marginInlineStart,
      font:getComputedStyle(p).fontSize,math:rect(p.querySelector('.math-inline')).width,
      end:rect(p).right-rect(p.parentElement).right,figureHeight:rect(figure).height,
      tableHeight:rect(document.querySelector('.ProseMirror table')).height};
  });
  const geometry=JSON.stringify({engine,grid,...layout});
  assert.equal(layout.breaks,engine==='xelatex'?1:0,geometry);
  assert.equal(grid,engine==='xelatex'?3:2,geometry);
  assert.equal(await lemma.locator('.ref-node').first().evaluate(el=>getComputedStyle(el).fontStyle),'normal');
  if(engine==='lualatex')assert.equal(await pageIndex(page,'.ProseMirror p','相对于中值滤波'),3);
  if(engine==='xelatex')assert.equal(await pageIndex(page,'.ProseMirror p','相对于中值滤波'),2);
  assert.equal(await pageIndex(page,'ol[data-bibliography-title]'),3);
  assert.ok(await list.evaluate(el=>el.getBoundingClientRect().top>
    document.querySelector('.ProseMirror table').getBoundingClientRect().bottom),
    'the title must clear the table even when it floats to the bibliography page');
  const source=page.locator('[data-source-mode=source]'),body=page.locator('[data-source-mode=body]');
  const read=()=>page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  await page.locator('.ProseMirror').first().focus();
  const marks=await page.evaluateHandle(()=>[...document.querySelectorAll('.space-overlay circle')]);
  await source.click();
  assert.equal(await read(),main);
  await body.click();
  assert.ok(await marks.evaluate(async nodes=>{
    for(let i=0;i<4;i++){
      await new Promise(requestAnimationFrame);
      if(!nodes.length||!nodes.every(node=>node.isConnected))return false;
    }
    return true;
  }),'unchanged Source round trip retains existing ink');
  await page.locator('[data-group=modules]').click();
  await page.locator('[aria-controls=bibliography-manager]').first().click();
  const dialog=page.locator('#bibliography-manager');
  await dialog.getByRole('textbox',{name:'Entry text'}).fill('Revised {TeX} 文献');
  await dialog.getByRole('button',{name:'Save reference'}).click();
  await dialog.getByRole('button',{name:/Revised/}).waitFor();
  await page.keyboard.press('Escape');
  await source.click();
  assert.equal(await read(),main.replace(/Michael Elad\..*2010\./,'Revised {TeX} 文献'));
  await body.click();
  await page.locator('.ProseMirror').first().focus();
  await page.keyboard.press('ControlOrMeta+z');
  await source.click();
  assert.equal(await read(),main);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS '+engine+' ctexart mixed floats, embedded bibliography and unchanged Source return');
}
