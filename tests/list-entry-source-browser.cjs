const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createXeReferenceServer, openEngineReference } = require('./xe-reference-page.cjs');
const server = createXeReferenceServer();
const tex = String.raw;
const cases = [
  ['article', tex`\newcommand{\unused}{\renewcommand{\contentsname}{Wrong}}
    \iffalse\renewcommand{\contentsname}{Wrong}\fi`, tex`\tableofcontents
    \newcommand{\ignored}{\addcontentsline{toc}{section}{Bad}}
    \iffalse\addcontentsline{toc}{section}{Bad}\fi
    \addcontentsline% comment
      {toc}{section}{Hello \& World}
    \addcontentsline{toc}{section}{A% }
    B}
    \section[Short% ok
    Title]{Body}
    \section{A\%B}`, 'Contents', ['Hello & World','AB','ShortTitle','A%B']],
  ['article', tex`\renewcommand{\listtablename}{My \& Yours}`, tex`\listoftables
    \begin{table}\begin{tabular}{cc}A&B\\\end{tabular}\caption[Alpha% comment
    Bravo\_C]{Long}\end{table}`, 'My & Yours', ['AlphaBravo_C']],
  ['book', '', tex`\tableofcontents
    \frontmatter\chapter{Prologue}\mainmatter\chapter{Body}`, 'Contents', ['Prologue','Body']],
];

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1440,height:7000}});
    await openEngineReference(page, 'http://127.0.0.1:' + server.address().port, 'xelatex');
    for (const [index,[cls,preamble,body,title,entries]] of cases.entries()) {
      const marker = 'Sentinel' + index;
      const source = ['\\documentclass{'+cls+'}',preamble,'\\begin{document}',body,marker,'\\end{document}'].join('\n');
      await page.locator('#file').setInputFiles({name:'list.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await page.waitForFunction(text => document.querySelector('.ProseMirror').textContent.includes(text), marker);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      assert.equal(await page.locator('.toc-title').textContent(), title);
      assert.deepEqual(await page.locator('.toc-entry-text').allTextContents(), entries);
      if (cls === 'book') {
        assert.deepEqual(await page.locator('.toc-page').allTextContents(), ['i','1']);
        assert.deepEqual(await page.locator('.document-page-number').allTextContents(), ['1','2','i','ii','1']);
      }
    }
    console.log('PASS list source, title, table caption and frontmatter page numbering');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
