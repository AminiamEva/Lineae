// Inserting inline math, \displaystyle math, an equation and a code block into
// the text wrapped around a captioned wrapfigure must keep every wrapped line
// inside the figure's band. The fixture mirrors the reported lineae.tex: an a4
// article with 2.2cm margins, a 0.42\textwidth 3:4 image and a caption.
const {openXeReference, openEngineReference, createXeReferenceServer} = require('./xe-reference-page.cjs');
const {revealToolbar} = require('./workspace-ui-helpers.cjs');
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

const sentence = 'Cras porttitor erat ac ipsum feugiat, ut consectetur sapien euismod. ';
const lead = 'Cras porttitor erat ac ipsum feugiat, ut consectetur sapien euismod.';
const rest = sentence.repeat(46);
const preamble = String.raw`\documentclass[a4paper]{article}
\usepackage[margin=2.2cm]{geometry}
\usepackage{amsmath}
\usepackage{indentfirst}
\usepackage{graphicx}
\usepackage{wrapfig}
\usepackage{listings}
\begin{document}
Lorem ipsum dolor sit amet, consectetur adipiscing elit.

Cras porttitor erat ac ipsum feugiat, ut consectetur sapien euismod. Integer vitae sagittis ante, vel dictum tortor.

\begin{wrapfigure}{r}{0.420\textwidth}
\centering
\includegraphics[width=0.420\textwidth]{plot.png}
\caption{good}
\end{wrapfigure}
`;
const body = wrapped => preamble + wrapped + '\n\nAfter the wrapped text.\n\\end{document}\n';
const display = 'a^2+b^2=c^2';
const variants = {
  inline: {source: body('$' + display + '$ ' + lead + ' ' + rest), selector: '.math-inline'},
  displaystyle: {source: body('$\\displaystyle\\frac{1}{2}=\\sum_{i=1}^{3}\\frac{1}{3^{i}}$ ' + lead + ' ' + rest), selector: '.math-inline'},
  equation: {source: body(lead + '\n\n\\begin{equation}\n' + display + '\n\\end{equation}\n\n' + rest), selector: '.math-display'},
  lstlisting: {source: body(lead + '\n\n\\begin{lstlisting}\nfor i in range(3):\n    print(i)\n\\end{lstlisting}\n\n' + rest), selector: 'pre'},
  verbatim: {source: body(lead + '\n\n\\begin{verbatim}\nfor i in range(3):\n    print(i)\n\\end{verbatim}\n\n' + rest), selector: 'pre'},
};

async function measure(page) {
  return page.evaluate(() => {
    const figure = document.querySelector('figure.document-image[data-wrap="true"]');
    const page = figure.closest('.document-page');
    const origin = page.getBoundingClientRect().top;
    const fig = figure.getBoundingClientRect();
    const style = getComputedStyle(figure);
    const side = figure.dataset.wrapSide;
    const columnsep = parseFloat(side === 'l' ? style.marginInlineEnd : style.marginInlineStart) || 0;
    const paragraph = figure.nextElementSibling;
    const lineHeight = parseFloat(getComputedStyle(paragraph).lineHeight) || 16;
    const top = fig.top - origin, bottom = fig.bottom - origin, left = fig.left;
    const editor = figure.closest('.ProseMirror');
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.parentElement.closest('[contenteditable="false"],.ProseMirror-widget') && !node.parentElement.closest('.math-inline')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const range = document.createRange();
    const lines = new Map();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (let index = 0; index < node.length; index += 1) {
        const character = node.textContent[index];
        if (!character.trim()) continue;
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) continue;
        const key = Math.round((rect.top - origin) * 2) / 2;
        const line = lines.get(key) ?? {top: rect.top - origin, left: rect.left, right: rect.right, text: ''};
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
        line.text += character;
        lines.set(key, line);
      }
    }
    const inside = [...lines.values()].filter(line => {
      const center = line.top + lineHeight / 2;
      return center >= top && center <= bottom;
    });
    const limit = side === 'l' ? fig.right + columnsep : left - columnsep;
    const overlapping = inside.filter(line =>
      side === 'l' ? line.left < limit - 1.5 : line.right > limit + 1.5);
    return {
      wrapLines: Number(figure.dataset.wrapLines),
      inside: inside.length,
      overlapping: overlapping.slice(0, 8).map(line => ({
        top: Math.round(line.top), left: Math.round(line.left),
        right: Math.round(line.right), text: line.text.slice(0, 40),
      })),
    };
  });
}

// Both TeX engines leave one short line after the display, list and
// explicit strut paragraphs. The third line is close to a badness tie.
async function checkStrutBreaks(browser,origin,engine,png){
  const page=await browser.newPage({viewport:{width:1480,height:1350}});
  try{
    await openEngineReference(page,origin,engine);
    const source=String.raw`\documentclass[a4paper]{article}
\usepackage[margin=2.2cm]{geometry}
\usepackage{amsmath}
\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi
\usepackage[UTF8]{ctex}
\usepackage{indentfirst}
\usepackage{xcolor}
\usepackage{graphicx}
\usepackage{wrapfig}
\begin{document}
Opening paragraph.

\begin{wrapfigure}{r}{0.4\textwidth}
\centering
\includegraphics[width=0.4\textwidth,height=0.58\textwidth]{plot.png}
\caption{}
\end{wrapfigure}

The fox and the dog run past the rock by the pond and rest in the sun while the owl sits on the low oak and the red cat waits in the shade.

\[
1\textcolor{violet}{+1}=\frac{12}{3\sqrt{23}}
\]

Body.

\begin{itemize}
\item One
\item Two
\item Three
\end{itemize}

Next.\par

\strut{}\par

\strut{}\par

\strut{}\par

Alpha.\par

Beta.\par

Gamma.\par

Delta.\par

Epsilon.\par

were\space{}\space{}werm qnmw rmw nenmw emne mnr mwne mrnw men mrn emn mnqwe mnr mnwr mnq wemn rmn qmnew mn mqn wmen rmnqw mn qwmne mrn mqne wmnr wemnr mnwq emrn ewmnr mwnq mwne mnr mnw emn m r qe r ew rw rew rrrrrrrrrrrrrrrrewe rw e rw e rw\space{}\space{}rwrewr

\end{document}
`;
    await page.locator('#file').setInputFiles({name:'struts.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const figure=page.locator('figure[data-wrap=true]');
    const chooser=page.waitForEvent('filechooser');
    await figure.getByRole('button',{name:/plot\.png/}).click();
    await (await chooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:png});
    await figure.locator('img').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('figure[data-wrap-lines="20"]'));
    const lines=await page.locator('.ProseMirror > p').last().evaluate(async p=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const rows=new Map(),walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      const range=document.createRange();
      while(walker.nextNode()){
        const node=walker.currentNode;
        if(node.parentElement.closest('.ProseMirror-widget,[contenteditable=false]'))continue;
        for(const m of node.data.matchAll(/\S+/g)){
          range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
          const y=Math.round(range.getBoundingClientRect().top);
          rows.set(y,[...rows.get(y)??[],m[0]]);
        }
      }
      return [...rows.values()].map(row=>row.slice(-2).join(' '));
    });
    assert.deepEqual(lines,['mwne mrnw','mrn mqne','rrrrrrrrrrrrrrrrewe rw','rw rwrewr'],engine);
  }finally{await page.close();}
}

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({viewport: {width: 1600, height: 1100}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await revealToolbar(page);
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 48;
      canvas.height = 64;
      return canvas.toDataURL().split(',')[1];
    }), 'base64');
    for(const engine of ['lualatex','xelatex'])
      await checkStrutBreaks(browser,'http://127.0.0.1:'+server.address().port,engine,png);
    for (const [name, {source, selector}] of Object.entries(variants)) {
      await page.locator('input[type=file]').setInputFiles({
        name: `wrap-construct-${name}.tex`, mimeType: 'text/plain', buffer: Buffer.from(source),
      });
      const figure = page.locator('figure.document-image[data-wrap="true"]');
      await figure.waitFor();
      const chooser = page.waitForEvent('filechooser');
      await figure.getByRole('button', {name: /plot\.png/}).click();
      await (await chooser).setFiles({name: 'plot.png', mimeType: 'image/png', buffer: png});
      await figure.locator('img').waitFor({state: 'visible'});
      await page.waitForFunction(() => document.querySelector('.document-page[data-float-convergence="stable"]'), null, {timeout: 15000}).catch(() => {});
      await page.waitForTimeout(500);
      const result = await measure(page);
      console.log('WRAP-CONSTRUCT ' + name + ' ' + JSON.stringify(result));
      assert.ok(await page.locator(selector).count() > 0, `${name}: inserted construct renders`);
      assert.equal(result.wrapLines, 27, `${name}: automatic wrapped-line count follows wrapfig.sty`);
      assert.ok(result.inside > 20, `${name}: the paragraph wraps beside the figure`);
      assert.deepEqual(result.overlapping, [], `${name}: no wrapped line enters the figure's column`);
    }
    await page.evaluate(() => {
      const zoom = document.querySelector('#zoom') ?? document.querySelector('.document-zoom input[type=range]') ?? document.querySelector('input[type=range]');
      zoom.value = '140';
      zoom.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.waitForTimeout(250);
    await page.locator('input[type=file]').setInputFiles({
      name: 'wrap-zoom-140.tex', mimeType: 'text/plain', buffer: Buffer.from(variants.inline.source),
    });
    const zoomFigure = page.locator('figure.document-image[data-wrap="true"]');
    await zoomFigure.waitFor();
    const zoomChooser = page.waitForEvent('filechooser');
    await zoomFigure.getByRole('button', {name: /plot\.png/}).click();
    await (await zoomChooser).setFiles({name: 'plot.png', mimeType: 'image/png', buffer: png});
    await zoomFigure.locator('img').waitFor({state: 'visible'});
    await page.waitForFunction(() => document.querySelector('.document-page[data-float-convergence="stable"]'), null, {timeout: 15000}).catch(() => {});
    await page.waitForTimeout(500);
    const zoomed = await page.evaluate(() => {
      const figure = document.querySelector('figure.document-image[data-wrap="true"]');
      const frame = figure.querySelector('.document-image-frame');
      const image = figure.querySelector('img');
      const editor = figure.closest('.ProseMirror');
      return {
        editor: editor.getBoundingClientRect().width,
        figure: figure.getBoundingClientRect().width,
        frame: frame.getBoundingClientRect().width,
        image: image.getBoundingClientRect().width,
        zoom: document.querySelector('.document-page').style.zoom,
      };
    });
    assert.equal(zoomed.zoom, '1.4');
    assert.ok(Math.abs(zoomed.image / zoomed.editor - 0.42) < 0.01,
      `zoomed wrapped image keeps its authored width: ${JSON.stringify(zoomed)}`);
    assert.ok(Math.abs(zoomed.image - zoomed.frame) < 0.5 && Math.abs(zoomed.frame - zoomed.figure) < 1,
      `zoomed wrapped image fills the wrapfigure box: ${JSON.stringify(zoomed)}`);
    assert.deepEqual(errors, []);
    console.log('PASS wrapfigure inline, \\displaystyle, equation and code block share the wrapped band');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
