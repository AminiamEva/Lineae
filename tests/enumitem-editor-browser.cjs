const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createXeReferenceServer, openEngineReference } = require('./xe-reference-page.cjs');
const server = createXeReferenceServer();
const tex = String.raw;
const cases = [
  ['label=\\Alph*.','A.,B.'],
  ['start=0','0,1'],
  ['start=-2','-2,-1'],
  ['label=(\\roman*),start=4','(iv),(v)'],
  ['label={(\\alph*)},ref=\\Roman*','I,II'],
  ['start={4}','4,5'],
  ['label=(\\arabic*),ref={X\\arabic*}','X1,X2'],
  ['','7,8','\\setlist[enumerate]{start=7}'],
  ['start=1','1,2','\\setlist[enumerate]{start=7}'],
  ['','3,4','\\setlist[enumerate]{label=\\Alph*}\\setlist[enumerate]{start=3}'],
  ['','C,D','\\setlist[enumerate]{label=\\Alph*}\\setlist*[enumerate]{start=3}'],
  ['','1,2','\\iffalse\\setlist[enumerate]{start=7}\\fi'],
  ['(a)','(a),(b)','','[shortlabels]'],
  ['start=2','2,2.a,2.b,3','','','nested'],
  ['','1,2','','','gap'],
];

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await openEngineReference(page, 'http://127.0.0.1:' + server.address().port, 'xelatex');
    const load = async (source, marker) => {
      await page.locator('#file').setInputFiles({name:'list.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await page.locator('.ProseMirror').filter({hasText:marker}).first().waitFor({state:'attached'});
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    };
    const refs = async () => (await page.locator('.ProseMirror .ref-node').allTextContents()).join(',');
    for (const [index,[option,expected,pre='',pkg='',mode]] of cases.entries()) {
      const marker = 'Case' + index + '.';
      const gap = mode === 'gap' ? '\\setlength{\\itemsep}{1% gap\n8pt}' : '';
      const nested = mode === 'nested' ? tex`\begin{enumerate}[label=\theenumi.\alph*]\item Inner\label{c}\item Other\label{d}\end{enumerate}` : '';
      const source = ['\\documentclass{article}','\\usepackage'+pkg+'{enumitem}',pre,'\\begin{document}',marker,
        '\\begin{enumerate}'+(option?'['+option+']':'')+gap+'\\item Alpha\\label{a}'+nested+'\\item Beta\\label{b}\\end{enumerate}',
        '','Refs \\ref{a},'+(nested?'\\ref{c},\\ref{d},':'')+'\\ref{b}.','\\end{document}'].join('\n');
      await load(source,marker);
      assert.equal(await refs(),expected,marker);
      if (mode === 'nested') assert.match(await page.locator('li li').first().evaluate(el=>getComputedStyle(el,'::before').content),/2\./);
      if (gap) {
        const interval = await page.locator('li').evaluateAll(items=>items[1].getBoundingClientRect().top-items[0].getBoundingClientRect().top);
        assert.ok(Math.abs(interval - 45.2)<1, String(interval));
      }
      if (![0,4,8,14].includes(index)) continue;
      const first = page.locator('.ProseMirror ol li p').first();
      await first.click();
      await page.keyboard.press('Home');
      await page.keyboard.type('Edit');
      assert.match(await first.textContent(),/Edit/);
      await page.evaluate(()=>document.querySelector('.ProseMirror').editor.commands.undo());
      assert.doesNotMatch(await first.textContent(),/Edit/);
      await page.evaluate(()=>document.querySelector('.ProseMirror').editor.commands.redo());
      assert.match(await first.textContent(),/Edit/);
      await page.locator('[data-source-mode="source"]').click();
      const edited=await page.locator('.cm-content').first().innerText();
      assert.ok(edited.includes('Edit') && edited.includes(gap || option), edited);
      await page.locator('[data-source-mode="body"]').click();
      await load(edited.replace(marker,'Reopened.'),'Reopened.');
      assert.equal(await refs(),expected);
      if (index === 0) {
        // Editing a protected TeX label in Source must invalidate old markers.
        await load(edited.replace(marker,'Restyled.').replace(option,'label=(\\roman*)'),'Restyled.');
        assert.equal(await refs(),'(i),(ii)');
      }
    }
    console.log('PASS list options, markers, references, spacing, history and reopen');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>server.close());
