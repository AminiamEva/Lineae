// report/book classes print the standard thebibliography with \chapter*, so it
// must clear to a new sheet like XeLaTeX. This source compiles to 6 sheets with
// the reference list on sheet 6 (XeLaTeX 2025, TeX Live frozen reference).
const {openXeReference, createXeReferenceServer} = require('./xe-reference-page.cjs');
const {revealToolbar} = require('./workspace-ui-helpers.cjs');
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
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
