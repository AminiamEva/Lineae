const {openXeReference,openEngineReference}=require('./xe-reference-page.cjs');
const { revealToolbar } = require('./workspace-ui-helpers.cjs');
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});
const sentence = 'The quick brown fox jumps over the lazy dog while the typesetter balances lines around the floating figure. ';
const paragraph = sentence.repeat(26);
const source = (side, lines, overhang, caption = false) => `\\documentclass{article}\\usepackage{wrapfig}\\usepackage{graphicx}\n\\begin{document}\n\\begin{wrapfigure}${lines}{${side}}${overhang}{0.2\\linewidth}\n\\includegraphics[width=\\linewidth]{plot.png}\n${caption ? '\\caption{Wrapped figure}\n' : ''}\\end{wrapfigure}\n${paragraph}\n\\end{document}\n`;

async function readSource(page){
  await page.locator('[data-source-mode="source"]').click();
  const content=page.locator('.tex-code .cm-content');
  await content.waitFor({state:'visible'});
  const text=await content.evaluate(el=>el.cmView.view.state.doc.toString());
  await page.locator('[data-source-mode="body"]').click();
  await page.locator('figure.document-image').first().waitFor({state:'attached'});
  return text;
}

function measureWrapText(el){
  const figure=el.parentElement.querySelector('figure').getBoundingClientRect();
  const paragraph=el.getBoundingClientRect();
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,{
    acceptNode:node=>node.parentElement.closest('[contenteditable="false"],.ProseMirror-widget')?
      NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT,
  });
  const range=document.createRange(),lines=new Map();
  while(walker.nextNode()){
    const node=walker.currentNode;
    for(let index=0;index<node.length;index++){
      const character=node.textContent[index];
      if(!character.trim())continue;
      range.setStart(node,index);range.setEnd(node,index+1);
      const rect=range.getBoundingClientRect(),y=Math.round(rect.top);
      const line=lines.get(y)??{left:rect.left,right:rect.right,text:''};
      line.left=Math.min(line.left,rect.left);line.right=Math.max(line.right,rect.right);line.text+=character;
      lines.set(y,line);
    }
  }
  return {lines:[...lines.values()],left:figure.left,right:figure.right,origin:paragraph.left};
}


async function checkWrapPages(browser,origin,engine,{lead=0,split=false,repeats=4,side='r',facing=false,
    forbidWidow=false,figurePage,figureSide='right',figureTopBp,words:lineLengths,image=false,explicit=true,
    captionBaselineBp,firstLineRightBp,exerciseEditing=false},png) {
  const page=await browser.newPage({viewport:{width:1450,height:1000}});
  const sentence='The fox and the dog run past the rock by the pond and rest in the sun while the owl sits on the low oak and the red cat waits in the shade';
  const paragraphs=split?['Openingbody '+sentence+'.','Nextbody '+Array(5).fill(sentence).join(' ')+'.']:
    ['Openingbody '+Array(repeats).fill(sentence).join(' ')+'.'];
  const sourceLines=[
    '\\documentclass[10pt'+(facing?',twoside':'')+']{article}',
    '\\usepackage[paperwidth=300pt,paperheight=150pt,margin=20pt,nohead,nofoot]{geometry}',
    image?'\\usepackage{wrapfig,graphicx}':'\\usepackage{wrapfig}','\\pagestyle{empty}',...(forbidWidow?['\\widowpenalty=10000']:[]),'\\begin{document}',
    ...(facing?['\\noindent Initialsheet.','\\newpage','']:[]),
    ...Array.from({length:lead},()=>['\\noindent Leadword.','']).flat(),
    '\\begin{wrapfigure}'+(explicit?'[6]':'')+'{'+side+'}{82pt}',
    ...(image?['\\includegraphics[width=82pt,height=42pt]{plot.png}','\\caption{Frame}']:['\\rule{82pt}{42pt}']),
    '\\end{wrapfigure}',
    ...paragraphs.flatMap(paragraph=>['\\noindent '+paragraph,'']),
    '\\noindent Endbody.','\\end{document}','',
  ];
  try{
    await openEngineReference(page,origin,engine);
    await page.locator('#file').setInputFiles({
      name:'wrap-'+(split?'across-paragraphs':lead)+'.tex',mimeType:'text/plain',buffer:Buffer.from(sourceLines.join('\n')),
    });
    if(image){
      const figure=page.locator('figure[data-wrap="true"]');
      const [chooser]=await Promise.all([page.waitForEvent('filechooser'),figure.getByRole('button',{name:/plot\.png/}).click()]);
      await chooser.setFiles({name:'plot.png',mimeType:'image/png',buffer:png});
      await figure.locator('img').waitFor({state:'visible'});
    }
    await page.locator('p[data-tex-paragraph]').filter({hasText:'Openingbody'}).waitFor();
    const actual=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const doc=document.querySelector('.document-page');
      const sheets=[...doc.querySelectorAll('.document-sheets > *')].map(sheet=>sheet.getBoundingClientRect());
      const physicalPage=box=>sheets.findIndex(sheet=>box.top+.5>=sheet.top&&box.top+.5<sheet.bottom);
      const body=sheets.map(()=>new Map()),rightEdges=sheets.map(()=>new Map());
      for(const paragraph of doc.querySelectorAll('.ProseMirror p')){
        const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
        const range=document.createRange();
        while(walker.nextNode()){
          const node=walker.currentNode;
          if(node.parentElement.closest('.ProseMirror-widget,[contenteditable=false]'))continue;
          for(const match of node.data.matchAll(/\S+/g)){
            range.setStart(node,match.index);
            range.setEnd(node,match.index+match[0].length);
            const box=range.getBoundingClientRect(),index=physicalPage(box);
            if(!box.width)continue;
            if(index<0)throw new Error('Wrapped text has a line outside the physical pages');
            const y=Math.round(box.top*4)/4;
            const words=body[index].get(y)??[];
            words.push(match[0]);
            body[index].set(y,words);
            rightEdges[index].set(y,Math.max(rightEdges[index].get(y)??-Infinity,box.right));
          }
        }
      }
      const graphic=doc.querySelector('figure[data-wrap="true"] :is(.document-fixed-rule,img)').getBoundingClientRect();
      const index=physicalPage(graphic),sheet=sheets[index];
      const figureSide=sheet&&(graphic.left+graphic.right<sheet.left+sheet.right)?'left':'right';
      const figureTopBp=sheet?(graphic.top-sheet.top)*.75:null;
      const caption=doc.querySelector('figure[data-wrap="true"] figcaption:not([hidden])');
      let captionBaselineBp;
      if(sheet&&caption){
        const probe=document.createElement('span'),baseline=document.createElement('i');
        const style=getComputedStyle(caption);
        probe.style.cssText='position:fixed;visibility:hidden;white-space:pre';
        for(const key of ['fontFamily','fontStyle','fontSize','fontWeight','lineHeight'])probe.style[key]=style[key];
        baseline.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
        probe.append(document.createTextNode(caption.textContent),baseline);
        document.body.append(probe);
        const ascent=baseline.getBoundingClientRect().top-probe.getBoundingClientRect().top;
        probe.remove();
        captionBaselineBp=(caption.getBoundingClientRect().top+ascent-sheet.top)*.75;
      }
      const firstLine=sheet&&[...rightEdges[index]].sort((a,b)=>a[0]-b[0])[0];
      return {figurePage:index+1,figureSide,figureTopBp,captionBaselineBp,
        firstLineRightBp:firstLine?(firstLine[1]-sheet.left)*.75:null,
        words:body.map(lines=>[...lines].sort((a,b)=>a[0]-b[0]).map(([,words])=>words))};
    });
    const words=[...(facing?['Initialsheet.']:[]),...Array(lead).fill('Leadword.'),...paragraphs.join(' ').split(' '),'Endbody.'];
    const expected=lineLengths.map(page=>page.map(count=>words.splice(0,count)));
    const label=[engine,image?'image':'rule',split?'across paragraphs':side+' after '+lead+' lines',facing?'even page':'',
      forbidWidow?'widows forbidden':''].join(' ').trim();
    assert.deepEqual(words,[]);
    assert.equal(actual.figurePage,figurePage,label);
    assert.equal(actual.figureSide,figureSide,label);
    if(figureTopBp!==undefined)
      assert.ok(Math.abs(actual.figureTopBp-figureTopBp)<.6,`${label} image top ${actual.figureTopBp} instead of ${figureTopBp} bp`);
    if(captionBaselineBp!==undefined)
      assert.ok(Math.abs(actual.captionBaselineBp-captionBaselineBp)<.6,`${label} caption baseline ${actual.captionBaselineBp} instead of ${captionBaselineBp} bp`);
    if(firstLineRightBp!==undefined)
      assert.ok(Math.abs(actual.firstLineRightBp-firstLineRightBp)<.6,`${label} right edge ${actual.firstLineRightBp} instead of ${firstLineRightBp} bp`);
    assert.deepEqual(actual.words,expected,label);
    if(exerciseEditing){
      const figure=await page.locator('figure[data-wrap="true"]').elementHandle();
      const ending=page.locator('.ProseMirror p').filter({hasText:'Endbody.'});
      await ending.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' Done');
      await ending.filter({hasText:'Endbody. Done'}).waitFor();
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.ok(await figure.evaluate(node=>node===document.querySelector('figure[data-wrap="true"]')&&
        node.closest('.ProseMirror')===document.activeElement),`${label} keeps one figure node and the editor focus`);
      await page.keyboard.press('ControlOrMeta+z');
      await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror p')]
        .some(p=>p.textContent==='Endbody.'));
    }
    if(/[LROI]/.test(side))assert.equal(await readSource(page),sourceLines.join('\n'),`${label} source bytes`);
  }finally{
    await page.close();
  }
}

const wrapReferences=[
  // Both native XeLaTeX and LuaLaTeX report these line groups in pdftotext -bbox-layout.
  {lead:5,figurePage:1,words:[[1,1,1,1,1,7,9,9,9],[9,9,15,14,15,14,14,9,1]]},
  {lead:7,figurePage:2,words:[[1,1,1,1,1,1,1],[7,9,9,9,9,9,15,14,15],[14,14,9,1]]},
  {split:true,figurePage:1,words:[[7,9,9,9,8,9,14,14,14],[14,14,14,14,14,14,14,9,1]]},
  {facing:true,side:'i',repeats:3,figurePage:2,words:[[1],[7,9,9,9,9,9,15,14,15],[4,1]]},
  {facing:true,side:'o',repeats:3,figurePage:2,figureSide:'left',words:[[1],[7,9,9,9,9,9,15,14,15],[4,1]]},
  {side:'i',repeats:3,figurePage:1,figureSide:'left',words:[[7,9,9,9,9,9,15,14,15],[4,1]]},
  {side:'i',repeats:3,forbidWidow:true,figurePage:1,figureSide:'left',words:[[7,9,9,9,9,9,15,14],[15,4,1]]},
];

// Native XeLaTeX and LuaLaTeX agree on these page and line boundaries.
const movableWrapReferences=[
  {split:true,side:'R',figurePage:1,figureTopBp:23.79,words:wrapReferences[2].words},
  {lead:9,side:'R',figurePage:2,figureTopBp:23.79,
    words:[[1,1,1,1,1,1,1,1,1],...wrapReferences[1].words.slice(1)]},
  ...['R','L'].map(side=>({lead:6,split:true,side,figurePage:2,figureTopBp:23.79,
    figureSide:side==='L'?'left':'right',captionBaselineBp:87.638,firstLineRightBp:side==='L'?278.953:187.297,
    exerciseEditing:side==='R',
    words:[[1,1,1,1,1,1,12,14,8],[8,9,9,9,9,9,14,14,15],[14,14,14,14,14,1]]})),
  {lead:6,split:true,side:'R',explicit:false,figurePage:2,figureTopBp:23.79,
    words:[[1,1,1,1,1,1,12,14,8],[8,9,9,9,9,9,10,14,14],[14,14,14,14,15,4,1]]},
  {lead:1,split:true,side:'R',figurePage:3,figureSide:'left',figureTopBp:23.79,
    words:[[1,12,14,8,12,14,14,14,14],[14,14,14,14,14,14,14,1],[]]},
  {lead:5,split:true,side:'R',figurePage:3,figureSide:'left',figureTopBp:68.43,
    words:[[1,1,1,1,1,12,14,8,12],[14,14,14,14,14,14,14,14,14],[14,14,1]]},
  ...['I','O'].map(side=>({split:true,facing:true,side,figurePage:2,figureTopBp:23.79,
    figureSide:side==='O'?'left':'right',words:[[1],...wrapReferences[2].words]})),
];

async function checkResize(page, figure, side, wrapped=true) {
  const edge = side === 'r' ? 'right' : 'left';
  const handle = figure.locator(`[data-resize-dir="${side === 'r' ? 'w' : 'e'}"]`);
  await figure.hover();
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const snapshot = () => figure.evaluate((el, edge) => {
    const editor = el.closest('.ProseMirror');
    const rect = el.querySelector('img').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(editor.querySelector('p'));
    return {
      width: rect.width, height: rect.height, edge: rect[edge], floatWidth: el.offsetWidth,
      text: [...range.getClientRects()].map(({ left, top, width }) => [left, top, width]),
      sourceWidth: editor.editor.getJSON().content.find(node => node.type === 'documentImage').attrs[el.dataset.wrap==='true'?'wrapWidth':'width'],
    };
  }, edge);
  const before = await snapshot();
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    for (const amount of [24, 48]) {
      await page.mouse.move(x + (side === 'r' ? -amount : amount), y, { steps: 4 });
      await page.waitForTimeout(250);
      const preview = await snapshot();
      assert.ok(Math.abs(preview.width - before.width - amount) < 1, 'image follows the pointer while held');
      assert.ok(Math.abs(preview.height - before.height - amount) < 1, 'image resizes proportionally');
      assert.ok(Math.abs(preview.edge - before.edge) < 1, 'image stays against its page edge');
      assert.equal(preview.floatWidth, before.floatWidth, 'float retains its original layout width');
      assert.equal(preview.sourceWidth, before.sourceWidth, 'drag has not changed the document');
      assert.deepEqual(preview.text, before.text, 'text does not reflow during the drag');
    }
  } finally {
    await page.mouse.up();
  }
  await page.waitForFunction(() => document.querySelector('.document-image .document-image-frame').style.transform === '');
  const committed = await snapshot();
  assert.notEqual(committed.sourceWidth, before.sourceWidth, 'release commits the new figure width');
  assert.ok(Math.abs(committed.width - before.width - 48) < 2, 'release keeps the previewed size');
  if(wrapped)assert.ok(Math.abs(committed.edge - before.edge) < 1, 'the committed image stays anchored');
  await page.waitForFunction(previous => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('.ProseMirror p'));
    return JSON.stringify([...range.getClientRects()].map(({ left, top, width }) => [left, top, width])) !== previous;
  }, JSON.stringify(before.text));
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page,'http://127.0.0.1:' + server.address().port);
    await revealToolbar(page);
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      return canvas.toDataURL().split(',')[1];
    }), 'base64');
    for (const { side, lines, overhang, caption } of [
      { side: 'r', lines: '[12]', overhang: '' },
      { side: 'l', lines: '[12]', overhang: '' },
      { side: 'r', lines: '', overhang: '' },
      { side: 'r', lines: '', overhang: '', caption: true },
      { side: 'r', lines: '[12]', overhang: '[10pt]' },
      { side: 'l', lines: '[12]', overhang: '[10pt]' },
    ]) {
      const label = `${side}-${lines ? 'explicit' : 'computed'}-${caption ? 'caption' : overhang ? 'overhang' : 'plain'}`;
      await page.locator('input[type=file]').setInputFiles({ name: `wrap-${label}.tex`, mimeType: 'text/plain', buffer: Buffer.from(source(side, lines, overhang, caption)) });
      const figure = page.locator('figure.document-image[data-wrap="true"]');
      await figure.waitFor();
      const chooser = page.waitForEvent('filechooser');
      await figure.getByRole('button', { name: /plot\.png/ }).click();
      await (await chooser).setFiles({ name: 'plot.png', mimeType: 'image/png', buffer: png });
      await figure.locator('img').waitFor({ state: 'visible' });
      await page.waitForFunction(() => document.querySelector('.ProseMirror p')?.hasAttribute('data-tex-paragraph'));
      await page.waitForTimeout(500);
      const data = await page.evaluate(side => {
        const p = document.querySelector('.ProseMirror p');
        const figure = document.querySelector('figure.document-image[data-wrap="true"]');
        const style = getComputedStyle(p);
        const lineHeight = parseFloat(style.lineHeight);
        const page = document.querySelector('.document-page');
        const intextsepText = getComputedStyle(page).getPropertyValue('--image-intextsep') || '12pt';
        const intextsep = /^([\d.]+)(pt|cm|mm|in)$/.exec(intextsepText.trim());
        const intextsepPx = intextsep ? Number(intextsep[1]) * { pt: 4 / 3, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }[intextsep[2]] : 16;
        const lines = new Map();
        let previous = null;
        const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode;
          if (text.parentElement.closest('.ProseMirror-widget')) continue;
          for (let index = 0; index < text.length; index++) {
            const range = document.createRange();
            range.setStart(text, index);
            range.setEnd(text, index + 1);
            const rect = range.getBoundingClientRect();
            if (/\s/.test(text.data[index])) { if (previous !== null) lines.get(previous).text += text.data[index]; continue; }
            if (!rect.width && !rect.height) continue;
            const key = Math.round(rect.top * 10) / 10;
            previous = key;
            if (!lines.has(key)) lines.set(key, { text: '', x: rect.left, right: rect.right, y: rect.top });
            const line = lines.get(key);
            line.text += text.data[index];
            line.right = Math.max(line.right, rect.right);
          }
        }
        const figureRect = figure.getBoundingClientRect();
        const textArea = figure.closest('.ProseMirror').getBoundingClientRect();
        const figureStyle = getComputedStyle(figure);
        const overhangText = (figure.dataset.wrapOverhang || '').trim();
        const overhangMatch = /^([\d.]+)(pt|cm|mm|in)$/.exec(overhangText);
        const overhangPx = overhangMatch ? Number(overhangMatch[1]) * { pt: 4 / 3, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }[overhangMatch[2]] : 0;
        return {
          n: Number(figure.dataset.wrapLines),
          start: Number(figure.dataset.wrapStart || 0),
          side: figure.dataset.wrapSide,
          lineHeight,
          intextsep: intextsepPx,
          overhang: overhangPx,
          outset: side === 'l' ? textArea.left - figureRect.left : figureRect.right - textArea.right,
          figure: {
            left: figureRect.left,
            right: figureRect.right,
            top: figureRect.top,
            bottom: figureRect.bottom,
            height: figure.offsetHeight,
            marginTop: parseFloat(figureStyle.marginBlockStart) || 0,
            marginBottom: parseFloat(figureStyle.marginBlockEnd) || 0,
            columnsep: side === 'l' ? parseFloat(figureStyle.marginInlineEnd) || 0 : parseFloat(figureStyle.marginInlineStart) || 0,
          },
          lines: [...lines.values()].filter(line => line.text.trim()).map(line => ({ text: line.text.trim(), x: line.x, right: line.right, y: line.y })),
        };
      }, side);
      console.log('WRAP ' + label + ' ' + JSON.stringify({ n: data.n, start: data.start, lineHeight: data.lineHeight, lines: data.lines.length, figure: data.figure, overhang: data.overhang }));
      assert.ok(data.n >= 1, 'The kernel publishes the wrap line count');
      assert.ok(data.lines.length > data.start + data.n, 'The paragraph has lines after the wrap');
      if (data.start) {
        const before = data.lines[data.start - 1];
        if (side === 'r') assert.ok(before.right > data.figure.left, 'The line above the float uses the full width');
        else assert.ok(before.x < data.figure.right, 'The line above the float uses the full width');
      }
      assert.ok(Math.abs(data.outset - data.overhang) < .6, `${label} moves the figure by its overhang: ${data.outset} vs ${data.overhang}`);
      for (let index = data.start; index < data.start + data.n; index++) {
        const line = data.lines[index];
        if (side === 'r') {
          const target = data.figure.left - data.figure.columnsep;
          assert.ok(line.right <= target + 1.5, `${label} right wrap narrows line ${index}: ${line.right} vs ${target}`);
        } else {
          const target = data.figure.right + data.figure.columnsep;
          assert.ok(line.x >= target - 1.5, `${label} left wrap narrows line ${index}: ${line.x} vs ${target}`);
        }
      }
      if (data.overhang) {
        if (side === 'r') {
          const limit = data.figure.left - data.figure.columnsep - 3;
          assert.ok(data.lines.slice(data.start, data.start + data.n).some(line => line.right >= limit), `${label} overhang widens the text area`);
        } else {
          const limit = data.figure.right + data.figure.columnsep + 3;
          assert.ok(data.lines.slice(data.start, data.start + data.n).some(line => line.x <= limit), `${label} overhang widens the text area`);
        }
      }
      const after = data.lines[data.start + data.n];
      if (side === 'r') assert.ok(after.right > data.figure.left, 'The first line after the wrap uses the full width');
      else assert.ok(after.x < data.figure.right, 'The first line after the wrap uses the full width');
      assert.ok(Math.abs(data.figure.marginTop - (data.intextsep + data.lineHeight / 2)) < .6, `Float keeps its top gap: ${data.figure.marginTop} vs ${data.intextsep + data.lineHeight / 2}`);
      if (lines) {
        assert.equal(data.n, Number(lines.slice(1, -1)), 'An explicit optional line count is authoritative');
      } else {
        // wrapfig shortens floor((box depth + 2\intextsep)/\baselineskip)
        // lines; the box includes a caption and has no extra baselines.
        const expected = Math.max(1, Math.floor((data.figure.height + 2 * data.intextsep) / data.lineHeight + 1e-6));
        assert.equal(data.n, expected, `Wrap count follows wrapfig's box height: ${data.figure.height}px`);
      }
      if (lines && !overhang) await checkResize(page, figure, side);
    }
    const syncedSource=`\\documentclass[a4paper]{article}
\\usepackage[margin=2.2cm]{geometry}
\\usepackage{graphicx}
\\usepackage{wrapfig}
\\begin{document}
\\begin{wrapfigure}{r}{0.420\\textwidth}
  \\centering
  \\includegraphics[width=0.420\\textwidth]{plot.png}
  \\caption{good}
\\end{wrapfigure}
${paragraph}
\\end{document}
`;
    await page.locator('input#file').setInputFiles({name:'wrap-width-sync.tex',mimeType:'text/plain',buffer:Buffer.from(syncedSource)});
    let syncedFigure=page.locator('figure.document-image[data-wrap="true"]');
    await syncedFigure.waitFor();
    let syncedChooser=page.waitForEvent('filechooser');
    await syncedFigure.getByRole('button',{name:/plot\.png/}).click();
    await (await syncedChooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:png});
    await syncedFigure.locator('img').waitFor({state:'visible'});
    await page.waitForTimeout(500);
    const beforeSource=await readSource(page);
    assert.equal((beforeSource.match(/0\.420\\textwidth/g)??[]).length,2,'both authored widths start at 0.420');
    const beforeSync=await page.evaluate(()=>{
      const figure=document.querySelector('figure.document-image[data-wrap="true"]');
      const editor=figure.closest('.ProseMirror');
      const range=document.createRange();
      range.selectNodeContents(editor.querySelector('p'));
      return {
        editorWidth:editor.getBoundingClientRect().width,
        frameWidth:figure.querySelector('.document-image-frame').getBoundingClientRect().width,
        text:[...range.getClientRects()].map(({left,top,width})=>[left,top,width]),
      };
    });
    syncedFigure=page.locator('figure.document-image[data-wrap="true"]');
    const syncedHandle=syncedFigure.locator('[data-resize-dir="w"]');
    await syncedFigure.hover();
    const syncedBox=await syncedHandle.boundingBox();
    const move=(0.543*beforeSync.editorWidth-beforeSync.frameWidth);
    await page.mouse.move(syncedBox.x+syncedBox.width/2,syncedBox.y+syncedBox.height/2);
    await page.mouse.down();
    await page.mouse.move(syncedBox.x+syncedBox.width/2-move,syncedBox.y+syncedBox.height/2,{steps:6});
    await page.mouse.up();
    await page.waitForFunction(previous=>{
      const range=document.createRange();
      range.selectNodeContents(document.querySelector('.ProseMirror p'));
      return JSON.stringify([...range.getClientRects()].map(({left,top,width})=>[left,top,width]))!==previous;
    },JSON.stringify(beforeSync.text));
    const afterSync=await page.evaluate(()=>{
      const figure=document.querySelector('figure.document-image[data-wrap="true"]');
      const editor=figure.closest('.ProseMirror');
      const node=editor.editor.getJSON().content.find(item=>item.type==='documentImage');
      return {
        editorWidth:editor.getBoundingClientRect().width,
        figureWidth:figure.getBoundingClientRect().width,
        frameWidth:figure.querySelector('.document-image-frame').getBoundingClientRect().width,
        imageWidth:figure.querySelector('img').getBoundingClientRect().width,
        width:node.attrs.width,wrapWidth:node.attrs.wrapWidth,
      };
    });
    const factor=Number.parseFloat(afterSync.width);
    assert.ok(Math.abs(factor-0.543)<0.002,'drag commits the requested wrap width');
    assert.equal(afterSync.wrapWidth,afterSync.width,'wrapfigure and inner figure width stay synchronized');
    assert.ok(Math.abs(afterSync.figureWidth-beforeSync.frameWidth-move)<1.5,'rendered wrapfigure follows the committed width');
    assert.ok(Math.abs(afterSync.figureWidth/afterSync.editorWidth-factor)<0.003,'page geometry matches the authored factor');
    assert.ok(Math.abs(afterSync.imageWidth-afterSync.frameWidth)<0.5,'image fills the resized wrap box');
    const afterSource=await readSource(page);
    assert.equal(afterSource,beforeSource.replaceAll('0.420\\textwidth',afterSync.width),
      'source patches both environment and includegraphics widths without touching other bytes');
    const reloaded=afterSource;
    await page.locator('input#file').setInputFiles({name:'wrap-width-sync-roundtrip.tex',mimeType:'text/plain',buffer:Buffer.from(reloaded)});
    syncedFigure=page.locator('figure.document-image[data-wrap="true"]');
    await syncedFigure.waitFor();
    syncedChooser=page.waitForEvent('filechooser');
    await syncedFigure.getByRole('button',{name:/plot\.png/}).click();
    await (await syncedChooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:png});
    await syncedFigure.locator('img').waitFor({state:'visible'});
    await page.waitForTimeout(500);
    const roundTrip=await page.evaluate(()=>{
      const figure=document.querySelector('figure.document-image[data-wrap="true"]');
      const editor=figure.closest('.ProseMirror');
      const node=editor.editor.getJSON().content.find(item=>item.type==='documentImage');
      return {width:node.attrs.width,wrapWidth:node.attrs.wrapWidth,
        figureWidth:figure.getBoundingClientRect().width};
    });
    assert.equal(roundTrip.width,afterSync.width,'reloaded source keeps the synced width');
    assert.equal(roundTrip.wrapWidth,afterSync.wrapWidth,'reloaded source keeps the synced wrap width');
    assert.ok(Math.abs(roundTrip.figureWidth-afterSync.figureWidth)<1,'reloaded source renders the same size');
    assert.equal(await readSource(page),reloaded,'export stays a fixed point after reload');
    const ordinary=`\\documentclass{article}\\usepackage{graphicx}\n\\begin{document}\n\\begin{figure}[h]\n\\includegraphics[width=0.2\\linewidth]{plot.png}\n\\end{figure}\n\n${paragraph}\n\\end{document}`;
    await page.locator('input[type=file]').setInputFiles({name:'ordinary.tex',mimeType:'text/plain',buffer:Buffer.from(ordinary)});
    const figure=page.locator('figure.document-image[data-wrap="false"]');
    await figure.waitFor();
    const chooser=page.waitForEvent('filechooser');
    await figure.getByRole('button',{name:/plot\.png/}).click();
    await (await chooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:png});
    await figure.locator('img').waitFor({state:'visible'});
    await page.waitForTimeout(500);
    await checkResize(page,figure,'l',false);

    const imagePath='995A616CA236CBEF82F2A487BD6670CA.png';
    const mixed=source('r','','').replace('plot.png',imagePath).replace('\\end{wrapfigure}','\\caption{Wrapped}\n\\end{wrapfigure}')
      .replace('\\end{document}',[
        '\\begin{table}[t]', '\\centering', '\\caption{Centered}', '\\begin{tabular}{cc}',
        'A & B', '\\end{tabular}', '\\end{table}', '\\end{document}',
      ].join('\n'));
    await page.locator('input#file').setInputFiles({name:'mixed-floats.tex',mimeType:'text/plain',buffer:Buffer.from(mixed)});
    const wrap=page.locator('figure[data-wrap="true"]');
    const locate=wrap.getByRole('button',{name:new RegExp(imagePath,'i')});
    await page.waitForFunction(()=>document.querySelector('.document-page[data-float-convergence="stable"]'));
    assert.equal(await wrap.locator('[role=status]:visible').count(),0);
    const openPicker=async()=>{
      const [picker]=await Promise.all([
        page.waitForEvent('filechooser',{timeout:5000}),locate.click({timeout:5000}),
      ]);
      return picker;
    };
    const cancelled=await openPicker();
    await cancelled.element().dispatchEvent('cancel');
    assert.equal(await locate.isVisible(),true);
    await (await openPicker()).setFiles({name:'picked.png',mimeType:'image/png',buffer:png});
    await wrap.locator('img').waitFor({state:'visible'});
    assert.equal(await locate.isVisible(),false);
    assert.equal(await wrap.evaluate(el=>{
      const editor=el.closest('.ProseMirror').editor;
      return editor.getJSON().content.find(node=>node.type==='documentImage').attrs.path;
    }),imagePath);
    const caption=wrap.locator('.document-caption-text');
    await caption.click();
    assert.ok(await caption.evaluate(el=>document.activeElement===el));
    await caption.blur();
    await page.waitForFunction(()=>document.querySelector('.document-page[data-float-convergence="stable"]'));
    const geometry=await wrap.evaluate(el=>{
      const figure=el.getBoundingClientRect(),paragraph=el.nextElementSibling;
      const text=document.createRange();
      text.selectNodeContents(paragraph);
      const table=el.parentElement.querySelector('table').getBoundingClientRect();
      const column=paragraph.getBoundingClientRect();
      return {
        linesAlongside:[...text.getClientRects()].filter(rect=>rect.width>0&&rect.top>=figure.top&&
          rect.bottom<=figure.bottom&&rect.right<=figure.left+1).length,
        firstLine:text.getClientRects()[0].top,figureTop:figure.top,lineHeight:parseFloat(getComputedStyle(paragraph).lineHeight),
        tableOffset:(table.left+table.right-column.left-column.right)/2,
      };
    });
    assert.ok(geometry.linesAlongside>3,JSON.stringify(geometry));
    assert.ok(geometry.firstLine<geometry.figureTop+geometry.lineHeight,JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.tableOffset)<1,JSON.stringify(geometry));

    // Font-metric sensitive display, code and virtual-sheet cases only hold on
    // the Windows reference runner; WRAPFIGURE_PORTABLE keeps the robust wrap
    // layout checks for the PR-triggered Linux job.
    if(!process.env.WRAPFIGURE_PORTABLE){
    // XeLaTeX consumes one line before the display and three slots for it,
    // leaving two short lines even when the alignment is physically taller.
    const words='AAAA BBBB CCCC DDDD EEEE FFFF GGGG HHHH IIII JJJJ KKKK LLLL MMMM NNNN OOOO PPPP QQQQ RRRR SSSS TTTT.';
    for(const [side,display,slots] of [
      ['r','\\[x=1\\]',6], ['l','\\[x=1\\]',4],
      ['r','\\begin{align*}x&=1\\\\y&=2\\end{align*}',6],
      ['l','\\begin{align*}x&=1\\\\y&=2\\end{align*}',6],
    ]){
      const tex=['\\documentclass{article}','\\usepackage{amsmath,wrapfig}','\\begin{document}',
        '\\begin{wrapfigure}['+slots+']{'+side+'}{120pt}','\\rule{120pt}{60pt}','\\end{wrapfigure}',
        'Before '+display,words+' '+words,'\\end{document}'].join('\n');
      await page.locator('input#file').setInputFiles({name:'wrap-display.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
      const prose=page.locator('.math-display + p[data-tex-paragraph]');
      await prose.waitFor();
      const shape=await prose.evaluate(measureWrapText);
      const short=slots-4;
      assert.equal(shape.lines[short].text.slice(0,4),short?'NNNN':'AAAA',JSON.stringify(shape));
      assert.ok(Math.abs(shape.lines[short].left-shape.origin)<1,JSON.stringify(shape));
      for(const line of shape.lines.slice(0,short))
        assert.ok(side==='l'?line.left>=shape.right:line.right<=shape.left,JSON.stringify(shape));
      if(side==='r')assert.ok(shape.lines[short].right>shape.left,JSON.stringify(shape));
    }

    for(const [kind,rows] of [['inline',[]],['verbatim',['one','two']],['lstlisting',['one','two','three','four','five']]]){
      const content=kind==='inline'?['Before $a+b=c$ '+words+' '+words]:
        ['Before the code.','','\\begin{'+kind+'}',...rows,'\\end{'+kind+'}','',''+words+' '+words];
      const tex=['\\documentclass{article}','\\usepackage{amsmath,wrapfig,listings}','\\begin{document}',
        '\\begin{wrapfigure}[6]{l}{120pt}','\\rule{120pt}{60pt}','\\end{wrapfigure}',...content,'\\end{document}'].join('\n');
      await page.locator('input#file').setInputFiles({name:'wrap-'+kind+'.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
      const prose=kind==='inline'?page.locator('p[data-tex-paragraph]:has(.math-inline)'):
        page.locator('pre[data-tex-wrap-code] + p[data-tex-paragraph]');
      await prose.waitFor();
      const shape=await prose.evaluate(measureWrapText);
      // The inline formula stays in its text line. Code consumes one slot
      // in addition to the preceding line of text.
      const short=kind==='inline'?6:4;
      assert.equal(shape.lines[short].text.slice(0,4),kind==='inline'?'RRRR':'FFFF',JSON.stringify(shape));
      assert.ok(Math.abs(shape.lines[short].left-shape.origin)<1,JSON.stringify(shape));
      for(const line of shape.lines.slice(0,short))assert.ok(line.left>=shape.right,JSON.stringify(shape));
    }

    // The reported wrapfigure edge case: a tall 0.529\textwidth image wraps
    // through a paragraph ending in the short line "tudin.", a CJK paragraph,
    // a display interruption, and a paragraph ending in the short line "ante.".
    // Dropping the short final line from the line plan moved two wrapped lines
    // to page 2 and broke XeLaTeX page parity.
    const edgeSource=await readFile('tests/fixtures/wrapfigure-edge.tex','utf8');
    const edgePng=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=48;canvas.height=64;
      return canvas.toDataURL('image/png').split(',')[1];
    }),'base64');
    await page.locator('input#file').setInputFiles({name:'wrapfigure-edge.tex',mimeType:'text/plain',buffer:Buffer.from(edgeSource)});
    const edgeFigure=page.locator('figure.document-image[data-wrap="true"]');
    await edgeFigure.waitFor();
    const edgeChooser=page.waitForEvent('filechooser');
    await edgeFigure.getByRole('button',{name:/plot\.png/}).click();
    await (await edgeChooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:edgePng});
    await edgeFigure.locator('img').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount==='2',null,{timeout:10000}).catch(()=>{});
    await page.waitForTimeout(500);
    const edge=await page.evaluate(()=>{
      const pageEl=document.querySelector('.document-page');
      const base=pageEl.getBoundingClientRect().top;
      const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>{
        const rect=sheet.getBoundingClientRect();
        return {top:rect.top-base,bottom:rect.bottom-base};
      });
      const figure=pageEl.querySelector('figure.document-image[data-wrap="true"]');
      const figureRect=figure.getBoundingClientRect();
      const style=getComputedStyle(figure);
      const limit=figureRect.left-(parseFloat(style.marginInlineStart)||0);
      const rowsOf=element=>{
        const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
        const range=document.createRange(),rows=new Map();
        while(walker.nextNode()){
          const node=walker.currentNode;
          for(let index=0;index<node.length;index+=1){
            const character=node.textContent[index];
            if(!character)continue;
            range.setStart(node,index);range.setEnd(node,index+1);
            const rect=[...range.getClientRects()].find(candidate=>candidate.width>0);
            if(!rect)continue;
            const top=Math.round((rect.top-base)*2)/2;
            const row=rows.get(top)??{top,left:Infinity,right:-Infinity,text:'',
              page:sheets.findIndex(sheet=>top>=sheet.top&&top<=sheet.bottom)};
            row.left=Math.min(row.left,rect.left);row.right=Math.max(row.right,rect.right);
            row.text+=character;rows.set(top,row);
          }
        }
        return [...rows.values()].sort((a,b)=>a.top-b.top)
          .map(row=>({...row,text:row.text.replace(/\s+/g,'')}));
      };
      const firstDisplay=pageEl.querySelector('.math-display');
      return {
        wrapLines:Number(figure.dataset.wrapLines),
        sheets:sheets.length,
        limit,
        wrapped:rowsOf(figure.nextElementSibling),
        after:rowsOf(firstDisplay?.nextElementSibling),
        displays:[...pageEl.querySelectorAll('.math-display')].map(node=>{
          const rect=node.getBoundingClientRect();return {left:rect.left,right:rect.right};
        }),
      };
    });
    assert.equal(edge.wrapLines,32,'the tall 0.529\\textwidth wrapfigure spans 32 lines');
    assert.equal(edge.sheets,2,'the edge fixture paginates into two sheets');
    assert.equal(edge.wrapped.length,14,'the wrapped paragraph counts its short final line');
    assert.equal(edge.wrapped.at(-1).text,'tudin.');
    for(const row of edge.wrapped)
      assert.ok(row.right<=edge.limit+1.5,`wrapped line stays beside the figure: ${JSON.stringify(row)}`);
    assert.equal(edge.after.length,14,'the post-display paragraph counts its short final line');
    const tique=edge.after.findIndex(row=>row.text.includes('tique,aliquamaugueid'));
    assert.equal(tique,11,'the short final line pairs with the preceding wrapped line');
    assert.equal(edge.after[tique].page,0,'the short final line no longer pushes preceding lines to page 2');
    assert.ok(edge.after[12].text.includes('sedmifaucibus,imperdiet'),'the thirteenth line starts page 2');
    assert.equal(edge.after[12].page,1);
    assert.equal(edge.after[13].text,'ante.');
    assert.equal(edge.after[13].page,1);
    assert.ok(edge.displays[1].right-edge.displays[1].left>500,'the final display uses the full page width');

    const longDocument='\\documentclass{article}\n\\begin{document}\n'+
      Array.from({length:10},(_,index)=>'Content on page '+(index+1)).join('\n\\newpage\n')+'\n\\end{document}';
    await page.locator('input#file').setInputFiles({name:'virtual-sheets.tex',mimeType:'text/plain',buffer:Buffer.from(longDocument)});
    const placeholder=page.locator('.document-sheet-placeholder').first();
    await placeholder.waitFor({state:'attached'});
    assert.equal(await placeholder.evaluate(sheet=>getComputedStyle(sheet).backgroundColor),
      await page.locator('.document-sheet').first().evaluate(sheet=>getComputedStyle(sheet).backgroundColor));
    }
    assert.deepEqual(errors, []);
    const origin='http://127.0.0.1:'+server.address().port;
    for(const engine of ['xelatex','lualatex']){
      for(const reference of wrapReferences)
        await checkWrapPages(browser,origin,engine,reference);
      // Both compilers agree on the line groups and image top to the raster resolution.
      for(const [reference,figureTopBp] of [[wrapReferences[0],95.5],[wrapReferences[1],23.5]])
        await checkWrapPages(browser,origin,engine,{...reference,image:true,figureTopBp},png);
      for(const reference of movableWrapReferences)
        await checkWrapPages(browser,origin,engine,{...reference,image:true},png);
    }
    console.log('PASS wrapfigure line counts, anchoring and exact page-boundary line groups');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
