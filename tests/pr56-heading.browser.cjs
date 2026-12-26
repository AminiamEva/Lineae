// Step 1 heading truth, browser side. Expected alignment and fonts come from
// the XeLaTeX snapshots (pdftotext coordinates + pdftohtml embedded spans);
// the browser side reads real glyph fonts through CDP
// CSS.getPlatformFontsForNode, never the declared font-family alone and never
// document.fonts.load(). The delayed-font case throttles the Fandol requests so
// the heading is measured with fallback metrics first and must settle by
// itself once the stylesheet-triggered load finishes.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const {chooseEngine} = require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const CASES = [
  { name: 'pr56-heading-article-ctex', ctex: false },
  { name: 'pr56-heading-ctexart', ctex: true },
  { name: 'pr56-heading-true', ctex: true },
  { name: 'pr56-heading-article-false', ctex: false },
  { name: 'pr56-heading-false', ctex: false },
  { name: 'pr56-heading-scheme-plain', ctex: false },
  { name: 'pr56-heading-heiti', ctex: true },
  { name: 'pr56-heading-format-songti', ctex: true },
  { name: 'pr56-heading-format-heiti', ctex: true },
  { name: 'pr56-heading-format-bfseries-songti', ctex: true },
  { name: 'pr56-heading-format-bfseries-heiti', ctex: true },
];

function snapshot(name) {
  return JSON.parse(readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'expected', `${name}.json`), 'utf8'));
}

// XeLaTeX truth: alignment from the title/body x coordinates, fonts from the
// embedded spans at the heading size. Replacement `format` may omit both
// \bfseries and \centering, so the heading font and weight must come from the
// spans instead of assuming the default Bold/centered pair.
function truth(name) {
  const data = snapshot(name);
  assert.equal(data.ok, true, `${name} did not compile`);
  const spans = data.spans?.[0] ?? [];
  const title = spans.find(span => span.size >= 20 && /[\u4e00-\u9fff]/.test(span.text) && /^Fandol/.test(span.font));
  const number = spans.find(span => span.size >= 20 && /^\d+$/.test(span.text.trim()) && /^LM/.test(span.font));
  const body = spans.find(span => !span.bold && span.text.includes('中文正文') && /^Fandol/.test(span.font));
  assert.ok(title && number && body, `${name} lacks heading/body font spans`);
  // The ctexart heading also appears in the running header, so the coordinate
  // truth must use the body-area occurrence (y > 50), not the header one.
  const titleWord = data.pages[0].words.find(word => word.text.startsWith('中文标题') && word.y > 50);
  const bodyWord = data.pages[0].words.find(word => word.text.startsWith('中文正文'));
  assert.ok(titleWord && bodyWord, `${name} lacks heading/body coordinates`);
  return {
    align: titleWord.x - bodyWord.x > 50 ? 'center' : 'left',
    weight: title.bold ? 700 : 400,
    titleFont: title.font,
    numberFont: number.font,
    bodyFont: body.font,
  };
}

function firstCjkFamily(stack) {
  const families = String(stack).split(',').map(item => item.trim().replace(/^["']+|["']+$/g, ''));
  return families.find(item => /Fandol|Songti|SimSun|SimHei|Heiti|KaiTi|FangSong|Noto|Source Han|YaHei|PingFang|\bHei\b|\bSong\b/i.test(item)) ?? null;
}

async function fontsOf(cdp, selector) {
  const { root: document } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: document.nodeId, selector });
  if (!nodeId) return null;
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts;
}

async function measure(page) {
  return page.evaluate(() => {
    const heading = document.querySelector('h1[data-heading-command="section"]');
    const body = [...document.querySelectorAll('p[data-tex-paragraph="true"]')].find(item => item.textContent.includes('中文正文'));
    const span = heading?.querySelector('span');
    if (!heading || !body || !span) return null;
    const block = body.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(heading);
    const title = range.getBoundingClientRect();
    return {
      align: getComputedStyle(heading).textAlign,
      weight: Number(getComputedStyle(heading).fontWeight),
      styleAttr: heading.dataset.headingStyle ?? null,
      headingFamily: getComputedStyle(heading).fontFamily,
      spanFamily: getComputedStyle(span).fontFamily,
      spanWeight: Number(getComputedStyle(span).fontWeight),
      leftOffset: title.left - block.left,
      centerOffset: (title.left + title.right) / 2 - (block.left + block.right) / 2,
      sheetCount: document.querySelectorAll('.document-sheet').length,
      rounded: {
        left: Math.round(title.left * 2) / 2,
        top: Math.round(title.top * 2) / 2,
        width: Math.round(title.width * 2) / 2,
      },
    };
  });
}

function fallbackFont(fonts) {
  return fonts.find(font => !font.isCustomFont) ?? null;
}

async function checkFixture(page, cdp, name, options) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: `${name}.tex`, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`)),
  });
  await page.waitForFunction(() => document.querySelector('h1[data-heading-command="section"]'), null, { timeout: 30000 });
  await page.waitForTimeout(1800);

  const expected = truth(name);
  const actual = await measure(page);
  assert.ok(actual, `${name} heading/body DOM missing`);
  const headingFonts = await fontsOf(cdp, 'h1[data-heading-command="section"]');
  const titleFonts = await fontsOf(cdp, 'h1[data-heading-command="section"] > span');
  const bodyFonts = await fontsOf(cdp, 'p[data-tex-paragraph="true"] > span');
  assert.ok(headingFonts && titleFonts && bodyFonts, `${name} could not read platform fonts`);

  const titleGlyph = headingFonts.find(font => font.postScriptName === expected.titleFont);
  const numberGlyph = headingFonts.find(font => font.postScriptName === expected.numberFont);
  const bodyGlyph = bodyFonts.find(font => font.postScriptName === expected.bodyFont);

  console.log(`[heading] ${name} align=${actual.align} weight=${actual.weight} left=${actual.leftOffset.toFixed(1)} center=${actual.centerOffset.toFixed(1)} title=${headingFonts.map(font => `${font.postScriptName}:${font.glyphCount}`).join('+')} declared=${firstCjkFamily(actual.headingFamily)} inline=${firstCjkFamily(actual.spanFamily)}`);

  // (1) Real rendered alignment: computed text-align plus the title rectangle
  // relative to the body column, against the pdftotext coordinates.
  const computedLeft = ['left', 'start', 'justify'].includes(actual.align);
  if (expected.align === 'center') {
    assert.equal(actual.align, 'center', `${name} expected centered heading, computed text-align is ${actual.align}`);
    assert.equal(actual.styleAttr, 'true', `${name} expected the ctex heading block, data-heading-style is ${actual.styleAttr}`);
    assert.ok(actual.leftOffset > 100, `${name} centered heading starts ${actual.leftOffset.toFixed(1)}px from the content left`);
    assert.ok(Math.abs(actual.centerOffset) < 40, `${name} centered heading is ${actual.centerOffset.toFixed(1)}px off the column center`);
  } else {
    assert.ok(computedLeft, `${name} expected left heading, computed text-align is ${actual.align}`);
    assert.equal(actual.styleAttr, options.ctex ? 'true' : null, `${name} data-heading-style is ${actual.styleAttr}`);
    assert.ok(actual.leftOffset < 80, `${name} left heading starts ${actual.leftOffset.toFixed(1)}px from the content left`);
  }
  assert.equal(actual.weight, expected.weight, `${name} expected font-weight ${expected.weight}, computed ${actual.weight}`);
  assert.equal(actual.spanWeight, expected.weight, `${name} expected inline font-weight ${expected.weight}, computed ${actual.spanWeight}`);

  // (2) Actual embedded fonts, split into title text, heading number and body.
  assert.ok(titleGlyph && titleGlyph.glyphCount >= 8, `${name} title glyphs are not ${expected.titleFont}: ${JSON.stringify(headingFonts)}`);
  assert.ok(numberGlyph && numberGlyph.glyphCount >= 1, `${name} heading number is not ${expected.numberFont}: ${JSON.stringify(headingFonts)}`);
  assert.ok(bodyGlyph && bodyGlyph.glyphCount >= 1, `${name} body glyphs are not ${expected.bodyFont}: ${JSON.stringify(bodyFonts)}`);
  assert.equal(titleFonts[0]?.postScriptName, expected.titleFont, `${name} first title span uses ${titleFonts[0]?.postScriptName}`);
  assert.ok(!headingFonts.some(font => /Hei|Kai|Songti|SimSun|SimHei|YaHei|Noto|Source Han/i.test(font.familyName) && font.postScriptName !== expected.titleFont), `${name} heading mixes stray CJK faces: ${JSON.stringify(headingFonts)}`);
  assert.ok(!fallbackFont(headingFonts), `${name} heading uses a system fallback: ${JSON.stringify(fallbackFont(headingFonts))}`);

  // (3) The per-character span declaration must agree with the parent heading
  // declaration and with the glyphs actually used. This is the "parent Hei,
  // inline Song" split that step 3 removes.
  const headingFace = firstCjkFamily(actual.headingFamily);
  const inlineFace = firstCjkFamily(actual.spanFamily);
  assert.equal(headingFace, inlineFace, `${name} heading declares ${headingFace} but inline spans declare ${inlineFace}`);
  assert.equal(headingFace, titleGlyph.familyName, `${name} heading declares ${headingFace} but renders ${titleGlyph.familyName}`);
}

// Fonts survive a second import, a resize and editing the heading text: the
// inline token spans must keep consuming the heading's resolved face.
async function checkAutoToc(page, cdp) {
  const source = String.raw`\documentclass[12pt]{article}
\usepackage[UTF8]{ctex}
\begin{document}
\tableofcontents
\section{概述}
\subsection{细分}
正文。
\end{document}`;
  await page.locator('input[type=file]').first().setInputFiles({ name: 'heading-auto-toc.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await page.waitForFunction(() => document.querySelector('.toc-entry[data-toc-command="subsection"]'), null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  const cases = [
    ['h1[data-heading-command="section"]', 'FandolHei-Regular'],
    ['.toc-title', 'FandolHei-Regular'],
    ['.toc-entry[data-toc-command="section"] .toc-entry-text', 'FandolHei-Regular'],
    ['.toc-entry[data-toc-command="subsection"] .toc-entry-text', 'FandolSong-Regular'],
  ];
  for (const [selector, expected] of cases) {
    const fonts = await fontsOf(cdp, selector);
    assert.ok(fonts?.some(font => font.postScriptName === expected), `${selector} does not render ${expected}: ${JSON.stringify(fonts)}`);
    assert.ok(!fonts.some(font => font.postScriptName === 'FandolHei-Bold'), `${selector} emboldens the auto hei face: ${JSON.stringify(fonts)}`);
  }
}

async function checkStability(page, cdp) {
  const name = 'pr56-heading-ctexart';
  const buffer = readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`));
  const load = async file => {
    await page.locator('input[type=file]').first().setInputFiles({ name: file, mimeType: 'text/plain', buffer });
    await page.waitForFunction(() => document.querySelector('h1[data-heading-command="section"]'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
  };
  const sample = async () => ({
    heading: await fontsOf(cdp, 'h1[data-heading-command="section"]'),
    span: await fontsOf(cdp, 'h1[data-heading-command="section"] > span'),
    sheetCount: await page.evaluate(() => document.querySelectorAll('.document-sheet').length),
  });
  const assertFace = (fonts, label) => {
    const title = fonts.find(font => font.postScriptName === 'FandolSong-Bold');
    assert.ok(title && title.glyphCount >= 8, `${label} heading is not FandolSong-Bold: ${JSON.stringify(fonts)}`);
    assert.ok(!fallbackFont(fonts), `${label} heading fell back: ${JSON.stringify(fallbackFont(fonts))}`);
  };

  await load(`${name}.tex`);
  const first = await sample();
  assertFace(first.heading, 'first import');

  await load(`${name}-reimport.tex`);
  const second = await sample();
  assertFace(second.heading, 'second import');
  assert.equal(first.sheetCount, second.sheetCount, 're-import changed the page count');

  await page.setViewportSize({ width: 1100, height: 900 });
  await page.waitForTimeout(1200);
  const resized = await sample();
  assertFace(resized.heading, 'resize');
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.waitForTimeout(1200);

  const heading = page.locator('h1[data-heading-command="section"]');
  await heading.click();
  await page.keyboard.press('End');
  await page.keyboard.type('编辑');
  await page.waitForTimeout(1200);
  assert.match(await heading.innerText(), /编辑/, 'heading edit was not applied');
  const edited = await sample();
  assertFace(edited.heading, 'edited heading');
  assert.ok(edited.span.length && !fallbackFont(edited.span), `edited inline spans fell back: ${JSON.stringify(edited.span)}`);
}

async function checkTitlesecShapes(page, cdp) {
  const name = 'xe-titlesec-shapes.tex';
  const buffer = readFileSync(resolve(__dirname, 'fixtures', name));
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'text/plain', buffer });
  // A run-in heading has zero block height. Its text must still paint on the line.
  await page.waitForFunction(() => {
    const heading = document.querySelector('[data-heading-command="subsection"]');
    if (!heading || getComputedStyle(heading).visibility !== 'visible') return false;
    const range = document.createRange();
    range.selectNodeContents(heading);
    return [...range.getClientRects()].some(rect => rect.width > 0 && rect.height > 0);
  });
  await page.evaluate(() => document.fonts.ready);
  // XeLaTeX + pdftotext -bbox-layout positions in bp, converted to CSS pixels.
  await page.waitForFunction(expected => {
    const paper = document.querySelector('.document-sheet').getBoundingClientRect();
    const headings = document.querySelectorAll('.ProseMirror > [data-heading-command]');
    const blocks = [headings[0], headings[1], headings[1].nextElementSibling];
    return blocks.every((block, index) => {
      const range = document.createRange();
      range.selectNodeContents(block);
      const first = [...range.getClientRects()].find(rect => rect.width > 0);
      return first && Math.abs(first.left - paper.left - expected[index]) < .5;
    });
  }, [80.829, 80.829, 138.901].map(bp => bp * 96/72), { timeout: 10000 });
  // After applying the PDF path transform, the rule starts at 256.11 bp,
  // is 92.29 bp long, and has its center line at 147.75 bp.
  const rule = await page.locator('[data-heading-command="section"]').evaluate(element => {
    const style = getComputedStyle(element,'::after');
    const paper = document.querySelector('.document-sheet').getBoundingClientRect();
    return {width:parseFloat(style.width),
      y:element.getBoundingClientRect().bottom-paper.top-parseFloat(style.height)/2,
      x:element.getBoundingClientRect().left-paper.left+parseFloat(style.marginInlineStart)};
  });
  assert.ok(Math.abs(rule.width - 92.29 * 96/72) < 1, JSON.stringify(rule));
  assert.ok(Math.abs(rule.x - 256.11 * 96/72) < 1, JSON.stringify(rule));
  assert.ok(Math.abs(rule.y - 147.75 * 96/72) < .6, JSON.stringify(rule));
  const displayFonts = await fontsOf(cdp, '[data-heading-command="section"]');
  const runinFonts = await fontsOf(cdp, '[data-heading-command="subsection"]');
  assert.ok(displayFonts.some(font => font.postScriptName === 'LMRoman12-Bold'));
  assert.ok(displayFonts.some(font => font.postScriptName === 'FandolSong-Bold'));
  assert.ok(runinFonts.some(font => font.postScriptName === 'LMRoman10-Italic'));
  const heading = page.locator('[data-heading-command="section"]');
  await heading.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('修');
  await page.waitForFunction(oldWidth => {
    const heading = document.querySelector('[data-heading-command="section"]');
    return parseFloat(getComputedStyle(heading,'::after').width) > oldWidth + 10;
  }, rule.width, {timeout:10000});
  await page.locator('[data-source-mode=source]').click();
  const edited = await page.locator('.cm-content').innerText();
  assert.ok(edited.includes(buffer.toString('utf8').split('\\begin{document}')[0]));
  assert.ok(edited.includes('\\section[Short]{Heading 方法修}'));
}

async function checkBottomTitles(page) {
  const prelude = Array.from({length:15}, (_, index) => 'Leading ' + (index + 1) + '.').join('\n\n');
  // XeLaTeX 2025 keeps the heading on sheet one with bottomtitles and moves it
  // to sheet two with nobottomtitles, with the same textheight and glue.
  for (const [option, expected] of [['bottomtitles', 1], ['nobottomtitles', 2]]) {
    const source = String.raw`\documentclass{article}
\usepackage[a4paper,textheight=220pt,top=25mm,marginratio=1:1]{geometry}
\usepackage[${option}]{titlesec}
\titlespacing*{\section}{0pt}{2pt}{2pt}
\begin{document}
${prelude}
\section{Heading}
Following.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({
      name: option + '.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.locator('.ProseMirror [data-heading-command=section]').waitFor();
    await chooseEngine(page,'xelatex');
    await page.waitForFunction(expectedPage => {
      const heading = document.querySelector('.document-page[data-engine=xelatex] .ProseMirror [data-heading-command=section]');
      if (!heading) return false;
      const y = heading.getBoundingClientRect().top;
      const pageIndex = [...document.querySelectorAll('.document-sheet')].findIndex(sheet => {
        const box = sheet.getBoundingClientRect();
        return y >= box.top && y < box.bottom;
      });
      return pageIndex + 1 === expectedPage;
    }, expected);
  }
}

async function checkHangingTitles(page) {
  for(const [shape,last] of [['hang','the title.'],['block','title.']]){
    const source=String.raw`\documentclass{article}
\usepackage[a4paper,top=25mm,left=25mm,textwidth=165pt]{geometry}
\usepackage{titlesec}
\titleformat{\section}[${shape}]{\normalsize\bfseries\raggedright}{\thesection}{8pt}{}
\titlespacing*{\section}{10pt}{12pt}{8pt}
\begin{document}
Before.
\section{Heading starts here and continues on another line of the title.}
After.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({
      name:shape+'.tex',mimeType:'text/plain',buffer:Buffer.from(source),
    });
    await page.locator('.ProseMirror [data-heading-command=section]').waitFor();
    await chooseEngine(page,'xelatex');
    // Coordinates and the last line come from pdftotext -bbox-layout.
    await page.waitForFunction(({shape,last})=>{
      const heading=document.querySelector('.document-page[data-engine=xelatex] [data-heading-command=section]');
      if(!heading||getComputedStyle(heading).getPropertyValue('--tex-title-shape')!==shape)return false;
      const sheet=document.querySelector('.document-sheet').getBoundingClientRect();
      const walker=document.createTreeWalker(heading,NodeFilter.SHOW_TEXT),lines=new Map(),range=document.createRange();
      let text;
      while((text=walker.nextNode()))for(let i=0;i<text.length;i++){
        if(/\s/.test(text.data[i]))continue;
        range.setStart(text,i);range.setEnd(text,i+1);
        const rect=range.getBoundingClientRect();
        if(!lines.has(rect.y))lines.set(rect.y,{x:rect.x-sheet.x,text:''});
        lines.get(rect.y).text+=text.data[i];
      }
      const rows=[...lines.values()];
      const indent=shape==='hang'?84.565:70.866;
      return rows.length===3&&rows[2].text===last.replace(/\s/g,'')&&
        rows.every((row,index)=>Math.abs(row.x-(index?indent:84.565)*96/72)<.5);
    },{shape,last});
  }
}

async function checkTitleps(page,cdp){
  for(const [option,middle] of [['','Delta'],['[topmarks]','Beta']]){
    const source=String.raw`\documentclass[twoside]{article}
\usepackage${option}{titleps}
\newpagestyle{custom}[\small\sffamily\slshape]{\sethead[Even: \sectiontitle][][\thesection]{Odd: \sectiontitle}{}{\thesection}\setfoot{}{Page \usepage}{}}
\pagestyle{custom}
\begin{document}
\section[Alpha]{Alpha long}
First.
\section{Beta}
Second.
\newpage
Carry.
\section[Gamma]{Gamma long}
Third.
\section{Delta}
Fourth.
\newpage
Carry again.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({
      name:'titleps'+(option?'top':'inner')+'.tex',mimeType:'text/plain',buffer:Buffer.from(source),
    });
    await page.locator('.ProseMirror [data-heading-command=section]').first().waitFor();
    await chooseEngine(page,'xelatex');
    await page.waitForFunction(expected=>{
      const headers=[...document.querySelectorAll('.document-sheet .document-page-header-left')].map(node=>node.textContent);
      return headers.length===expected.length&&headers.every((header,index)=>header===expected[index]);
    },['Odd: Alpha','Even: '+middle,'Odd: Delta']);
    assert.deepEqual(await page.locator('.document-sheet .document-page-footer-center').allTextContents(),
      ['Page 1','Page 2','Page 3']);
    await page.evaluate(()=>document.fonts.ready);
    assert.ok((await fontsOf(cdp,'.document-sheet .document-page-footer-center'))
      .some(font=>font.postScriptName==='LMSans9-Oblique'));
  }
}

async function checkHeadingOptions(page,cdp){
  const cases=[
    ['sectsty',String.raw`\usepackage{sectsty}
\sectionfont{\sffamily\itshape}`,'LMSans10-BoldOblique',93.1026],
    ['sans',String.raw`\usepackage[sf,bf,compact,topmarks,calcwidth,pagestyles]{titlesec}`,'LMSans10-Bold',93.1026],
    ['italic',String.raw`\usepackage[it]{titlesec}`,'LMRoman12-Italic'],
    ['caps',String.raw`\usepackage[sc]{titlesec}`,'LMRomanCaps10-Regular'],
    ['ragged',String.raw`\usepackage[raggedright]{titlesec}
\titlespacing*{\section}{10pt}{12pt}{8pt}`,'LMRoman12-Bold',103.2378],
  ];
  for(const [name,packages,expectedFont,x] of cases){
    const source=String.raw`\documentclass{article}
\usepackage[a4paper,margin=25mm]{geometry}
${packages}
\begin{document}
\section[Short]{Heading mixed Case}
Body.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({
      name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(source),
    });
    const heading=page.locator('.ProseMirror [data-heading-command=section]').filter({hasText:'Heading mixed Case'});
    await heading.waitFor();
    await chooseEngine(page,'xelatex');
    await page.waitForSelector('.document-page[data-engine=xelatex] [data-heading-command=section]');
    await page.evaluate(()=>document.fonts.ready);
    const fonts=await fontsOf(cdp,'.ProseMirror [data-heading-command=section]');
    assert.ok(fonts.some(font=>font.postScriptName===expectedFont),name+': '+JSON.stringify(fonts));
    if(x!==undefined){
      const position=await heading.evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().left-document.querySelector('.document-sheet').getBoundingClientRect().left;
      });
      assert.ok(Math.abs(position-x*96/72)<1,name+': '+position);
    }
  }
  const book=String.raw`\documentclass{book}
\usepackage[medium]{titlesec}
\begin{document}
\chapter{Medium chapter}
Body.
\end{document}`;
  await page.locator('input[type=file]').first().setInputFiles({
    name:'medium-chapter.tex',mimeType:'text/plain',buffer:Buffer.from(book),
  });
  const chapter=page.locator('.ProseMirror [data-heading-command=chapter]').filter({hasText:'Medium chapter'});
  await chapter.waitFor();
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>{
    const chapter=document.querySelector('.document-page[data-engine=xelatex] [data-heading-command=chapter]');
    if(!chapter)return false;
    const label=getComputedStyle(chapter,'::before'),font=getComputedStyle(chapter);
    // titlesec medium uses \huge for the title and \LARGE for the label.
    return Math.abs(parseFloat(font.fontSize)-20.74*96/72.27)<.05&&
      Math.abs(parseFloat(label.fontSize)-17.28*96/72.27)<.05;
  });
}

// Font delay: no document.fonts.load() anywhere. The heading must render with
// the stylesheet-triggered load, and once settled the page must stop moving.
async function checkDelayedFonts() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    await context.route('**/assets/fonts/fandol/**', async route => {
      await new Promise(done => setTimeout(done, 1500));
      await route.continue();
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const name = 'pr56-heading-ctexart';
    const expected = truth(name);
    await page.locator('input[type=file]').first().setInputFiles({
      name: `${name}.tex`, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`)),
    });
    await page.waitForFunction(() => document.querySelector('h1[data-heading-command="section"]'), null, { timeout: 30000 });

    const sample = async () => ({
      layout: await measure(page),
      fonts: await fontsOf(cdp, 'h1[data-heading-command="section"]'),
      bodyFonts: await fontsOf(cdp, 'p[data-tex-paragraph="true"] > span'),
    });
    const initial = await sample();
    assert.ok(initial.layout && initial.fonts, 'delayed-font heading missing');

    await page.waitForFunction(() => ![...document.fonts].some(font => font.status === 'loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
    const settled = await sample();
    await page.waitForTimeout(1000);
    const stable = await sample();
    console.log(`[heading] delayed font: initial=${initial.fonts.map(font => font.postScriptName).join('+')} settled=${settled.fonts.map(font => font.postScriptName).join('+')} sheets=${settled.layout.sheetCount}->${stable.layout.sheetCount}`);

    const settledTitle = settled.fonts.find(font => font.postScriptName === expected.titleFont);
    assert.ok(settledTitle && settledTitle.glyphCount >= 8, `delayed heading settled as ${JSON.stringify(settled.fonts)}`);
    assert.ok(stable.fonts.some(font => font.postScriptName === expected.titleFont), 'delayed heading lost its font after settling');
    assert.ok(!fallbackFont(stable.fonts), `delayed heading fell back to ${JSON.stringify(fallbackFont(stable.fonts))}`);
    const settledBody = stable.bodyFonts.find(font => font.postScriptName === expected.bodyFont);
    assert.ok(settledBody && settledBody.glyphCount >= 1, `delayed body settled as ${JSON.stringify(stable.bodyFonts)}`);
    assert.ok(!fallbackFont(stable.bodyFonts), `delayed body fell back to ${JSON.stringify(fallbackFont(stable.bodyFonts))}`);

    // Pagination and the heading box are final: no continued jumping.
    assert.deepEqual(stable.layout.rounded, settled.layout.rounded, `heading box moved after settling: ${JSON.stringify(settled.layout.rounded)} -> ${JSON.stringify(stable.layout.rounded)}`);
    assert.equal(stable.layout.sheetCount, settled.layout.sheetCount, 'page count changed after settling');

    // If the fallback state was observable, loading the real font must have
    // invalidated its measurements instead of caching the fallback width.
    const initialTitle = initial.fonts.find(font => font.postScriptName === expected.titleFont);
    if (!initialTitle) {
      assert.notDeepEqual(initial.layout.rounded, stable.layout.rounded, 'fallback heading metrics stayed cached after the real font loaded');
    }
  } finally {
    await browser.close();
  }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    for (const fixture of CASES) {
      const name = fixture.name;
      try {
        await checkFixture(page, cdp, name, fixture);
        console.log(`ok   ${name}`);
      } catch (error) {
        failures.push(`${name}: ${error.message}`);
        console.log(`FAIL ${name}: ${error.message}`);
      } finally {
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
      }
    }
    try {
      await checkAutoToc(page, cdp);
      console.log('ok   auto heading/TOC fonts');
    } catch (error) {
      failures.push(`auto heading/TOC: ${error.message}`);
      console.log(`FAIL auto heading/TOC: ${error.message}`);
    } finally {
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(400);
    }
    try {
      await checkStability(page, cdp);
      console.log('ok   heading reimport/resize/edit');
    } catch (error) {
      failures.push(`stability: ${error.message}`);
      console.log(`FAIL heading reimport/resize/edit: ${error.message}`);
    }
    await page.reload({ waitUntil: 'networkidle' });
    await checkTitlesecShapes(page, cdp);
    console.log('ok   XeLaTeX titlesec display/run-in coordinates and fonts');
    await page.reload({ waitUntil: 'networkidle' });
    await checkBottomTitles(page);
    console.log('ok   XeLaTeX titlesec bottomtitles and nobottomtitles');
    await checkHangingTitles(page);
    console.log('ok   XeLaTeX titlesec hang and block line starts');
    await checkTitleps(page,cdp);
    console.log('ok   XeLaTeX titleps innermarks and topmarks');
    await checkHeadingOptions(page,cdp);
    console.log('ok   XeLaTeX titlesec and sectsty font options');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  try {
    await checkDelayedFonts();
    console.log('ok   delayed Fandol load');
  } catch (error) {
    failures.push(`delayed fonts: ${error.message}`);
    console.log(`FAIL delayed fonts: ${error.message}`);
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} heading failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 headings');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
