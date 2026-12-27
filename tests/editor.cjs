const {openXeReference}=require('./xe-reference-page.cjs');
const {revealToolbar,setIndentOnSave,createTreeEntry}=require('./workspace-ui-helpers.cjs');
const { chromium } = require('playwright');
const { expect } = require('playwright/test');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname } = require('node:path');
const assert = require('node:assert/strict');
const richLineEnd=process.platform==='darwin'?'Meta+ArrowRight':'End';
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root)){res.writeHead(403).end();return;}
  try{
    const data=await readFile(path);
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.otf':'font/otf'})[extname(path)]??'application/octet-stream');
    res.end(data);
  }catch{res.writeHead(404).end();}
});

async function samplePaintedCaret(page, edit, finalText) {
  const probe = await page.locator('.document-caret').evaluateHandle((caret, finalText) => {
    const previous = new Set(caret.getAnimations());
    const editable = document.querySelector('.ProseMirror');
    const samples = [];
    let sampledFinal = !finalText;
    return { result: new Promise(resolve => {
      let frame;
      const timeout = setTimeout(finish, 1500);
      function finish() {
        clearTimeout(timeout);
        cancelAnimationFrame(frame);
        resolve(samples);
      }
      function sample() {
        const glide = caret.getAnimations().find(animation => animation.id === 'lineae-caret-glide' && !previous.has(animation));
        if (glide && !caret.hidden) {
          const selection = document.getSelection();
          const range = selection.getRangeAt(0).cloneRange();
          range.collapse(selection.direction === 'backward');
          const text = editable.textContent;
          samples.push({ time: glide.currentTime, duration: glide.effect.getTiming().duration, painted: caret.getBoundingClientRect().left,
            target: range.getBoundingClientRect().left, text });
          sampledFinal ||= text.includes(finalText);
        } else if (samples.length && sampledFinal) {
          finish();
          return;
        }
        frame = requestAnimationFrame(sample);
      }
      frame = requestAnimationFrame(sample);
    }) };
  },finalText);
  try {
    await edit();
    return await probe.evaluate(({ result }) => result);
  } finally {
    await probe.dispose();
  }
}

function assertPaintedEdit(samples, text, direction, action) {
  const intermediate = samples.filter(frame => frame.text.includes(text) && direction * (frame.target - frame.painted) > .5);
  assert.ok(intermediate.some((frame, index) => frame.time >= 25 &&
    intermediate.slice(0, index).some(first => direction * (frame.painted - first.painted) > .5)),
  `${action} shows intermediate caret positions after the text has already changed: ${JSON.stringify(samples)}`);
}

async function verifyCaretMotion(page, paper) {
  const caret=page.locator('.document-caret');
  const close=(a,b)=>Math.abs(a.x-b.x)<1 && Math.abs(a.y-b.y)<1;
  const settled=()=>page.waitForFunction(()=>{
    const caret=document.querySelector('.document-caret');
    const selection=document.getSelection();
    const range=selection?.rangeCount && selection.getRangeAt(0);
    if (!caret || caret.hidden || !range?.collapsed || caret.getAnimations().some(a=>a.id==='lineae-caret-glide')) return false;
    const painted=caret.getBoundingClientRect(), native=range.getBoundingClientRect();
    return Math.abs(painted.left-native.left)<1 && Math.abs(painted.top-native.top)<1;
  },null,{timeout:4000});
  // Pause each new glide and sample controlled times so the continuity check
  // doesn't depend on the speed of the CI runner or display refresh rate.
  const observeGlide=()=>caret.evaluate(element=>{
    const current=element.getAnimations().find(a=>a.id==='lineae-caret-glide');
    element.motionSample=null;
    const layer=document.querySelector('.document-selection');
    const point=rect=>({x:rect.left,y:rect.top});
    const observer=new MutationObserver(()=>{
      const glide=element.getAnimations().find(a=>a.id==='lineae-caret-glide' && a!==current);
      if (!glide) return;
      observer.disconnect();
      const animations=[glide,...layer.getAnimations({subtree:true})];
      const duration=glide.effect.getTiming().duration;
      for (const animation of animations) animation.pause();
      const at=progress=>{
        for (const animation of animations) animation.currentTime=duration*progress;
        const highlight=layer.firstElementChild?.getBoundingClientRect();
        return {...point(element.getBoundingClientRect()),left:highlight?.left,right:highlight?.right};
      };
      const start=at(0), middle=at(.3);
      const native=document.getSelection();
      const focus=document.createRange();
      focus.setStart(native.focusNode,native.focusOffset);
      const end=point(focus.getBoundingClientRect());
      element.motionSample={start,middle,end,duration,selected:native.toString()};
    });
    observer.observe(element,{attributes:true,attributeFilter:['style']});
  });
  const sample=async()=>{
    await page.waitForFunction(()=>document.querySelector('.document-caret')?.motionSample,null,{timeout:4000});
    return caret.evaluate(element=>element.motionSample);
  };
  const resume=()=>page.evaluate(()=>{
    for (const animation of document.getAnimations()) {
      if (['lineae-caret-glide','lineae-selection-glide'].includes(animation.id)) animation.play();
    }
  });

  await paper.locator('p').first().click();
  await page.keyboard.press('Home');
  await settled();
  await observeGlide();
  await page.keyboard.press('End');
  const horizontal=await sample();
  assert.ok(horizontal.start.x<horizontal.middle.x && horizontal.middle.x<horizontal.end.x,
    'The painted caret moves toward a selection that already reached the end of the line');

  await observeGlide();
  await page.keyboard.press('ArrowDown');
  const vertical=await sample();
  assert.ok(close(vertical.start,horizontal.middle),'A rapid key press starts at the painted caret');
  assert.ok(vertical.start.y<vertical.middle.y && vertical.middle.y<vertical.end.y,
    'The caret glides between lines');
  await page.keyboard.insertText('!');
  await settled();
  assert.ok((await paper.locator('p').last().textContent()).includes('!'),
    'Typing during a glide immediately edits at the real selection');
  const typed=await samplePaintedCaret(page,()=>page.keyboard.type('b'));
  assertPaintedEdit(typed,'!b',1,'Typing');
  await settled();
  const deleted=await samplePaintedCaret(page,()=>page.keyboard.press('Backspace'));
  assertPaintedEdit(deleted,'!',-1,'Backspace');
  assert.doesNotMatch(await paper.locator('p').last().textContent(),/!b/);
  const beforeRepeat=await paper.locator('p').last().textContent();
  const burst='abcdefgh';
  const rapid=await samplePaintedCaret(page,()=>page.keyboard.type(burst,{delay:40}),'!'+burst);
  assert.ok((await paper.locator('p').last().textContent()).includes('!'+burst));
  const shortGlides=rapid.filter(frame=>frame.duration<100);
  assert.ok(shortGlides.some(frame=>frame.target-frame.painted>.5) &&
    rapid.some(frame=>frame.text.includes('!'+burst)),
    'The caret shows movement through the last key in a typing burst: '+JSON.stringify(rapid));
  for (let index=0;index<burst.length;index++) await page.keyboard.down('Backspace');
  await page.keyboard.up('Backspace');
  assert.equal(await paper.locator('p').last().textContent(),beforeRepeat);
  await settled();

  await observeGlide();
  await paper.locator('p').first().click({position:{x:60,y:8}});
  const click=await sample();
  assert.ok(click.end.y<click.middle.y && click.middle.y<click.start.y,'A mouse click can glide across lines');
  await resume();
  await settled();

  await observeGlide();
  await page.keyboard.press('Shift+ArrowRight');
  const selected=await sample();
  assert.equal(selected.selected.length,1);
  assert.ok(Math.abs(selected.middle.right-selected.middle.x)<1,
    'The forward highlight edge and caret move together');
  await observeGlide();
  await page.keyboard.press('Shift+ArrowRight');
  const extended=await sample();
  assert.equal(extended.selected.length,2);
  assert.ok(close(extended.start,selected.middle) && Math.abs(extended.start.right-extended.start.x)<1 &&
    Math.abs(extended.middle.right-extended.middle.x)<1,
    'Extending a moving selection retargets its caret and highlight together');
  await resume();
  await page.keyboard.press('ArrowRight');
  await settled();
  await observeGlide();
  await page.keyboard.press('Shift+ArrowLeft');
  const reversed=await sample();
  assert.equal(reversed.selected.length,1);
  assert.ok(Math.abs(reversed.middle.left-reversed.middle.x)<1,
    'A backward selection moves the left highlight edge with the caret');
  await resume();
  await page.keyboard.press('ArrowLeft');
  await settled();
  await page.keyboard.press('ControlOrMeta+=');
  await settled();
  await page.keyboard.press('ControlOrMeta+-');
  await settled();

  await page.emulateMedia({reducedMotion:'reduce'});
  await caret.waitFor({state:'hidden'});
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowRight');
  assert.equal(await paper.evaluate(element=>element.classList.contains('has-document-selection')),false,
    'Reduced motion also uses the native selection highlight');
  assert.equal(await paper.evaluate(element=>getComputedStyle(element).caretColor==='rgba(0, 0, 0, 0)'),false,
    'Reduced motion uses the native text caret');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.keyboard.press('End');
  await settled();
}

async function verifySelectionGeometry(page, paper, importSource) {
  const zoom = page.locator('input[type=range]');
  const paragraphs = paper.locator(':scope > p');
  const setZoom = value => zoom.evaluate((control, percent) => {
    control.value = percent;
    control.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(value));
  const settle = async () => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForFunction(() => !document.getAnimations().some(animation =>
      ['lineae-caret-glide', 'lineae-selection-glide'].includes(animation.id)), null, { timeout: 5000 });
  };
  const snapshot = () => paragraphs.evaluateAll(nodes => {
    const selection = document.getSelection();
    const range = selection.getRangeAt(0);
    const rect = bounds => [bounds.left, bounds.top, bounds.right, bounds.bottom];
    const expected = range.collapsed ? [] : nodes.flatMap(paragraph => {
      if (!range.intersectsNode(paragraph)) return [];
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      const rects = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!range.intersectsNode(node)) continue;
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.data.length;
        if (end <= start) continue;
        const segment = document.createRange();
        segment.setStart(node, start);
        segment.setEnd(node, end);
        rects.push(...[...segment.getClientRects()].filter(bounds => bounds.width > 0).map(rect));
      }
      return rects;
    });
    const caret = document.querySelector('.document-caret');
    return {
      text: selection.toString(), anchor: selection.anchorOffset, focus: selection.focusOffset,
      caret: rect(caret.getBoundingClientRect()),
      active: document.querySelector('.ProseMirror').classList.contains('has-document-selection'),
      expected,
      painted: [...document.querySelectorAll('.document-selection > span:not([data-selection-object])')]
        .map(element => rect(element.getBoundingClientRect()))
        .filter(bounds => bounds[2] - bounds[0] > 0),
    };
  });
  const assertBounds = (painted, expected, label) => {
    if (painted.length === expected.length) {
      for (let i = 0; i < expected.length; i++) {
        assert.ok(painted[i].every((edge, j) => Math.abs(edge - expected[i][j]) < .75),
          label + ' stays within the selected content: ' + JSON.stringify({ painted: painted[i], expected: expected[i] }));
      }
      return;
    }
    const union = rects => rects.length ? [
      Math.min(...rects.map(rect => rect[0])), Math.min(...rects.map(rect => rect[1])),
      Math.max(...rects.map(rect => rect[2])), Math.max(...rects.map(rect => rect[3])),
    ] : [];
    const actual = union(painted), wanted = union(expected);
    assert.ok(actual.every((edge, index) => Math.abs(edge - wanted[index]) < .75),
      label + ' stays within the selected content: ' + JSON.stringify({ painted, expected }));
  };

  await importSource('汉字输入yingyu wen\n\n' + '样例'.repeat(26));
  await page.waitForFunction(() => document.querySelector('.ProseMirror p')?.textContent === '汉字输入yingyu wen');
  await paragraphs.first().click({ position: { x: 60, y: 8 } });
  await paragraphs.evaluateAll(([first, last]) => {
    const point = (paragraph, offset) => {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let remaining = offset;
      let node = walker.nextNode();
      for (; node; node = walker.nextNode()) {
        if (remaining <= node.data.length) return [node, remaining];
        remaining -= node.data.length;
      }
      return [paragraph.lastChild, paragraph.lastChild?.data?.length ?? 0];
    };
    const [lastNode, lastOffset] = point(last, last.textContent.length);
    const [firstNode, firstOffset] = point(first, 10);
    document.getSelection().setBaseAndExtent(lastNode, lastOffset, firstNode, firstOffset);
  });
  await settle();
  const selected = await snapshot();
  assert.ok(selected.active && selected.expected.length >= 2);
  for (const percent of [219, 251, 50, 300, 100]) {
    await setZoom(percent);
    await settle();
    const current = await snapshot();
    assert.equal(current.text, selected.text, 'Zoom preserves the selection');
    assertBounds(current.painted, current.expected, percent + '% text highlight');
  }
  await zoom.focus();
  await setZoom(251);
  await settle();
  const onSlider = await snapshot();
  assert.equal(onSlider.text, selected.text);
  assert.ok(onSlider.active && onSlider.caret.every(edge => edge === 0), 'The zoom slider preserves the highlight and takes keyboard focus');
  assertBounds(onSlider.painted, onSlider.expected, 'Selection while the zoom slider has focus');
  await paragraphs.first().click({ position: { x: 100, y: 10 } });
  await page.keyboard.press('Home');
  for (let step = 0; step < 6; step++) await page.keyboard.press('Shift+ArrowRight');
  await settle();
  const expanded = await snapshot();
  assert.equal(expanded.text.length, 6);
  assertBounds(expanded.painted, expanded.expected, 'Rapid horizontal selection at fractional zoom');
  assert.ok(Math.abs(Math.max(...expanded.painted.map(rect => rect[2])) - expanded.caret[0]) < .75,
    'The highlight stops at the moving edge');

  await setZoom(219);
  await importSource('样例'.repeat(53) + '\n\n' + '样例'.repeat(17));
  await page.waitForFunction(() => document.querySelector('.ProseMirror > p')?.textContent.length === 106);
  await paragraphs.last().click({ position: { x: 45, y: 8 } });
  await page.keyboard.press(richLineEnd);
  await settle();
  const anchor = await snapshot();
  let previous = anchor;
  for (const key of ['Shift+ArrowUp', 'Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowDown']) {
    await page.keyboard.press(key);
    await settle();
    const current = await snapshot();
    assert.equal(current.anchor, anchor.anchor, 'Vertical Shift selection keeps its original anchor');
    assert.ok(key.endsWith('Up') ? current.caret[1] < previous.caret[1] : current.caret[1] > previous.caret[1],
      'The caret moves to the requested visual line: '+JSON.stringify({key,anchor:anchor.caret,previous:previous.caret,current:current.caret,expected:current.expected}));
    assertBounds(current.painted, current.expected, key);
    previous = current;
  }
  assert.equal(previous.text, '', 'Reversing the vertical movement collapses at the anchor');
  assert.ok(Math.abs(previous.caret[0] - anchor.caret[0]) < .75);
  await setZoom(100);

  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    window.lineaeMotionFrames = [];
    Element.prototype.animate = function(frames, options) {
      if (['lineae-selection-glide', 'lineae-caret-glide'].includes(options?.id)) {
        window.lineaeMotionFrames.push({ id: options.id, frames, object: this.hasAttribute('data-selection-object') });
      }
      return animate.call(this, frames, options);
    };
    window.restoreLineaeAnimate = () => { Element.prototype.animate = animate; };
  });
  try {
    await importSource('Before formula\n\n\\[\\int_0^1 f(x)\\,dx\\]\n\nAfter formula');
    await paper.locator('.math-display math-field').waitFor();
    await paragraphs.first().click({ position: { x: 40, y: 8 } });
    await settle();
    const [start, end] = await paragraphs.evaluateAll(nodes => nodes.map(node => {
      const range = document.createRange();
      range.setStart(node.firstChild, 5);
      const rect = range.getBoundingClientRect();
      return { x: rect.left, y: (rect.top + rect.bottom) / 2 };
    }));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
    await settle();
    const crossFormula = await snapshot();
    assert.ok(crossFormula.active && crossFormula.expected.length === 2, 'Dragging across a formula keeps the custom text highlight');
    assertBounds(crossFormula.painted, crossFormula.expected, 'Text on both sides of a display formula');
    const objectBounds = await page.evaluate(() => ['.math-display', '[data-selection-object]'].map(selector => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect ? [rect.left, rect.top, rect.right, rect.bottom] : null;
    }));
    assert.ok(objectBounds[1], 'The selected formula has its own rectangle');
    assert.equal(await page.locator('.document-selection > [data-selection-object]').count(), 1);
    assertBounds([objectBounds[1]], [objectBounds[0]], 'Formula highlight');
    assert.ok(await page.evaluate(() => window.lineaeMotionFrames.some(frame => frame.object && frame.id === 'lineae-selection-glide')),
      'The formula highlight animates as the drag crosses it');

    await page.evaluate(() => { window.lineaeMotionFrames.length = 0; });
    // Collapse at the opposite endpoint. Three presses at the same point
    // within ProseMirror's click interval select a paragraph before dragging.
    await page.mouse.click(end.x, end.y);
    await settle();
    assert.equal(await page.evaluate(() => window.lineaeMotionFrames.some(frame =>
      frame.id === 'lineae-selection-glide')), false, 'No exiting highlight when native selection resumes');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 30, start.y, {steps: 5});
    await page.mouse.move(start.x + 12, start.y, {steps: 3});
    await page.mouse.up();
    await settle();
    const dragged = await snapshot();
    assert.ok(dragged.text.length);
    assertBounds(dragged.painted, dragged.expected, 'Reversing a drag on one row');
    assert.equal(await page.evaluate(() => window.lineaeMotionFrames.some(frame =>
      frame.id === 'lineae-selection-glide' && !frame.object)), false, 'Text selection follows the pointer without a trailing glide');

    // CJK paragraphs use the token line-break layout, so measure the browser
    // soft-wrap path with a Latin run; the CJK path has its own layout tests.
    const longLine = 'a'.repeat(140);
    await importSource(longLine);
    await page.waitForFunction(text => document.querySelector('.ProseMirror p')?.textContent === text, longLine);
    const firstLineLength = await paragraphs.first().evaluate(paragraph => {
      const text = paragraph.firstChild;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const firstTop = range.getBoundingClientRect().top;
      for (let i = 1; i < text.length; i++) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        if (range.getBoundingClientRect().top > firstTop + 2) return i;
      }
      return 0;
    });
    assert.ok(firstLineLength > 10, 'The fixture has a soft wrap');
    const oneLine = longLine.slice(0, firstLineLength);
    await importSource(oneLine);
    await page.waitForFunction(text => document.querySelector('.ProseMirror p')?.textContent === text, oneLine);
    await paragraphs.first().click({ position: { x: 60, y: 8 } });
    await page.keyboard.press('End');
    await settle();
    const beforeWrap = await snapshot();
    for (const [edit, count] of [[() => page.keyboard.insertText('a'), firstLineLength + 1],
      [() => page.keyboard.press('Backspace'), firstLineLength]]) {
      await page.evaluate(() => { window.lineaeMotionFrames.length = 0; });
      await edit();
      await settle();
      assert.equal((await paragraphs.first().textContent()).length, count);
      const caret = (await snapshot()).caret;
      assert.ok(count > firstLineLength ? caret[1] > beforeWrap.caret[1] : Math.abs(caret[1] - beforeWrap.caret[1]) < .75);
      assert.ok(await page.evaluate(() => window.lineaeMotionFrames.some(frame => frame.id === 'lineae-caret-glide' &&
        frame.frames[0].transform !== frame.frames[1].transform)), 'An edit crossing a soft wrap glides to the new line');
    }
    await page.keyboard.press('Home');
    await settle();
    await page.evaluate(() => { window.lineaeMotionFrames.length = 0; });
    await page.keyboard.press('Delete');
    await settle();
    assert.equal((await paragraphs.first().textContent()).length, firstLineLength - 1);
    assert.ok(await page.evaluate(() => window.lineaeMotionFrames.some(frame => frame.id === 'lineae-caret-glide' &&
      frame.frames[0].opacity < 1)), 'Forward Delete gives feedback at the stationary caret');
  } finally {
    await page.evaluate(() => window.restoreLineaeAnimate());
  }
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const executablePath=process.env.LINEAE_CHROMIUM_EXECUTABLE;
  const browser=await chromium.launch({headless:true,...(executablePath&&{executablePath})});
  try{
    const browserContext=await browser.newContext({locale:'en-US',viewport:{width:1280,height:1400},permissions:['clipboard-read','clipboard-write']});
    await require('./code-highlighting-browser.cjs').rich(browserContext, 'http://127.0.0.1:'+server.address().port);
    await require('./code-listing-browser.cjs').rich(browserContext, 'http://127.0.0.1:'+server.address().port);
    await require('./source-workspace.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-diagnostics.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./native-trust-cancel.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./compile-problems.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-split-reuse.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-lts-reconciliation.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-lts-heading.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-standalone-paragraph.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./document-isolation.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-marker-batching.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-mode-undo-browser.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-phase2-continuity.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-phase2-formula-label.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./standalone-bom-browser.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./source-standalone-save.cjs')(browserContext, 'http://127.0.0.1:'+server.address().port+'/');
    await require('./incremental-pagination-browser.cjs').verifyPagination('http://127.0.0.1:'+server.address().port+'/');
    const page=await browserContext.newPage();
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.log('PAGE ERROR',error.message);});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    await page.evaluate(async()=>{
      await document.fonts.load('10pt "Latin Modern Roman"');
      await document.fonts.ready;
    });
    const paper=page.locator('.ProseMirror');
    await paper.click();
    assert.equal(await paper.evaluate(element=>getComputedStyle(element).animationName),'none',
      'Caret animation does not animate the editing surface');
    await page.keyboard.type('Hello');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator(':scope > p').count(),2);
    await page.keyboard.type('$');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    assert.equal(await page.locator('math-field').evaluate(field=>field.value),'');
    await page.keyboard.type('q');
    await page.waitForFunction(()=>/^\\displaystyle\s+q$/.test(document.querySelector('math-field')?.value));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/^\\displaystyle\s+q$/,'Inline formulas default to displaystyle');
    await page.locator('input[type=file]').setInputFiles({name:'empty.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\\end{document}\n')});
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror p')));
    await paper.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('$$');
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    const emptyDisplayOffset=await page.evaluate(()=>{
      const page=document.querySelector('.document-page');
      const display=document.querySelector('.math-display');
      const zoom=page.getBoundingClientRect().width/page.offsetWidth||1;
      return (display.getBoundingClientRect().top-page.getBoundingClientRect().top)/zoom-parseFloat(getComputedStyle(page).paddingTop);
    });
    assert.ok(Math.abs(emptyDisplayOffset)<1,'An empty-line display formula starts on the current line: '+emptyDisplayOffset);
    await page.keyboard.press('Backspace');
    assert.equal(await page.locator('.math-display').count(),0);
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'itemize',exact:true}).click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Tab');
    assert.equal(await paper.locator('li').last().evaluate(li=>Boolean(li.parentElement.closest('li'))),true,
      'Tab nests a list item instead of inserting spaces');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await paper.locator('li').last().evaluate(li=>Boolean(li.parentElement.closest('li'))),false,
      'Shift+Tab lifts the list item back out');
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('li').count(),3);
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('li').count(),2,'Enter on an empty item leaves the list');
    assert.equal(await paper.evaluate(()=>document.querySelector('.ProseMirror').lastElementChild.tagName),'P');
    await page.getByRole('button',{name:'▦',exact:true}).click();
    await page.locator('.table-size-grid [data-rows="2"][data-cols="2"]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror table')?.dataset.booktabs==='true');
    assert.equal(await paper.locator('table').first().getAttribute('data-booktabs'),'true',
      'New tables default to booktabs rules');
    assert.equal(await paper.locator('table').first().getAttribute('data-columns'),'cc',
      'New tables default to centered content-width columns');
    await page.locator('[data-source-mode=split]').click();
    await page.locator('[data-source-mode=body]').click();
    const tableHistory=await paper.evaluate(element=>{
      const {editor}=element;
      const rows=()=>Array.from(element.querySelectorAll('table tr'),row=>row.cells.length);
      editor.commands.undo();
      const removed=rows();
      editor.commands.redo();
      const restored=rows();
      editor.commands.addRowAfter();
      editor.commands.addColumnAfter();
      const expanded=rows();
      editor.commands.undo();
      const withoutColumn=rows();
      editor.commands.undo();
      editor.commands.focus();
      return {removed,restored,expanded,withoutColumn,final:rows()};
    });
    assert.deepEqual(tableHistory,{
      removed:[],restored:[2,2],expanded:[3,3,3],withoutColumn:[2,2,2],final:[2,2],
    },'Table insertion, row insertion and column insertion undo separately after switching views');
    assert.equal(await paper.locator('table').first().getAttribute('data-columns'),'cc');
    await page.keyboard.type('A');
    await page.keyboard.press('Tab');
    await page.keyboard.type('B');
    const cells=await paper.locator('td').allTextContents();
    assert.ok(cells[0].includes('A') && cells[1].includes('B'),JSON.stringify(cells));
    await revealToolbar(page); await page.locator('[data-group=home]').click();
    await page.getByRole('button',{name:'↶',exact:true}).click();
    assert.ok(!(await paper.locator('td').allTextContents())[1].includes('B'));
    await page.getByRole('button',{name:'↷',exact:true}).click();
    assert.ok((await paper.locator('td').allTextContents())[1].includes('B'));
    // The center of a 2x2 grid is now a column resize target.
    await paper.locator('table td').first().hover();
    await page.locator('.table-select-handle').waitFor({state:'visible'});
    await page.locator('.table-select-handle').click();
    assert.equal(await page.evaluate(()=>document.querySelector('.ProseMirror').editor.state.selection.constructor.name.includes('CellSelection')),true,
      'The table handle selects the whole table');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('i');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror table')?.dataset.tableAlign==='center');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('r');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror table')?.dataset.tableAlign==='right');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('l');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror table')?.dataset.tableAlign==='left');
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.locator('[data-source-mode="source"]').click();
    const source=await page.locator('.tex-code .cm-content').innerText();
    assert.match(source,/\\begin\{tabular\}\{cc\}/);
    assert.match(source,/\\toprule/,'New tables export their top rule');
    assert.match(source,/\\midrule/,'New tables export a middle rule below the first row');
    assert.match(source,/\\bottomrule/,'New tables export their bottom rule');
    await page.locator('[data-source-mode="body"]').click();
    assert.ok(await paper.locator('table').count());
    await paper.locator('p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    const caretBounds=await page.evaluate(()=>{
      const selection=window.getSelection();
      const element=selection.focusNode.nodeType===1?selection.focusNode:selection.focusNode.parentElement;
      const bounds=element.getBoundingClientRect();
      return {x:bounds.x,y:bounds.y};
    });
    await page.keyboard.type('\\');
    await page.waitForFunction(()=>!document.querySelector('.command-menu').hidden);
    const completion=page.locator('.command-menu');
    await completion.evaluate(async menu=>{
      await Promise.allSettled(menu.getAnimations().map(animation=>animation.finished));
    });
    const initialBounds=await completion.boundingBox();
    const initialScroll=await page.evaluate(()=>document.querySelector('main').scrollTop);
    assert.ok(initialBounds.y>=caretBounds.y && initialBounds.x<caretBounds.x+80,
      'Completion appears below the text entry position: '+JSON.stringify({initialBounds,caretBounds}));
    for(let index=0;index<16;index++) await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.querySelector('main').scrollTop),initialScroll);
    await page.evaluate(()=>document.querySelector('.document-page').dispatchEvent(new Event('scroll')));
    await page.locator('.command-menu input').fill('quad');
    assert.deepEqual(await completion.boundingBox(),initialBounds,'Filtering must not move or resize completion');
    await page.keyboard.press('Escape');
    await page.keyboard.type('$\\');
    await page.locator('.command-menu input').fill('sqrt');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.waitForFunction(()=>{
      const fields=document.querySelectorAll('math-field');
      return fields[fields.length-1]?.value.includes('sqrt');
    });
    assert.match(await page.locator('math-field').last().evaluate(field=>field.value),/sqrt/);
    await page.locator('math-field').last().focus();
    await page.keyboard.type('\\');
    await page.waitForFunction(()=>!document.querySelector('.command-menu').hidden);
    const mathBounds=await completion.boundingBox();
    await completion.locator('input').fill('alpha');
    assert.deepEqual(await completion.boundingBox(),mathBounds);
    await completion.locator('input').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>{
      const fields=document.querySelectorAll('math-field');
      return fields[fields.length-1]?.value.includes('alpha');
    });
    assert.match(await page.locator('math-field').last().evaluate(field=>field.value),/alpha/);
    const importSource = async body => {
      await page.locator('input[type=file]').setInputFiles({
        name:'regression.tex',mimeType:'text/plain',
        buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n'),
      });
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    };
    const editorChord = async key => {
      await page.keyboard.press('ControlOrMeta+e');
      await page.keyboard.press(key);
    };
    await importSource('\\section{Last}');
    await paper.locator('h1').click();
    await page.keyboard.press(richLineEnd);
    for(let i=0;i<4;i++)await page.keyboard.press('Enter');
    await expect(paper.locator(':scope > p')).toHaveCount(4);
    await paper.locator(':scope > p').nth(1).click();
    await page.keyboard.insertText('中');
    await page.locator('[data-source-mode="source"]').click();
    const blankDraft=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.match(blankDraft,/\\section\{Last\}\\par\s*\\strut\{\}\\par\s*中\\par\s*\\strut\{\}\\par/);
    await page.locator('[data-source-mode="body"]').click();
    await page.locator('#file').setInputFiles({name:'blank.tex',mimeType:'text/plain',buffer:Buffer.from(blankDraft)});
    await paper.locator(':scope > p').first().click();
    await page.keyboard.type('A');
    await expect(paper.locator(':scope > p').first()).toHaveText('A');
    const rawCommand='\\custom{Sample}';
    await importSource([rawCommand,'Between.',rawCommand].join('\n\n'));
    const rawBlocks=paper.locator('pre[data-raw]');
    const secondBlock=rawBlocks.nth(1);
    await secondBlock.dblclick();
    const blockInput=secondBlock.locator('.cm-content');
    await expect(blockInput).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('\\custom{Changed}');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(secondBlock).toHaveAttribute('data-raw-source',JSON.stringify('\\custom{Changed}'));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(secondBlock).toHaveAttribute('data-raw-source',JSON.stringify(rawCommand));
    for(const mode of ['source','split']){
      await secondBlock.click({button:'right'});
      await page.locator('[data-command=open-block-'+mode+']').click();
      await expect(page.locator('.tex-code .cm-content')).toBeFocused();
      const selection=await page.locator('.tex-code .cm-content').evaluate(el=>el.ownerDocument.getSelection().toString());
      assert.equal(selection,rawCommand);
      await expect(page.locator('[data-source-mode='+mode+']')).toHaveAttribute('aria-pressed','true');
      await page.keyboard.insertText('\\custom{Second}');
      const lines=await page.locator('.tex-code .cm-line').allTextContents();
      assert.ok(lines.indexOf(rawCommand)<lines.indexOf('Between.')&&lines.indexOf('\\custom{Second}')>lines.indexOf('Between.'));
      await page.keyboard.press('ControlOrMeta+z');
      await page.locator('[data-source-mode=body]').click();
    }
    await secondBlock.click({button:'right'});
    await page.locator('[data-command=edit-block-inline]').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('discard');
    await page.keyboard.press('Escape');
    await expect(secondBlock).toHaveAttribute('data-raw-source',JSON.stringify(rawCommand));
    for (const body of [rawCommand+'\\par '+rawCommand,'\\begin{center}\n'+rawCommand+'\n\n'+rawCommand+'\n\\end{center}']) {
      await importSource(body);
      await secondBlock.dblclick();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText('\\custom{Second}');
      await page.keyboard.press('ControlOrMeta+Enter');
      await page.locator('[data-source-mode=source]').click();
      const source=await page.locator('.tex-code .cm-line').allTextContents();
      assert.ok(source.join('\n').includes(body.slice(0,body.lastIndexOf(rawCommand))+'\\custom{Second}'+body.slice(body.lastIndexOf(rawCommand)+rawCommand.length)));
      await page.locator('[data-source-mode=body]').click();
    }
    await importSource('Mode before');
    await page.locator('[data-source-mode="source"]').click();
    await page.locator('.tex-code .cm-line').filter({hasText:'Mode before'}).click();
    await page.keyboard.press('Home');await page.keyboard.press('Shift+End');await page.keyboard.insertText('Mode after');
    await page.locator('[data-source-mode="body"]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('Mode after'));
    await paper.locator('p').click();
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('Mode before'));
    await page.keyboard.press('ControlOrMeta+y');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('Mode after'));
    await importSource('Alpha beta gamma delta epsilon.\n\nAlpha beta gamma delta epsilon.');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror > p').length===2 &&
      document.querySelector('.ProseMirror > p').textContent.startsWith('Alpha'));
    await verifyCaretMotion(page,paper);
    await verifySelectionGeometry(page,paper,importSource);
    await importSource('\\[x\\]\n\nLast line');
    await paper.locator('p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+PageUp');
    await page.waitForFunction(()=>document.querySelector('.math-display')?.classList.contains('math-selected') ||
      document.querySelector('.document-selection [data-selection-object]'));
    assert.equal(await page.evaluate(()=>document.getSelection().anchorNode?.textContent),'Last line',
      'Shift+PageUp extends the range from the original caret past the leading formula');
    await importSource('Shortcut sample');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Shortcut sample');
    await paper.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+e');
    assert.equal(await paper.locator('math-field').count(),0,'Ctrl+E alone waits for a second stroke');
    await page.keyboard.press('Escape');
    await page.keyboard.type('!');
    assert.equal(await paper.locator('code').count(),0,'Ctrl+E no longer toggles inline code');
    await page.keyboard.press('ControlOrMeta+f');
    await page.waitForFunction(()=>document.activeElement?.closest('.math-display'));
    assert.equal(await paper.locator('.math-display math-field').evaluate(field=>field.value),'');
    await importSource('\\section{First}\n\n\\subsection{Child}\n\n\\subsubsection{Detail}\n\n\\section*{Unnumbered}\n\n'
      + 'Paragraph before the next section.\n\n'.repeat(45) + '\\section{Second}\n\n'
      + 'Paragraph after the second section.\n\n'.repeat(45));
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1').length===3);
    assert.deepEqual(await paper.locator('[data-section-number]').evaluateAll(nodes=>nodes.map(node=>node.dataset.sectionNumber)),['1','1.1','1.1.1','2']);
    assert.equal(await paper.locator('h1').nth(1).getAttribute('data-section-number'),null);
    await page.waitForFunction(()=>['H1','H2','H3'].every(label=>
      [...document.querySelectorAll('.space-overlay text')].some(node=>node.textContent===label)));
    const headingLabels=await page.evaluate(()=>[...document.querySelectorAll('.space-overlay text')]
      .map(node=>node.textContent).filter(text=>/^H\d$/.test(text)));
    assert.equal(headingLabels.length,5);
    assert.deepEqual([...new Set(headingLabels)].sort(),['H1','H2','H3'],
      'Headings get H_n margin marks');
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    await page.getByRole('button',{name:/^(大纲|Outline)$/}).click();
    const outlinePanel=page.locator('#document-outline');
    assert.equal(await outlinePanel.isVisible(),true);
    assert.equal(await outlinePanel.locator('.document-outline-list button').count(),5);
    const secondHeading=paper.locator('h1').last();
    await secondHeading.evaluate(node=>node.closest('main').scrollBy({top:node.getBoundingClientRect().top-24,behavior:'instant'}));
    const viewport=await secondHeading.evaluate(node=>{
      const pane=node.closest('main'),ribbon=document.querySelector('header .ribbon');
      const bar=ribbon.getBoundingClientRect(),sheet=node.closest('.document-page');
      const layers=document.elementsFromPoint((bar.left+bar.right)/2,bar.bottom-4);
      const ribbonIndex=layers.indexOf(ribbon),paperIndex=layers.findIndex(el=>sheet.contains(el));
      const style=getComputedStyle(ribbon);
      const sample=document.createElement('canvas').getContext('2d');
      sample.fillStyle=style.backgroundColor;
      sample.fillRect(0,0,1,1);
      return {scrolled:pane.scrollTop,clippedBelowRibbon:ribbonIndex>=0 && paperIndex<0 &&
        pane.getBoundingClientRect().top>=bar.bottom-1,
        alpha:sample.getImageData(0,0,1,1).data[3],blur:style.backdropFilter};
    });
    assert.ok(viewport.scrolled>0 && viewport.clippedBelowRibbon && viewport.alpha>0 && viewport.alpha<255 &&
      viewport.blur.includes('blur('),JSON.stringify(viewport));
    assert.equal(await secondHeading.evaluate(node=>node.getBoundingClientRect().top <
      document.querySelector('header .floating-toolbar').getBoundingClientRect().bottom),true);
    await outlinePanel.getByRole('button',{name:/Second$/}).click();
    await secondHeading.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await secondHeading.evaluate(node=>node.getBoundingClientRect().top >=
      document.querySelector('header .floating-toolbar').getBoundingClientRect().bottom),true,
      'Outline target clears the toolbar');
    assert.equal(await paper.evaluate(element=>element.editor.state.selection.$from.parent.type.name==='heading'
      && element.editor.state.selection.$from.parent.textContent==='Second'),true,'Outline navigation moves the rich-text caret');
    assert.equal(await outlinePanel.getByRole('button',{name:/Second$/}).getAttribute('aria-current'),'true');
    await page.locator('[data-source-mode=split]').click();
    await page.evaluate(()=>document.dispatchEvent(new Event('lineae-open-outline')));
    await page.waitForFunction(()=>document.querySelector('#document-outline [data-heading-position]'));
    await outlinePanel.getByRole('button',{name:/First$/}).click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='First');
    assert.equal(await page.evaluate(()=>document.querySelector('.tex-code .cm-activeLine')?.textContent.includes('\\section{First}')),true,
      'Outline navigation in Split keeps source and rich preview on the same heading');
    await page.locator('[data-source-mode=body]').click();
    await page.locator('#sidebar-outline > summary').click();
    assert.equal(await outlinePanel.isVisible(),false);
    await page.locator('#project-toggle').click();

    await importSource('Before\n\n\\[x\\]\n\nAfter');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > .math-display'));
    await paper.locator(':scope > p').last().click();
    await page.keyboard.press('End');
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'itemize',exact:true}).click();
    assert.deepEqual(await paper.locator(':scope > *').evaluateAll(nodes=>nodes.map(node=>node.tagName)),['P','DIV','UL']);
    assert.equal(await paper.locator('ul').textContent(),'After');
    await page.waitForFunction(()=>[...document.querySelectorAll('.space-overlay text')].some(node=>node.textContent==='L1'));
    const toggles=await page.locator('math-field').evaluate(field=>
      [...field.shadowRoot.querySelectorAll('[part="menu-toggle"],[part="virtual-keyboard-toggle"]')]
        .map(toggle=>getComputedStyle(toggle).display));
    assert.ok(toggles.length>=2 && toggles.every(value=>value==='none'));
    assert.equal(await page.locator('.math-drag-handle').getAttribute('draggable'),'true');

    await importSource('\\begin{tabular}{ll}\n & \\\\\n & \\\\\n\\end{tabular}');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror table')));
    const box=await paper.locator('table').boundingBox();
    await page.mouse.dblclick(box.x+10,box.y+box.height+36);
    await page.keyboard.type('Below table');
    assert.equal(await paper.locator(':scope > p').last().textContent(),'Below table');
    assert.ok(!(await paper.locator('table').textContent()).includes('Below table'));
    await paper.locator(':scope > p').last().click({button:'right'});
    const context=page.locator('.editor-context-menu');
    assert.equal(await context.isVisible(),true);
    assert.equal(await context.evaluate(menu=>document.activeElement===menu),true,'Opening the menu leaves every command unselected');
    assert.equal(await context.locator('button').first().evaluate(button=>getComputedStyle(button).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.equal(await context.getByRole('separator').count(),3,'History, clipboard, formatting and references have separate groups');
    const contents=context.locator('[data-command=table-of-contents]');
    assert.equal(await contents.locator('span').evaluate(label=>label.scrollWidth===label.clientWidth),true,'The full contents command fits on one line');
    await page.keyboard.press('ArrowUp');
    assert.equal(await contents.evaluate(button=>document.activeElement===button),true,'Arrow Up starts at the last enabled command');
    await page.keyboard.press('ArrowDown');
    assert.equal(await context.locator('button:not(:disabled)').first().evaluate(button=>document.activeElement===button),true);
    // Reopen while the first menu is still scaled down, then check the final bounds.
    await context.evaluate(menu=>{for(const animation of menu.getAnimations()){animation.pause();animation.currentTime=0;}});
    await page.keyboard.press('Escape');
    assert.equal(await context.isVisible(),false);
    await paper.locator(':scope > p').last().evaluate(node=>node.dispatchEvent(
      new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:innerWidth-1,clientY:innerHeight-1})));
    assert.equal(await context.evaluate(menu=>{
      for(const animation of menu.getAnimations())animation.finish();
      const bounds=menu.getBoundingClientRect();
      return bounds.left>=8&&bounds.top>=8&&bounds.right<=innerWidth-8&&bounds.bottom<=innerHeight-8;
    }),true,'The context menu stays inside the viewport from a corner');
    await page.keyboard.press('Tab');
    assert.equal(await context.isVisible(),false);
    const paragraphBelowTable=paper.locator(':scope > p').last();
    await paragraphBelowTable.click({button:'right'});
    await context.getByRole('separator').first().click();
    assert.equal(await context.isVisible(),false,'One click on a menu separator dismisses it');
    await paragraphBelowTable.click({button:'right'});
    await paragraphBelowTable.evaluate(node=>node.click());
    assert.equal(await context.isVisible(),false,'A click outside the menu dismisses it without a preceding pointer event');
    await paper.locator('td').first().click({button:'right'});
    assert.equal(await context.locator('[data-command="delete-table"]').isVisible(),true);
    await page.keyboard.press('Escape');

    const beforeZoom=Number(await page.locator('input[type=range]').inputValue());
    await paper.evaluate(element=>element.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,ctrlKey:true,bubbles:true,cancelable:true})));
    const afterZoom=Number(await page.locator('input[type=range]').inputValue());
    assert.ok(afterZoom-beforeZoom>=8 && afterZoom-beforeZoom<=12);
    const pageGeometry=()=>page.locator('.document-page').evaluate(sheet=>({
      width:sheet.getBoundingClientRect().width,
      height:sheet.getBoundingClientRect().height,
      bodyWidth:sheet.querySelector('#editor').getBoundingClientRect().width,
      titleWidth:sheet.querySelector('#document-meta').getBoundingClientRect().width,
    }));
    const zoomedGeometry=await pageGeometry();
    await page.keyboard.press('ControlOrMeta+0');
    assert.equal(Number(await page.locator('input[type=range]').inputValue()),100,'Ctrl+0 restores document zoom in prose');
    const naturalGeometry=await pageGeometry();
    for(const dimension of Object.keys(naturalGeometry)) {
      assert.ok(Math.abs(zoomedGeometry[dimension]/naturalGeometry[dimension]-afterZoom/100)<0.01,dimension+' must scale with the paper');
    }
    assert.equal(await page.locator('input[type=range]').inputValue(),'100');
    const footerZoom = await page.evaluate(() => {
      const control = document.querySelector('input[type=range]');
      const before = Number(control.value);
      document.querySelector('footer.document-status').dispatchEvent(
        new WheelEvent('wheel',{deltaY:-40,ctrlKey:true,bubbles:true,cancelable:true}));
      return { before, after: Number(control.value) };
    });
    assert.ok(footerZoom.after > footerZoom.before,
      'Trackpad zoom over the status bar drives the document zoom');
    await page.keyboard.press('ControlOrMeta+0');
    const pinchZoom = await page.evaluate(() => {
      for (let step = 0; step < 10; step += 1) {
        window.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,cancelable:true}));
      }
      return Number(document.querySelector('input[type=range]').value);
    });
    assert.equal(pinchZoom,104,'Small web pinch deltas accumulate at 150% of the previous speed');
    await page.keyboard.press('ControlOrMeta+0');
    await page.keyboard.down('Control');
    try {
      await paper.evaluate(element=>element.dispatchEvent(
        new WheelEvent('wheel',{deltaY:-25,ctrlKey:true,bubbles:true,cancelable:true})));
      assert.equal(await page.locator('input[type=range]').inputValue(),'106','Ctrl+wheel keeps the previous speed for small deltas');
    } finally {
      await page.keyboard.up('Control');
    }
    await page.keyboard.press('ControlOrMeta+0');
    assert.equal(await paper.evaluate(element=>element.dispatchEvent(
      new WheelEvent('wheel',{deltaY:-25,bubbles:true,cancelable:true}))),true,'Plain wheel keeps its default action');
    assert.equal(await page.locator('input[type=range]').inputValue(),'100','Plain wheel does not zoom');
    await page.keyboard.press('ControlOrMeta+-');
    assert.equal(await page.locator('input[type=range]').inputValue(),'90');
    await page.keyboard.press('ControlOrMeta+=');
    assert.equal(await page.locator('input[type=range]').inputValue(),'100');

    await importSource('Start $x$ end\n\nDestination');
    const formula=page.locator('math-field');
    await formula.click();
    await formula.evaluate(field=>{field.focus();field.executeCommand('moveToMathfieldEnd');});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.type('sin');
    assert.equal(await formula.evaluate(field=>field.value),'xsin');
    await page.keyboard.type('_');
    await page.waitForTimeout(30);
    await page.keyboard.type('_');
    assert.match(await formula.evaluate(field=>field.value),/\\_/);
    await page.waitForTimeout(30);
    for (const key of ['a','_','2']) {
      await page.keyboard.type(key);
      // Deliver a late input notification for the base while the subscript is empty.
      if(key==='_')await formula.evaluate(field=>field.dispatchEvent(
        new InputEvent('input',{bubbles:true,inputType:'insertText',data:'a'})));
      await page.waitForTimeout(30);
    }
    assert.match(await formula.evaluate(field=>field.value),/a_\{?2/);
    await formula.evaluate(field=>field.executeCommand('moveToMathfieldEnd'));
    await formula.focus();
    await page.keyboard.type('\\');
    await completion.locator('input').fill('in');
    await completion.locator('input').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\in'));
    assert.match(await formula.evaluate(field=>field.value),/\\in(?!fty|t)/);
    // A blank subscript survives the command palette: the chosen command has to
    // land inside the subscript, not at the base level.
    await formula.evaluate(field=>{field.value='a';field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();field.position=field.lastOffset;});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.waitForFunction(()=>document.querySelector('.command-menu')?.hidden===true);
    await page.keyboard.type('_');
    await page.keyboard.type('\\');
    await completion.locator('input').fill('lambda');
    await completion.locator('input').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\lambda'));
    assert.match(await formula.evaluate(field=>field.value),/a_\{?\\lambda/,
      'Command completion keeps the subscript: '+await formula.evaluate(field=>field.value));
    await formula.click({button:'right'});
    await context.locator('[data-command="display-style"]').click();
    assert.match(await formula.evaluate(field=>field.value),/^\\displaystyle/);
    await page.waitForFunction(()=>/Inline math/.test(document.querySelector('.environment-tag')?.textContent||''));
    assert.match(await page.locator('.environment-tag').textContent(),/Inline math/);

    await formula.evaluate(field=>{field.value='';field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();});
    await formula.click();
    await page.keyboard.type('\\');await completion.locator('input').fill('matrix');await completion.locator('input').focus();await page.keyboard.press('Enter');
    assert.ok(!(await formula.evaluate(field=>field.value)).includes('&'));
    const initialPlaceholders=(await formula.evaluate(field=>field.value)).match(/\\placeholder\{\}/g)?.length??0;
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'＋ Row',exact:true}).click();
    assert.match(await formula.evaluate(field=>field.value),/\\\\/);
    const rowPlaceholders=(await formula.evaluate(field=>field.value)).match(/\\placeholder\{\}/g)?.length??0;
    assert.ok(rowPlaceholders>initialPlaceholders,'Adding a row adds placeholder boxes: '+rowPlaceholders);
    await page.getByRole('button',{name:'＋ Column',exact:true}).click();
    assert.match(await formula.evaluate(field=>field.value),/&/);
    const columnPlaceholders=(await formula.evaluate(field=>field.value)).match(/\\placeholder\{\}/g)?.length??0;
    assert.ok(columnPlaceholders>rowPlaceholders,'Adding a column adds placeholder boxes: '+columnPlaceholders);
    await page.waitForFunction(expected=>document.querySelector('math-field')?.shadowRoot.querySelectorAll('.ML__cmr').length===expected,columnPlaceholders);
    const placeholderBoxes=await formula.evaluate(field=>[...field.shadowRoot.querySelectorAll('.ML__cmr')].map(element=>{
      const rect=element.getBoundingClientRect();
      return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    }));
    assert.ok(placeholderBoxes.length>=2,'Matrix exposes placeholder boxes: '+placeholderBoxes.length);
    assert.equal(placeholderBoxes.length,columnPlaceholders,'Every matrix placeholder has a visible box');
    const caretRanges=[];
    for(const box of placeholderBoxes.slice(0,2)) {
      await page.mouse.click(box.x,box.y);
      caretRanges.push(await formula.evaluate(field=>field.selection.ranges));
    }
    assert.notDeepEqual(caretRanges[0],caretRanges[1],'Each placeholder box receives its own caret: '+JSON.stringify(caretRanges));
    await page.keyboard.type('Q');
    const matrixValue=await formula.evaluate(field=>field.value);
    assert.match(matrixValue,/Q/);
    assert.equal(matrixValue.match(/\\placeholder\{\}/g)?.length??0,columnPlaceholders-1,'Typing replaces the clicked placeholder: '+matrixValue);
    const beforeRowChord=matrixValue;
    await formula.click();
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('r');
    const afterRowChord=await formula.evaluate(field=>field.value);
    assert.ok(afterRowChord.split(/\\\\/).length>beforeRowChord.split(/\\\\/).length,'Ctrl+E R adds a matrix row');
    const matrixCell = () => formula.evaluate(field=>{
      let atom=field._mathfield.model.at(field.position);
      while (atom?.parent && !Array.isArray(atom.parentBranch)) atom=atom.parent;
      return atom?.parentBranch;
    });
    const beforeColumnCell=await matrixCell();
    assert.ok(Array.isArray(beforeColumnCell),'The caret is inside a matrix cell before inserting a column');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('c');
    const afterColumnChord=await formula.evaluate(field=>field.value);
    assert.ok((afterColumnChord.match(/&/g)??[]).length>(afterRowChord.match(/&/g)??[]).length,'Ctrl+E C adds a matrix column');
    assert.deepEqual(await matrixCell(),beforeColumnCell,'Adding a column leaves the caret in its original cell');
    const placeholderWarning=new Promise(resolve=>page.once('dialog',async dialog=>{resolve(dialog.message());await dialog.dismiss();}));
    await revealToolbar(page); await page.locator('[data-group=files]').click();await page.locator('#download').click();
    assert.match(await placeholderWarning,/placeholders|占位符/,'Export warns before dropping unfinished formula placeholders');

    // A second matrix in the same formula must not receive the box: the old
    // implementation rewrote the whole field from the first matrix it found.
    const firstMatrix='\\begin{pmatrix}a & \\\\c & d\\end{pmatrix}';
    await formula.evaluate((field,latex)=>{field.value=latex;field.dispatchEvent(new Event('input',{bubbles:true}));},
      firstMatrix+' + \\begin{pmatrix}a & b\\\\c & d\\end{pmatrix}');
    await formula.evaluate(field=>{
      const model=field._mathfield.model;
      const arrays=[];
      for(let i=0;i<=field.lastOffset;i++)
        for(let atom=model.at(i);atom;atom=atom.parent)
          if(atom.type==='array'&&atom.parent?.type==='root'&&!arrays.includes(atom)) arrays.push(atom);
      arrays.sort((left,right)=>model.offsetOf(left)-model.offsetOf(right));
      field.focus();
      field.position=model.offsetOf(arrays[1].branch([0,0])[0]);
    });
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'＋ Column',exact:true}).click();
    const splitMatrices=await formula.evaluate(field=>field.value);
    const [leftMatrix,rightMatrix]=splitMatrices.split('+');
    assert.ok(!leftMatrix.includes('\\placeholder{}'),'Adding a column leaves the first matrix alone: '+splitMatrices);
    assert.match(rightMatrix,/\\placeholder\{\}/,'The new column lands in the caret matrix: '+splitMatrices);

    await importSource('设函数 $f(x)$，对于任意 $x$，都有结论。');
    await page.waitForFunction(()=>document.querySelectorAll('.math-glue').length===2);
    const glued=await page.evaluate(()=>[...document.querySelectorAll('.math-glue')]
      .every(element=>element.previousElementSibling?.hasAttribute('data-math')));
    assert.ok(glued,'A word joiner glues punctuation to the preceding formula');

    // A split/join maps the paragraph decoration away while the text signature
    // is unchanged, so the layout cache must not skip the restoring pass.
    await paper.locator(':scope > p').last().click();
    await page.keyboard.press('End');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.hasAttribute('data-tex-paragraph'));
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.hasAttribute('data-tex-paragraph'),
      null,{timeout:4000});
    assert.notEqual(await paper.locator(':scope > p').first().evaluate(p=>getComputedStyle(p).whiteSpace),
      'break-spaces','Backspace after Enter restores the TeX line breaks');

    await importSource('First $x$ end\n\nDestination');
    await formula.click();
    await page.locator('.math-drag-handle').hover();
    await page.locator('.math-drag-handle').dragTo(paper.locator(':scope > p').last(),{targetPosition:{x:40,y:10}});
    assert.equal(await formula.count(),1,'Drag moves rather than duplicates formula');
    assert.equal(await paper.locator(':scope > p').last().locator('math-field').count(),1,'Formula lands in target paragraph');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await paper.locator(':scope > p').first().locator('math-field').count(),1,'Undo restores dragged formula');
    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await paper.locator(':scope > p').last().locator('math-field').count(),1,'Redo moves formula again');
    await formula.click();
    await formula.evaluate(field=>field.executeCommand('moveToMathfieldEnd'));
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.type('//');
    const literals=await formula.evaluate(field=>field.value);
    assert.ok(literals.includes('/') && !literals.includes('frac'),literals);
    await revealToolbar(page); await page.locator('[data-group=home]').click();
    await paper.locator(':scope > p').first().click({clickCount:3,position:{x:4,y:8}});
    const alignButton=label=>page.locator('[data-ribbon-group=paragraph] button[aria-label="'+label+'"]');
    assert.equal(await alignButton('Justify').getAttribute('aria-pressed'),'true','Unspecified paragraph uses LaTeX default justification');
    assert.equal(await alignButton('Align left').getAttribute('aria-pressed'),'false');
    await page.locator('.ribbon select[data-format-attribute="fontSize"]').selectOption('18pt');
    assert.equal(await page.locator('.ribbon select[data-format-attribute="fontSize"]').inputValue(),'18pt');

    const fixtures={
      'text/text-paragraphs.tex':'Same paragraph, new line.',
      'text/text-escaped.tex':'Backslash: \\',
      'text/text-emphasis.tex':'emphasized',
      'text/text-comments.tex':'Visiblejoined.',
      'text/text-unicode.tex':'中文段落：数学论文。',
      'headings/headings-levels.tex':'Detail',
      'headings/headings-starred.tex':'Aside',
      'headings/headings-short-title.tex':'A longer section title',
      'headings/headings-label-ref.tex':'See Section',
      'headings/headings-toc.tex':'More text.',
    };
    for(const [file,expected] of Object.entries(fixtures)) {
      await page.locator('input[type=file]').setInputFiles({
        name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/'+file),
      });
      await page.waitForFunction(text=>document.querySelector('.ProseMirror').textContent.includes(text),expected);
      assert.equal(await paper.locator('pre[data-raw]').count(),0,file+' should not fall back to raw');
    }
    await page.locator('input[type=file]').setInputFiles({
      name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/headings/headings-levels.tex'),
    });
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1,.ProseMirror h2,.ProseMirror h3').length===3);
    await page.locator('input[type=file]').setInputFiles({
      name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/headings/headings-starred.tex'),
    });
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1[data-numbered="false"]').length===1);
    await page.locator('input[type=file]').setInputFiles({
      name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/headings/headings-short-title.tex'),
    });
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1[data-short-title="Short"]').length===1);
    assert.ok(await paper.locator('.toc-block').count(),'contents block is editable');
    await paper.locator('.toc-entry').first().click();
    assert.equal(await paper.evaluate(element=>element.editor.state.selection.$from.parent.type.name==='heading'
      && element.editor.state.selection.$from.parent.textContent==='A longer section title'),true,'Contents entries navigate to their heading');
    await page.locator('input[type=file]').setInputFiles({
      name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/headings/headings-label-ref.tex'),
    });
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1[data-label="sec:target"]').length===1);
    assert.equal(await paper.locator('.ref-node').count(),1,'reference is an editable atom');
    assert.equal(await paper.locator('.ref-node').textContent(),'1');
    assert.equal(await paper.locator('.ref-node').getAttribute('title'),null,'References use the shared tooltip');
    assert.match(await paper.locator('.ref-node').getAttribute('data-tooltip'),/\\ref\{sec:target\}/);
    await paper.locator('.ref-node').dispatchEvent('mousedown',{ctrlKey:true,bubbles:true,cancelable:true});
    assert.equal(await paper.evaluate(element=>element.editor.state.selection.$from.parent.type.name==='heading'
      && element.editor.state.selection.$from.parent.textContent.includes('Target')),true,'Ctrl+click follows a cross-reference');
    await page.locator('input[type=file]').setInputFiles({
      name:'align.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\\begin{align}\n\\mathbf{x} &= 1 \\\\\n\\end{align}\n\\end{document}\n'),
    });
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror .math-display')));
    assert.equal(await paper.locator('pre[data-raw]').count(),0,'align environment should parse');
    const alignField=page.locator('.ProseMirror math-field').last();
    assert.match(await alignField.evaluate(field=>field.value),/\\begin\{aligned\}/);
    assert.match(await alignField.evaluate(field=>field.value),/\\mathbf\{x\}/);
    await alignField.click();
    await alignField.evaluate(field=>field.focus());
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await editorChord('c');
    const alignment=await alignField.evaluate(field=>({
      displayed:field.value, source:field.closest('[data-math-view]').dataset.latex,
    }));
    assert.match(alignment.source,/\\begin\{align\}[\s\S]*&[\s\S]*&[\s\S]*&/,
      'Ctrl+E C adds another alignment pair: '+JSON.stringify(alignment));

    const moreFixtures={
      'lists/lists-itemize.tex':'Plum',
      'lists/lists-enumerate.tex':'Gamma',
      'lists/lists-nested.tex':'Inner B',
      'lists/lists-description.tex':'Outputs.',
      'lists/lists-paragraphs.tex':'Second paragraph in the same item.',
      'tables/tables-basic.tex':'3',
      'tables/tables-alignment.tex':'Longer left',
      'tables/tables-multicolumn.tex':'Combined',
      'tables/tables-booktabs.tex':'Value',
      'tables/tables-paragraph-cell.tex':'Short text.',
    };
    for(const [file,expected] of Object.entries(moreFixtures)) {
      await page.locator('input[type=file]').setInputFiles({
        name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/'+file),
      });
      await page.waitForFunction(text=>document.querySelector('.ProseMirror').textContent.includes(text),expected);
      assert.equal(await paper.locator('pre[data-raw]').count(),0,file+' should not fall back to raw');
    }
    const loadFixture=async file=>page.locator('input[type=file]').setInputFiles({
      name:'fixture.tex',mimeType:'text/plain',buffer:await readFile('tests/fixtures/tex-compat/'+file),
    });
    await loadFixture('lists/lists-nested.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol ul').length===1);
    await loadFixture('lists/lists-description.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror dd[data-term="Domain"]').length===1);
    await loadFixture('tables/tables-multicolumn.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror td[colspan="2"]').length===1);
    await loadFixture('tables/tables-booktabs.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror table[data-booktabs="true"]').length===1);
    await loadFixture('tables/tables-paragraph-cell.tex');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror table')?.getAttribute('data-columns')==='p{3cm}l');
    await importSource('\\begin{tabular}{lc}\n\\multirow{2}{*}{A} & B \\\\\n & C \\\\\n\\end{tabular}');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror td[rowspan="2"]'));
    assert.equal(await paper.locator('pre[data-raw]').count(),0,'Basic multirow tables remain visually editable');
    await loadFixture('lists/lists-paragraphs.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li p').length===2);

    await loadFixture('lists/lists-enumerate.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol li').length===3);
    await page.locator('.ProseMirror ol li').first().click();
    await revealToolbar(page); await page.locator('[data-group=format]').click();
    await page.getByRole('button',{name:'a.',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ol')?.getAttribute('data-label-style')==='lower-alpha');
    await page.getByRole('button',{name:'甲',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ol')?.getAttribute('data-label-style')==='cjk-heavenly-stem');

    await loadFixture('lists/lists-itemize.tex');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ul li').length===3);
    await page.locator('.ProseMirror ul li').first().click();
    await revealToolbar(page); await page.locator('[data-group=format]').click();
    await page.getByRole('button',{name:'•',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.editor-dialog')));
    await page.locator('.editor-dialog input').fill('◦');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ul')?.getAttribute('data-marker')==='◦');

    await importSource(String.raw`\begin{enumerate}
\setlength{\itemsep}{0.9em}
\setlength{\parskip}{3pt}
\item First item: $f(x)=x^2$.
\item Second item.
\end{enumerate}`);
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol li').length===2);
    assert.equal(await paper.locator('pre[data-raw]').count(),0,'Kernel list lengths stay visually editable');
    const literalList=await paper.locator('ol').evaluate(list=>{
      const items=[...list.querySelectorAll(':scope > li')];
      const style=getComputedStyle(list),itemStyle=getComputedStyle(items[0]);
      return {
        fontSize:parseFloat(itemStyle.fontSize),
        itemsep:parseFloat(style.getPropertyValue('--list-itemsep'))||0,
        parsep:parseFloat(style.getPropertyValue('--list-parsep'))||0,
        gap:parseFloat(getComputedStyle(items[1]).marginBlockStart)||0,
      };
    });
    assert.ok(Math.abs(literalList.itemsep-0.9*literalList.fontSize)<.6,
      'Literal itemsep follows the XeLaTeX em length: '+JSON.stringify(literalList));
    assert.ok(Math.abs(literalList.parsep-3*96/72.27)<.6,
      'Literal parskip controls the effective paragraph glue');
    assert.ok(Math.abs(literalList.gap-literalList.itemsep-literalList.parsep)<.6,
      'Literal itemsep+parskip sets the item gap');
    await paper.locator('ol li').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ol li')?.textContent.includes('edited'));
    await page.locator('[data-source-mode="source"]').click();
    await page.locator('.tex-code .cm-content').waitFor();
    const literalSource=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.ok(literalSource.includes('\\setlength{\\itemsep}{0.9em}'),'Editing preserves the length declaration');
    assert.ok(literalSource.includes('First item:')&&literalSource.includes('edited'),'Editing updates the list item');
    const listSource=['\\documentclass{article}','\\begin{document}','','\\begin{enumerate}',
      '\\setlength{\\itemsep}{0.9em}','\\item First item:iuiu ','','\\item Second item: iuiuiu ',
      '','\\end{enumerate}','','\\end{document}'].join('\n');
    const sourceEditor=page.locator('.tex-code .cm-content');
    await sourceEditor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(listSource);
    await page.locator('[data-source-mode="body"]').click();
    await paper.locator('ol li p').last().click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('ol li').count(),3);
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('ol li').count(),2);
    assert.equal(await paper.evaluate(el=>el.editor.state.selection.$from.depth),1);
    const refused=page.locator('#status:visible').filter({hasText:/round-trip|无损回写/});
    assert.equal(await refused.count(),0);
    await page.keyboard.insertText('正文');
    assert.equal(await paper.locator(':scope > p').last().innerText(),'正文');
    assert.equal(await refused.count(),0);
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator(':scope > p').count(),2,'The paragraph after the list can split independently');
    await page.keyboard.insertText('Tail');
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.equal(await paper.locator(':scope > p').last().innerText(),'Tail');
    assert.equal(await refused.count(),0);
    await page.locator('[data-source-mode="source"]').click();
    const listDraft=await sourceEditor.evaluate(el=>el.cmView.view.state.doc.toString());
    assert.ok(listDraft.startsWith(listSource.slice(0,listSource.indexOf('\\end{document}'))));
    assert.match(listDraft,/\\end\{enumerate\}\s+\\strut\{\}\\par\s+Tail\s+\\end\{document\}/);
    await page.locator('[data-source-mode="body"]').click();

    await importSource('\\begin{itemize}\n\\item One\n\\item Two\n\\item Three\n\\end{itemize}');
    await paper.evaluate(element=>{
      const positions=[];element.editor.state.doc.descendants((node,position)=>{if(node.type.name==='listItem')positions.push(position);});
      const last=element.editor.state.doc.nodeAt(positions[2]);
      element.editor.commands.setTextSelection({from:positions[1]+1,to:positions[2]+last.nodeSize-1});
    });
    await revealToolbar(page); await page.locator('[data-group=format]').click();
    await page.getByRole('button',{name:/^(列表降一级|Indent list item)$/}).click();
    assert.equal(await paper.locator('ul > li:first-child > ul > li').count(),2,'A contiguous multi-item selection indents together');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await paper.locator('ul > li:first-child > ul').count(),0,'One undo restores the multi-item list level');

    await importSource('Plain line');
    await page.locator('.ProseMirror > p').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await page.waitForTimeout(40);
    assert.equal(await paper.locator('ol').count(),0,'A single space must not start a list');

    await importSource('Before fence');
    await paper.locator(':scope > p').filter({hasText:/^Before fence$/}).click();
    await page.keyboard.press('End');
    await page.keyboard.type('```');
    await paper.locator('pre code').waitFor();
    assert.equal(await paper.locator('math-field').count(),0,'Code fences keep math fields out of the paragraph');
    assert.equal(await paper.locator('pre code').count(),1,'Triple backtick opens one code block');
    assert.equal(await paper.locator(':scope > p').filter({hasText:/^Before fence$/}).count(),1,
      'Triple backtick preserves the preceding paragraph without a stray backtick or code mark');

    await importSource('Code fence');
    const codeFenceParagraph = paper.locator(':scope > p').filter({ hasText: /^Code fence$/ });
    await expect(codeFenceParagraph, 'The imported document should contain exactly one Code fence paragraph').toHaveCount(1);
    await codeFenceParagraph.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Alt+c');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror pre code')));
    await page.keyboard.type('rust');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror pre')?.getAttribute('data-language')==='rust');
    assert.equal(await paper.locator('pre code').textContent(),'','A code block can accept a typed language name');
    assert.equal(await paper.locator('pre').evaluate(element=>getComputedStyle(element).fontFamily.includes('monospace')),true,
      'Code blocks use a monospace font');
    await page.keyboard.type('```');
    assert.equal(await paper.locator('pre code').textContent(),'```','Backticks inside code blocks remain literal');
    assert.equal(await paper.locator('math-field').count(),0,'Typing backticks inside code does not insert a formula');

    await importSource('\\begin{enumerate}\n\\item Outer\n\\begin{enumerate}\n\\item Inner\n\\end{enumerate}\n\\end{enumerate}');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol ol li').length===1);
    await page.waitForFunction(()=>['E1','E2'].every(label=>
      [...document.querySelectorAll('.space-overlay text')].some(node=>node.textContent===label)));
    await paper.locator('ol ol li').click();
    const caretInList=()=>page.evaluate(()=>Boolean((window.getSelection().anchorNode?.nodeType===3
      ? window.getSelection().anchorNode.parentElement
      : window.getSelection().anchorNode)?.closest?.('li')));
    await page.keyboard.press('Control+j');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol li').length===2);
    assert.equal(await caretInList(),true,'Ctrl+J leaves the current list level');
    await page.keyboard.press('Control+Shift+j');
    await page.waitForTimeout(20);
    assert.equal(await caretInList(),false,'Ctrl+Shift+J leaves every enclosing list');

    // lstlisting now requires a verified listings provider; verbatim still
    // owns the editable literal code-block path without a package declaration.
    await importSource('\\begin{verbatim}\ncode\n\\end{verbatim}');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror pre code')));
    await paper.locator('pre code').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.press('Control+Shift+j');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').lastElementChild.tagName==='P');
    assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('ProseMirror')),true,
      'Ctrl+Shift+J leaves a code block like Ctrl+J');

    await importSource('\\begin{enumerate}\n\\item Alone\n\\end{enumerate}');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol li').length===1);
    await paper.locator('ol li').click();
    await page.keyboard.press('End');
    const listStyle=await page.locator('.ProseMirror ol').getAttribute('data-label-style');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('t');
    await page.waitForFunction(previous=>{
      const list=document.querySelector('.ProseMirror ol');
      return list && list.getAttribute('data-label-style')!==previous;
    },listStyle);
    assert.notEqual(await page.locator('.ProseMirror ol').getAttribute('data-label-style'),listStyle,
      'Ctrl+E T cycles list numbering');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ol li p')?.textContent==='Alone    ');
    assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('ProseMirror')),true,
      'Tab in a single-item list appends four spaces without losing focus');

    await importSource('Whole paragraph indentation.');
    await page.locator('.ProseMirror > p').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.waitForTimeout(30);
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.dataset.indent==='false');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.dataset.indent==='true');
    assert.equal(await page.evaluate(()=>window.getSelection().toString()),'Whole paragraph indentation.',
      'Tab and Shift+Tab keep the paragraph selected');

    const selectRange=async (start,length)=>{
      await page.locator('.ProseMirror > p').click();
      await page.keyboard.press('Home');
      for (let index=0;index<start;index++) await page.keyboard.press('ArrowRight');
      await page.keyboard.down('Shift');
      for (let index=0;index<length;index++) await page.keyboard.press('ArrowRight');
      await page.keyboard.up('Shift');
      await page.waitForTimeout(30);
    };
    await importSource('Partial selection replacement.');
    await selectRange(8,9);
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>/^Partial {6}replacement\.$/.test(document.querySelector('.ProseMirror > p')?.textContent||''));
    await importSource('Partial selection replacement.');
    await selectRange(8,9);
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='Partial  replacement.');

    await importSource('First margin paragraph.\n\nSecond margin paragraph.');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror > p').length===2);
    const margin=await page.evaluate(()=>{
      const paper=document.querySelector('.ProseMirror');
      const rect=paper.getBoundingClientRect();
      const [first,second]=paper.querySelectorAll(':scope > p');
      return {x:rect.left-8,first:first.getBoundingClientRect().toJSON(),second:second.getBoundingClientRect().toJSON()};
    });
    await page.mouse.move(margin.x,margin.first.top+margin.first.height*.8);
    await page.mouse.down();
    await page.mouse.move(margin.x,margin.second.top+margin.second.height*.3,{steps:4});
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>getSelection().toString().replace(/\s+/g,' ').trim()),
      'First margin paragraph. Second margin paragraph.','Left-margin drag selects whole paragraphs');
    assert.match(await page.evaluate(()=>getComputedStyle(document.querySelector('.document-page'),'::before').cursor),
      /^url\(/,'The left page margin shows the selection arrow cursor');
    assert.deepEqual(await page.evaluate(async () => {
      const cursor = getComputedStyle(document.querySelector('.document-page'),'::before').cursor;
      const url = cursor.slice(4,cursor.indexOf(')')).replace(/^["']|["']$/g,'');
      return new Promise(done => {
        const image = new Image();
        image.onload = () => done([image.naturalWidth,image.naturalHeight]);
        image.onerror = () => done(null);
        image.src = url;
      });
    }),[16,16],'The original right-arrow margin cursor is decodable');
    assert.equal(await page.locator('header .brand-logo').count(),0,'The editor header has no logo');

    await importSource('\\begin{enumerate}\n\\item Highlighted item\n\\item Plain item\n\\end{enumerate}');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror ol li').length===2);
    await paper.locator('ol li').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror ol li')?.classList.contains('list-item-selected'));
    const marker=await page.evaluate(()=>{
      const item=document.querySelector('.ProseMirror ol li.list-item-selected');
      return getComputedStyle(item,'::before').backgroundColor;
    });
    assert.ok(marker && marker!=='rgba(0, 0, 0, 0)','The selected list item marker gets a pale highlight: '+marker);

    await importSource(['\\begin{enumerate}[start=8]','\\item Eight','\\item[Custom] Labelled',
      '\\item Nine','\\begin{itemize}','\\item Nested bullet','\\end{itemize}',
      '\\end{enumerate}'].join('\n'));
    const items=paper.locator('ol > li');
    assert.deepEqual(await items.evaluateAll(nodes=>nodes.map(node=>
      node.hasAttribute('data-item-label')?node.dataset.itemLabel:getComputedStyle(node).counterSet)),
      ['lineae-item 8','Custom','lineae-item 9']);
    const widths=await items.evaluateAll(nodes=>[nodes[0],nodes[2],nodes[2].querySelector('li')].map(node=>
      parseFloat(getComputedStyle(node,'::before').width)));
    assert.ok(widths.every(width=>width>0),'Ordered and nested bullet markers have visible ink boxes');

    await importSource('Rapid caret');
    await paper.locator(':scope > p').click();
    await page.keyboard.press('End');
    await page.keyboard.type('abcdefghij',{delay:15});
    const caretGap=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
      const caret=document.querySelector('.document-caret');
      const native=document.getSelection().getRangeAt(0).getBoundingClientRect();
      resolve(Math.abs(caret.getBoundingClientRect().left-native.left));
    })));
    assert.ok(caretGap<3,'Rapid typing leaves the painted caret at the input position');

    await page.evaluate(()=>{
      window.__savedText='';
      window.__savePickerCalls=0;
      window.__saveAsOptions=null;
      window.showSaveFilePicker=async options=>{
        const call=++window.__savePickerCalls;
        if(call>1)window.__saveAsOptions=options;
        return {
          name:call===1?'first.tex':'copy.tex',
          createWritable:async()=>({write:async text=>{window.__savedText=text;},close:async()=>{}}),
        };
      };
    });
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>window.__savedText.includes('\\documentclass'));
    await page.locator('.document-status-save').waitFor({state:'hidden'});
    assert.match(await page.evaluate(()=>window.__savedText),/\\documentclass/,'Ctrl+S saves to the local file');
    assert.equal(await page.evaluate(()=>window.__savePickerCalls),1,'Ctrl+S reuses the existing handle');

    await revealToolbar(page); await page.locator('[data-group=files]').click();
    await page.locator('[data-tool=saveAs]').click();
    await page.waitForFunction(()=>window.__savePickerCalls===2);
    await page.locator('.document-status-save').waitFor({state:'hidden'});
    await page.waitForFunction(()=>window.__savedText.includes('\\documentclass'));
    assert.equal(await page.evaluate(()=>window.__savePickerCalls),2,'Save as opens a new picker');
    assert.equal(await page.evaluate(()=>window.__saveAsOptions?.suggestedName),'first.tex','Save as suggests the current file name');
    assert.equal(await page.locator('#status').isHidden(),false,'Save as reports success in the status bar');

    await importSource('\\begin{tabular}{ll}\nA & B \\\\\nC & D \\\\\n\\end{tabular}');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror table')));
    const cell=page.locator('.ProseMirror td').first();
    const cellBox=await cell.boundingBox();
    await page.mouse.move(cellBox.x+2,cellBox.y+cellBox.height-2);
    await page.waitForFunction(()=>{const button=document.querySelector('.table-insert-row');return button&&!button.hidden;});
    const rowsBefore=await page.locator('.ProseMirror table tr').count();
    await page.locator('.table-insert-row').click();
    assert.equal(await page.locator('.ProseMirror table tr').count(),rowsBefore+1,'Hover button inserts a table row');

    const columnCell=page.locator('.ProseMirror td').first();
    const columnBox=await columnCell.boundingBox();
    await page.mouse.move(columnBox.x+columnBox.width-2,columnBox.y+2);
    await page.waitForFunction(()=>{const button=document.querySelector('.table-insert-column');return button&&!button.hidden;});
    const columnsBefore=await page.locator('.ProseMirror table tr').first().locator('td,th').count();
    await page.locator('.table-insert-column').click();
    await page.waitForFunction(count=>document.querySelectorAll('.ProseMirror table tr:first-child td,.ProseMirror table tr:first-child th').length>count,columnsBefore);

    await importSource('Before $x$ after');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror math-field')));
    await paper.locator('p').first().click({position:{x:2,y:8}});
    await page.keyboard.down('Shift');
    for(let index=0;index<12;index++)await page.keyboard.press('ArrowRight');
    await page.keyboard.up('Shift');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror .math-selected').length>0);

    await importSource('Paragraph');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror p').length===1);
    await paper.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('$');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.type('\\');
    await page.waitForFunction(()=>!document.querySelector('.command-menu').hidden);
    await page.locator('.command-menu input').fill('matrix');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const matrixField=page.locator('.ProseMirror math-field').last();
    await matrixField.click({button:'right'});
    await context.locator('[data-command="matrix-bmatrix"]').click();
    assert.match(await matrixField.evaluate(field=>field.value),/\\begin\{bmatrix\}/,'Matrix delimiters can be changed');

    await importSource('Paragraph');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror p').length===1);
    await paper.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('Anchor');
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    await page.getByRole('button',{name:'label',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.editor-dialog')));
    await page.locator('.editor-dialog input').fill('sec:new');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror .label-node')));

    await page.getByRole('button',{name:'ref',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.editor-dialog')));
    await page.locator('.editor-dialog input').fill('sec:new');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror .ref-node')));

    await page.getByRole('button',{name:'title',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.editor-dialog')));
    await page.locator('.editor-dialog input').fill('My Title');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.getByRole('button',{name:'author',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.editor-dialog')));
    await page.locator('.editor-dialog input').fill('Me');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('#document-meta .doc-title')?.textContent==='My Title');
    assert.equal(await page.locator('#document-meta .doc-author').textContent(),'Me');

    await paper.locator('p').last().click({position:{x:8,y:8}});
    await page.keyboard.press('End');
    await page.keyboard.type('\\');
    await page.waitForFunction(()=>!document.querySelector('.command-menu').hidden);
    await page.locator('.command-menu input').fill('title');
    assert.ok(await page.locator('#complete-title').count(),'Typing backslash offers document commands');
    await page.keyboard.press('Escape');

    await page.keyboard.type('$\\');
    await page.locator('.command-menu input').fill('Gamma');
    assert.equal(await page.locator('.command-candidates button').first().getAttribute('id'),'complete-Gamma');
    await page.locator('.command-menu input').fill('gamma');
    assert.equal(await page.locator('.command-candidates button').first().getAttribute('id'),'complete-gamma');
    await page.keyboard.press('Escape');
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.locator('[data-source-mode="source"]').click();
    const editedSource=(await page.locator('.tex-code .cm-content').innerText()).replace('\\end{document}','Unsaved regression text\n\\end{document}');
    await page.locator('.tex-code .cm-content').fill(editedSource);
    await page.locator('[data-source-mode="body"]').click();
    assert.equal(await page.evaluate(()=>{
      const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;
    }),true,'Switching views must not mark edits as saved');
    await importSource('$\\begin{pmatrix}a\\end{pmatrix}+\\begin{pmatrix}b\\end{pmatrix}$');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('b'));
    const siblingMath=page.locator('math-field');
    await siblingMath.click();
    await siblingMath.evaluate(field=>{
      for(let i=0;i<field.lastOffset;i++) {
        if(field.getValue(i,i+1)==='b') {field.position=i+1;break;}
      }
      field.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,composed:true,clientX:400,clientY:300}));
    });
    await context.locator('[data-command="matrix-bmatrix"]').click();
    assert.match(await siblingMath.evaluate(field=>field.value),/\\begin\{pmatrix\}a\\end\{pmatrix\}.*\\begin\{bmatrix\}b\\end\{bmatrix\}/,'Only the matrix containing the caret changes');
    await importSource('Fonts');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent==='Fonts');
    await paper.locator('p').click();await page.keyboard.press('End');
    await page.keyboard.type('$\\');
    await page.locator('.command-menu input').fill('mathbb');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    assert.equal(await page.locator('math-field').evaluate(field=>field.value),'','Font command must not insert default text');
    await page.keyboard.type('R');
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\mathbb\{R\}/);
    await page.locator('math-field').evaluate(field=>field.executeCommand('selectAll'));
    await page.keyboard.type('\\');
    await page.locator('.command-menu input').fill('mathbf');await page.keyboard.press('Enter');
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\mathbf\{R\}/,'Formatting preserves selected content');
    await page.locator('math-field').evaluate(field=>new Promise(resolve=>requestAnimationFrame(()=>{field.focus();resolve();})));
    await page.keyboard.press('ControlOrMeta+z');
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\mathbb\{R\}/,'Undo restores original math font');
    assert.equal(await page.locator('math-field').count(),1,'Undo keeps the formula node');
    assert.match(await paper.textContent(),/Fonts/,'Undo keeps preceding text');
    await page.keyboard.press('ControlOrMeta+y');
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\mathbf\{R\}/,'Redo restores math font');
    const bodyCommand=async name=>{
      await importSource('Commands');
      await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent==='Commands');
      await paper.locator('p').click();
      await page.keyboard.press('End');
      await page.keyboard.type('$\\');
      await page.locator('.command-menu input').fill(name);
      await page.keyboard.press('Enter');
      await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
      return page.locator('math-field').last();
    };
    const fractionField=await bodyCommand('frac');
    assert.equal(await fractionField.evaluate(field=>getComputedStyle(field).outlineStyle),'none');
    assert.equal(await fractionField.evaluate(field=>getComputedStyle(field).getPropertyValue('--contains-highlight-background-color').trim()),'transparent');
    await page.keyboard.type('1');
    assert.match(await fractionField.evaluate(field=>field.value),/^\\displaystyle\s*\\frac\{1\}\{\\placeholder\{\}\}$/,'Command insertion puts the caret inside the first placeholder');
    const accentField=await bodyCommand('hat');
    await page.keyboard.type('R');
    assert.equal(await accentField.evaluate(field=>field.value),'\\displaystyle\\hat{R}','Accent command takes the next typed character');
    const textField=await bodyCommand('text');
    await page.keyboard.type('R');
    assert.equal(await textField.evaluate(field=>field.value),'\\displaystyle\\text{R}','Text command keeps its command and replaces the sentinel');
    await page.keyboard.press('Control+j');
    assert.equal(await page.evaluate(()=>document.activeElement?.tagName),'MATH-FIELD');
    await page.keyboard.type('+2');
    assert.match(await textField.evaluate(field=>field.value),/\\text\{R\}\s*\+2/,'Math input resumes after leaving text');
    const operatorField=await bodyCommand('operatorname');
    await page.keyboard.type('R');
    assert.equal(await operatorField.evaluate(field=>field.value),'\\displaystyle\\operatorname{R}','Operator name takes the next typed character');
    const scriptField=await bodyCommand('mathscr');
    await page.keyboard.type('x');
    assert.equal(await scriptField.evaluate(field=>field.value),'\\displaystyle \\mathscr{x}','Script style applies to the next typed character');
    const spaceField=await bodyCommand('mathbb');
    await page.keyboard.press('Space');
    assert.equal(await spaceField.evaluate(field=>field.value),'\\displaystyle \\space','Space inserts a math space');
    assert.ok(await spaceField.evaluate(field=>[...field.shadowRoot.querySelectorAll('.ML__mediumspace')].every(element=>getComputedStyle(element).backgroundColor!=='rgba(0, 0, 0, 0)')),'Space gets a visible marker');
    for(const name of ['int','sum']){
      const operand=await bodyCommand(name);
      await operand.evaluate(field=>{
        const clipboardData=new DataTransfer();
        clipboardData.setData('text/plain','ab');
        field.shadowRoot.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true,composed:true}));
      });
      await expect(operand).toHaveJSProperty('value','\\displaystyle\\'+name+'\\mathord{ab}');
    }
    const displayField=await bodyCommand('sum');
    assert.equal(await displayField.evaluate(field=>field.value),'\\displaystyle\\sum\\mathord{\\placeholder{}}');
    await displayField.click({button:'right'});
    await context.locator('[data-command="display-style"]').click();
    assert.equal(await displayField.evaluate(field=>field.value),'\\sum\\mathord{\\placeholder{}}');
    await displayField.click({button:'right'});
    await page.waitForFunction(()=>!document.querySelector('.editor-context-menu').hidden);
    await context.locator('[data-command="display-style"]').click();
    assert.match(await displayField.evaluate(field=>field.value),/\\displaystyle[\s\S]*\\sum\\mathord\{\\placeholder\{\}\}/,'Display style applies to the operator and its operand slot');
    await displayField.focus();
    await page.keyboard.type('\\');
    await page.waitForFunction(()=>!document.querySelector('.command-menu').hidden);
    await page.locator('.command-menu input').fill('prod');
    await page.locator('.command-menu input').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>{
      const field=document.querySelector('math-field');
      return field?.value.includes('\\prod')&&field.shadowRoot.querySelectorAll('.ML__op-symbol.ML__large-op').length===2;
    });
    assert.equal(await displayField.evaluate(field=>[...field.shadowRoot.querySelectorAll('.ML__op-symbol.ML__large-op')].length),2,'Display style applies to later input');
    await importSource('$\\mathbf{x+y}$');
    await page.waitForFunction(()=>document.querySelector('math-field'));
    const boldField=page.locator('math-field').first();
    await boldField.click();
    await boldField.evaluate(field=>field.focus());
    await page.waitForFunction(()=>document.activeElement?.matches('math-field[data-lineae-editing]'));
    assert.ok(await boldField.evaluate(field=>[...field.shadowRoot.querySelectorAll('.ML__mathbf')].every(element=>getComputedStyle(element).backgroundColor!=='rgba(0, 0, 0, 0)')),'Font commands highlight their content during editing');
    await importSource('$x+\\text{abc}+y$');
    await page.waitForFunction(()=>document.querySelector('math-field'));
    const textEnvField=page.locator('math-field').first();
    await textEnvField.click();
    await textEnvField.evaluate(field=>{
      field.focus();
      for(let i=0;i<=field.lastOffset;i++)if(field.getValue(i,i+1)==='c'){field.position=i+1;break;}
    });
    await textEnvField.focus();
    await page.keyboard.press('Control+j');
    assert.notEqual(await textEnvField.evaluate(field=>field.mode),'text','Ctrl+J leaves the text environment');
    await importSource('H\\textsuperscript{2}O and x\\textsubscript{1}');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror sup')&&document.querySelector('.ProseMirror sub'));
    assert.equal(await paper.locator('sup').textContent(),'2');
    assert.equal(await paper.locator('sub').textContent(),'1');
    const textScript=await paper.locator('p').evaluate(node=>({base:parseFloat(getComputedStyle(node).fontSize),script:parseFloat(getComputedStyle(node.querySelector('sup')).fontSize)}));
    assert.ok(Math.abs(textScript.script/textScript.base-.7)<.05,'Text scripts use the XeTeX script size');
    await importSource('中A中1中');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='中A中1中');
    await paper.locator('.tex-interchar-glue').first().waitFor({state:'attached'});
    const cjkSpacing=await page.evaluate(()=>{
      const paragraph=document.querySelector('.ProseMirror p');
      const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
      const chars=[];
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        for(let index=0;index<node.data.length;index++){
          const range=document.createRange();
          range.setStart(node,index);range.setEnd(node,index+1);
          const rect=range.getBoundingClientRect();
          if(rect.width)chars.push({char:node.data[index],left:rect.left,right:rect.right});
        }
      }
      return {spans:document.querySelectorAll('.ProseMirror .tex-interchar-glue').length,
        gaps:chars.slice(1).map((char,index)=>char.left-chars[index].right)};
    });
    assert.equal(cjkSpacing.spans,4,'CJK/Latin boundaries use the token inter-character glue');
    assert.ok(cjkSpacing.gaps.every(gap=>gap>=3),'CJK and Latin text keep the xeCJK gap: '+JSON.stringify(cjkSpacing));
    const fontSelect=page.locator('.ribbon select[data-format-attribute="fontFamily"]');
    assert.ok(await fontSelect.locator('option').count()>=10,'The toolbar offers a broad font list');
    const fontPreviews=await fontSelect.locator('option').evaluateAll(options=>options.map(option=>({
      value:option.value,font:option.style.fontFamily,
    })));
    assert.ok(fontPreviews.find(option=>option.value==='Georgia')?.font.includes('Georgia'),
      'Font options preview their own typeface');
    await importSource('Font preview');
    await revealToolbar(page); await page.locator('[data-group=home]').click();
    await paper.locator('p').click();
    await page.keyboard.press('ControlOrMeta+a');
    await fontSelect.selectOption('Georgia');
    assert.equal(await paper.locator('p').evaluate(paragraph=>[...paragraph.querySelectorAll('span')]
      .some(span=>getComputedStyle(span).fontFamily.includes('Georgia'))),true,
    'Choosing a font applies it immediately');
    await importSource('$x^2+y_1$');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('^2'));
    const mathScript=await page.locator('math-field').evaluate(field=>{
      const spans=[...field.shadowRoot.querySelectorAll('.ML__content span')].filter(element=>element.textContent&&!element.children.length);
      const base=spans.find(element=>element.textContent==='x');
      const script=spans.find(element=>element.textContent==='2');
      return parseFloat(getComputedStyle(script).fontSize)/parseFloat(getComputedStyle(base).fontSize);
    });
    assert.ok(Math.abs(mathScript-.7)<.02,'Math scripts use the XeTeX script size');
    await importSource('$x_{n_k}$');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='x_{n_{k}}');
    const nestedScript=await page.evaluate(()=>{
      const field=document.querySelector('math-field');
      const spans=[...field.shadowRoot.querySelectorAll('.ML__content span')].filter(element=>element.textContent&&!element.children.length);
      const size=text=>parseFloat(getComputedStyle(spans.find(element=>element.textContent===text)).fontSize);
      return {script:size('n')/size('x'),scriptscript:size('k')/size('x')};
    });
    assert.ok(Math.abs(nestedScript.script-.7)<.02&&Math.abs(nestedScript.scriptscript-.5)<.02,
      'Nested math scripts use the XeTeX 70% / 50% sizes: '+JSON.stringify(nestedScript));
    const typeArrow=async keys=>{
      await importSource('$ $');
      await page.waitForFunction(()=>document.querySelector('math-field'));
      const field=page.locator('math-field').last();
      await field.click();
      await field.evaluate(element=>{element.value='';element.position=0;});
      await field.focus();
      await page.keyboard.type(keys);
      return field;
    };
    for (const [keys,command] of [['<-','\\leftarrow'],['<->','\\leftrightarrow'],['=>','\\Rightarrow'],['<=','\\le'],['<=>','\\Leftrightarrow']]) {
      const field=await typeArrow(keys);
      assert.equal(await field.evaluate(element=>element.value),command,`${keys} becomes ${command}`);
    }
    let arrow=await typeArrow('<-');
    assert.equal(await arrow.evaluate(element=>element.value),'\\leftarrow');
    for (const command of ['\\downarrow','\\rightarrow','\\uparrow','\\leftarrow']) {
      await page.keyboard.press('Tab');
      await page.waitForFunction(expected=>document.querySelector('math-field')?.value===expected,command);
    }
    arrow=await typeArrow('<->');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\updownarrow');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\leftrightarrow');
    arrow=await typeArrow('=>');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\Uparrow');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\Leftarrow');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\Downarrow');
    await page.keyboard.press('Tab');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='\\Rightarrow');
    const inlineDisplay=await typeArrow('x');
    assert.equal(await inlineDisplay.evaluate(field=>field.value),'x');
    for (const [pattern,label] of [[/^\\displaystyle\s*\{?x\}?$/,'Ctrl+E T toggles displaystyle on'],[/^x$/,'Ctrl+E T toggles displaystyle off']]) {
      await page.keyboard.press('ControlOrMeta+e');
      await page.keyboard.press('t');
      await page.waitForFunction(source=>new RegExp(source).test(document.querySelector('math-field')?.value??''),pattern.source);
      assert.match(await page.locator('math-field').last().evaluate(field=>field.value),pattern,label);
    }
    await importSource('$ $');
    const integralField=page.locator('math-field').last();
    await integralField.click();
    await integralField.evaluate(field=>{field.value='';field.position=0;});
    await integralField.focus();
    await page.keyboard.type('\\');
    await page.locator('.command-menu input').fill('int');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\int'));
    await page.keyboard.press('Backspace');
    const operatorRange=await integralField.evaluate(field=>field.selection.ranges[0]);
    assert.ok(operatorRange && operatorRange[0]===0 && operatorRange[1]>1,
      'The first Backspace selects the operator and its empty body: '+JSON.stringify(operatorRange));
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='');
    assert.equal(await integralField.evaluate(field=>field.value),'','Deleting the selection removes the operator and its empty body');
    await importSource('\\begin{align}x &= y\\\\longname &= q\\end{align}');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\begin{aligned}'));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/x\s*&\s*=\s*y/,
      'Align environments render through MathLive aligned layout');
    await page.locator('[data-source-mode="source"]').click();
    const alignSource=await page.locator('.tex-code .cm-content').innerText();
    assert.match(alignSource,/\\begin\{align\}/,'Align source keeps its original environment');
    await page.locator('[data-source-mode="body"]').click();
    await importSource('Body text');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent==='Body text');
    assert.ok(await page.evaluate(()=>document.querySelector('.document-page > #document-meta')!==null),'Title and author render inside the page');
    const metaTitleNode=page.locator('#document-meta .doc-title');
    const metaAuthorNode=page.locator('#document-meta .doc-author');
    await metaTitleNode.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Regression title');
    await metaAuthorNode.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Regression author');
    await paper.locator('p').click();
    await page.waitForTimeout(100);
    assert.equal(await metaTitleNode.textContent(),'Regression title');
    assert.equal(await metaAuthorNode.textContent(),'Regression author');
    await page.waitForFunction(()=>['T','A'].every(label=>
      [...document.querySelectorAll('.space-overlay text')].some(node=>node.textContent===label)));
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.locator('[data-source-mode="source"]').click();
    const metaSource=await page.locator('.tex-code .cm-content').innerText();
    assert.match(metaSource,/\\title\{Regression title\}/,'Editing the title writes it back to the document properties');
    assert.match(metaSource,/\\author\{Regression author\}/,'Editing the author writes it back to the document properties');
    await page.locator('[data-source-mode="body"]').click();
    await page.locator('#language').evaluate(element=>{element.value='zh-CN';element.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(await page.locator('#project-open').textContent(),'打开工程');
    assert.equal(await page.locator('#project-new').textContent(),'新建工程');
    assert.equal(await page.locator('#project-new-empty').textContent(),'新建/打开工程');
    assert.equal(await page.locator('#project-open').evaluate(button=>button.closest('.ribbon > .tools')===document.querySelector('.ribbon > .tools')),true,
      'Open project is in the File panel');
    assert.equal(await page.locator('footer #project-open').count(),0,'Open project is not in the status bar');
    await revealToolbar(page); await page.locator('[data-group=home]').click();
    await page.getByRole('button',{name:'↶',exact:true}).hover();
    await page.waitForFunction(()=>document.querySelector('.lineae-tooltip')?.textContent.includes('撤销'));
    await page.locator('#language').evaluate(element=>{element.value='zh-Hant';element.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(await page.locator('#project-open').textContent(),'打開工程');
    assert.equal(await page.locator('[data-group=home]').textContent(),'主頁');
    assert.equal(await page.locator('.doc-title').getAttribute('data-placeholder'),'標題');
    assert.equal(await page.locator('.table-select-handle').getAttribute('aria-label'),'拖動移動表格，單擊選擇整表');
    assert.equal(await page.locator('.document-find [data-action=replace]').getAttribute('aria-label'),'替換');
    assert.equal(await page.locator('.tex-divider').getAttribute('aria-label'),'LaTeX / 預覽');
    await page.getByRole('button',{name:'↶',exact:true}).hover();
    await page.waitForFunction(()=>document.querySelector('.lineae-tooltip')?.textContent.includes('撤銷'));
    await page.locator('#language').evaluate(element=>{element.value='en';element.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(await page.locator('#project-open').textContent(),'Open project');
    assert.equal(await page.locator('#project-new').textContent(),'New project');
    await page.getByRole('button',{name:'↶',exact:true}).hover();
    await page.waitForFunction(()=>document.querySelector('.lineae-tooltip')?.textContent.includes('Undo'));
    await page.locator('#language').evaluate(element=>{element.value='zh-CN';element.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.locator('[data-group=home]').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.activeElement?.dataset.group),'insert','Toolbar tabs support arrow-key navigation');
    await page.getByRole('button',{name:/主题：/}).click();
    await page.getByRole('button',{name:/主题：/}).click();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark','Theme control applies the selected theme');
    await page.locator('[data-group=home]').click();
    for (const attribute of ['fontFamily','fontSize']) {
      const control=page.locator(`.ribbon .home-ribbon select[data-format-attribute="${attribute}"]:visible`);
      const popupColors=await control.evaluate(element=>{
        const option=getComputedStyle(element.querySelector('option:enabled:not(:checked,:hover,:focus-visible)'));
        return [option.backgroundColor,option.color];
      });
      assert.deepEqual(popupColors,['rgb(44, 44, 44)','rgb(237, 237, 237)'],
        `The ${attribute} menu uses Lineae's dark popup colors`);
    }
    await bodyCommand('frac');
    await page.keyboard.type('1');
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.locator('[data-source-mode="source"]').click();
    const exportedMath=await page.locator('.tex-code .cm-content').innerText();
    assert.match(exportedMath,/\\frac\{1\}\{\}/,'Editing placeholders do not leak into exported LaTeX');
    assert.ok(!exportedMath.includes('\\placeholder{}'),'Exported LaTeX has no MathLive placeholders');
    await page.locator('[data-source-mode="body"]').click();
    await importSource(String.raw`Lead $\mathbf{AB}+C$ tail`);
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('mathbf{AB}'));
    await paper.locator('p').click({position:{x:2,y:8}});
    await paper.locator('p').evaluate(paragraph=>{
      const math=paragraph.querySelector('[data-math-view]');
      const boundary=Array.from(paragraph.childNodes).indexOf(math);
      window.getSelection().collapse(paragraph,boundary);
    });
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('e');
    const chordField=page.locator('math-field');
    assert.ok(await chordField.evaluate(field=>document.activeElement===field &&
      field.shadowRoot.activeElement?.matches('[part~="keyboard-sink"]')),'The formula shortcut accepts keyboard input immediately');
    assert.ok(await chordField.evaluate(field=>field.position===field.lastOffset));
    await chordField.evaluate(field=>{field.position=1;});
    const chordZoom=await page.locator('input[type=range]').inputValue();
    await page.keyboard.press('Control+j');
    assert.equal(await page.locator('input[type=range]').inputValue(),chordZoom);
    assert.ok(await chordField.evaluate(field=>field.position>1 && field.position<field.lastOffset),'Ctrl+J leaves the style run without jumping to the formula end');
    const exitedPosition=await chordField.evaluate(field=>{const position=field.position;field.position=1;return position;});
    await page.keyboard.press('Control+j');
    assert.equal(await chordField.evaluate(field=>field.position),exitedPosition);
    await chordField.evaluate(field=>{field.executeCommand('moveToMathfieldEnd');});
    await page.keyboard.type('(x)');
    assert.match(await chordField.evaluate(field=>field.value),/\\left\(x\\right\)$/);
    await chordField.evaluate(field=>{field.executeCommand('selectAll');});
    await page.keyboard.type('\\');
    await page.locator('.command-menu input').fill('left');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.delimiter-ghost-slot');
    await page.keyboard.press('[');
    assert.equal(await page.locator('.delimiter-ghost-slot').first().textContent(),'[');
    assert.equal(await page.locator('[data-math-view] .delimiter-input-embedded').count(),0);
    assert.equal(await page.locator('.delimiter-ghost-slot').last().evaluate(slot=>slot.classList.contains('is-active')),true);
    const delimiterCaret=await page.locator('.delimiter-ghost-slot.is-active').evaluate(slot=>({
      content:getComputedStyle(slot,'::after').content,
      width:parseFloat(getComputedStyle(slot,'::after').width),
      nativeHidden:[...slot.getRootNode().host.shadowRoot.querySelectorAll('.ML__caret,.ML__text-caret,.ML__latex-caret')]
        .every(node=>getComputedStyle(node).visibility==='hidden'),
    }));
    assert.ok(delimiterCaret.content!=='none' && delimiterCaret.width>0 && delimiterCaret.nativeHidden,
      'The delimiter caret sits on the active colored slot: '+JSON.stringify(delimiterCaret));
    await page.keyboard.type(')');
    await page.waitForFunction(()=>/^\\left\[.*\\right\)$/.test(document.querySelector('math-field')?.value));
    assert.match(await chordField.evaluate(field=>field.value),/\\mathbf\{AB\}/,'Wrapping preserves selected math');
    await chordField.evaluate(field=>{field.focus();field.executeCommand('moveToMathfieldEnd');});
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('Shift+p');
    await page.keyboard.type('[');
    assert.match(await chordField.evaluate(field=>field.value),/\[$/,'Literal fence does not generate a pair');
    await importSource(String.raw`\LaTeX{} and \TeX{}`+'\n\n中文');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror .tex-logo-e').length===2);
    assert.equal(await paper.locator('p').first().textContent(),'LaTeX and TeX');
    assert.equal(await paper.locator('.tex-logo-a').textContent(),'a');
    const paragraphGap=await paper.locator('p').evaluateAll(([first,second])=>second.getBoundingClientRect().top-first.getBoundingClientRect().bottom);
    assert.ok(Math.abs(paragraphGap)<1,'Paragraphs have no extra vertical gap');
    await importSource('Find word and word.\n\n$z$');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Find word and word.');
    await paper.locator('p').first().click();
    await editorChord('f');
    const find=page.locator('.document-find');
    await find.locator('input').first().fill('word');
    assert.equal(await find.locator('output').textContent(),'1 / 2');
    assert.equal(await page.locator('.find-match').count(),2,'All matches are highlighted');
    assert.equal(await page.locator('.find-current').count(),1,'Current match is highlighted distinctly');
    await page.keyboard.press('Enter');
    assert.equal(await find.locator('output').textContent(),'2 / 2');
    assert.equal(await page.locator('.find-current').count(),1);
    await page.keyboard.press('Escape');
    assert.equal(await find.isVisible(),false);
    await page.locator('math-field').click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.press('ControlOrMeta+i');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\int'));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\int/);
    await page.keyboard.press('ControlOrMeta+f');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\frac'));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\frac/);
    assert.equal(await find.isVisible(),false);
    await page.keyboard.press('Control+Shift+m');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\begin{matrix}'));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\begin\{matrix\}/);
    for (const [shortcut,environment] of [['Control+m','pmatrix'],['Control+Alt+m','bmatrix'],['Control+Shift+Alt+m','Bmatrix']]) {
      await page.keyboard.press(shortcut);
      await page.waitForFunction(name=>document.querySelector('math-field')?.value.includes('\\begin{'+name+'}'),environment);
    }
    for (const [shortcut,operator] of [['Control+Shift+s','sum'],['ControlOrMeta+Shift+p','prod'],['ControlOrMeta+Shift+i','iint'],['ControlOrMeta+Shift+Alt+i','iiint'],['Alt+i','oint'],['Alt+Shift+i','oiint']]) {
      await page.keyboard.press(shortcut);
      await page.waitForFunction(name=>new RegExp('\\\\'+name+'\\s*\\\\mathord').test(document.querySelector('math-field')?.value),operator);
    }
    const beforeToolbarSum=await page.locator('math-field').first().evaluate(field=>field.value);
    const mathCount=await page.locator('math-field').count();
    await revealToolbar(page); await page.locator('[data-group=math]').click();
    await page.getByRole('button',{name:'sum',exact:true}).click();
    await page.waitForFunction(previous=>document.querySelector('math-field')?.value!==previous,beforeToolbarSum);
    assert.equal(await page.locator('math-field').count(),mathCount,'The sum button edits the active formula');
    const missingTooltips=await page.evaluate(()=>[...document.querySelectorAll('.ribbon button')]
      .filter(button=>!button.dataset.tooltipZh&&!button.dataset.tooltip)
      .map(button=>button.textContent.trim()||button.getAttribute('aria-label')));
    assert.deepEqual(missingTooltips,[],'Every toolbar button has a tooltip');
    await importSource(String.raw`\begin{tabular}{lc}
A & B \\
\end{tabular}`);
    await paper.locator('td').first().click();
    await revealToolbar(page); await page.locator('[data-group=table]').click();
    const mergeButton=page.getByRole('button',{name:/^(合并|Merge)$/});
    await mergeButton.hover();
    const tooltip=page.locator('.lineae-tooltip');
    await page.waitForTimeout(150);
    assert.equal(await tooltip.isVisible(),false,'Tooltips wait before appearing');
    await page.waitForTimeout(500);
    assert.equal(await tooltip.isVisible(),true);
    const tooltipText=await tooltip.textContent();
    assert.notEqual(tooltipText.toLowerCase(),'merge','Tooltips explain the control instead of repeating its label');
    const tooltipPlacement=await mergeButton.evaluate((button,tip)=>{
      const control=button.getBoundingClientRect(),label=tip.getBoundingClientRect();
      return {control:{top:control.top,bottom:control.bottom},label:{top:label.top,bottom:label.bottom}};
    },await tooltip.elementHandle());
    assert.ok(tooltipPlacement.label.bottom<=tooltipPlacement.control.top+.5||tooltipPlacement.label.top>=tooltipPlacement.control.bottom-.5,
      'Tooltip does not cover its control: '+JSON.stringify(tooltipPlacement));
    await page.mouse.move(0,0);
    assert.equal(await tooltip.isVisible(),false);
    await importSource(String.raw`\noindent Unindented`);
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p[data-indent="false"]')?.textContent==='Unindented');
    await paper.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('p').last().getAttribute('data-indent'),'false');
    await page.keyboard.press('ControlOrMeta+i');
    await page.keyboard.type('Indented');
    await page.keyboard.press('Enter');
    assert.equal(await paper.locator('p').last().getAttribute('data-indent'),'true');
    await importSource('Selection $abc$');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value==='abc');
    const selectionField=page.locator('math-field');
    await selectionField.click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await selectionField.evaluate(field=>field.executeCommand('moveToMathfieldStart'));
    await page.keyboard.press('Shift+ArrowRight');
    assert.equal(await selectionField.evaluate(field=>field.getValue(field.selection.ranges[0])),'a');
    const selectionBox=await selectionField.boundingBox();
    await page.mouse.move(selectionBox.x+2,selectionBox.y+selectionBox.height/2);
    await page.mouse.down();
    await page.mouse.move(selectionBox.x+selectionBox.width-2,selectionBox.y+selectionBox.height/2,{steps:10});
    await page.mouse.up();
    assert.ok(await selectionField.evaluate(field=>field.selection.ranges.some(([from,to])=>from!==to)),'Mouse drag creates a math selection');
    await selectionField.evaluate(field=>field.executeCommand('moveToMathfieldEnd'));
    await page.keyboard.type('\\\\');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\backslash'));
    await selectionField.click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await selectionField.evaluate(field=>field.executeCommand('moveToMathfieldEnd'));
    await page.keyboard.type('[x');
    assert.match(await selectionField.evaluate(field=>field.value),/(?:\[|\\lbrack)\s*x/);
    await page.keyboard.type('$');
    assert.match(await selectionField.evaluate(field=>field.value),/\\right\./,'Pending delimiter is invisible after leaving math');
    await importSource(String.raw`\includegraphics[width=0.5\linewidth]{plot.png}`);
    const imageNode=paper.locator('figure.document-image');
    const chooser=page.waitForEvent('filechooser');
    await imageNode.getByRole('button',{name:/plot\.png/}).click();
    await (await chooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=','base64')});
    await imageNode.locator('img').waitFor({state:'visible'});
    assert.ok(await imageNode.evaluate(figure=>{
      const editor=figure.closest('.ProseMirror');
      return Math.abs(figure.querySelector('.document-image-frame').offsetWidth-editor.clientWidth/2)<1;
    }),'The graphic uses half the TeX text width');
    await imageNode.click();
    await page.locator('.ribbon-tabs [data-group=image]').click();
    await page.locator('.image-tools .image-line select').first().selectOption('cm');
    await page.locator('.image-tools .image-line input').first().fill('6');
    await page.locator('.image-tools .image-line input').first().dispatchEvent('change');
    await page.waitForFunction(()=>{
      const frame=document.querySelector('figure.document-image .document-image-frame');
      return frame&&Math.abs(frame.offsetWidth-6*96/2.54)<1;
    });
    await importSource('');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='');
    await paper.locator('p').click();
    await page.keyboard.press('ControlOrMeta+Alt+c');
    await paper.locator('pre code').waitFor();
    await page.keyboard.type('return 42');
    assert.equal(await paper.locator('pre code').textContent(),'return 42');
    assert.equal(await paper.locator('pre .code-token-keyword').textContent(),'return');
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
    await page.locator('.editor-dialog input').fill('Python');
    await page.locator('.editor-dialog button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror pre code')?.classList.contains('language-Python'));
    await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
    await page.keyboard.press('Control+j');
    await paper.locator(':scope > p').waitFor();
    await page.keyboard.type('after');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='after');
    await page.keyboard.press('Enter');
    await page.keyboard.type('$$');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD' && document.activeElement.closest('.math-display') &&
      !document.activeElement._mathfield?.focusBlurInProgress);
    assert.deepEqual(await paper.evaluate(element=>Array.from(element.children).map(child=>child.matches('.math-display')?'math':child.tagName)),['PRE','P','math','P']);
    const integral=page.locator('math-field');
    await page.keyboard.press('ControlOrMeta+i');
    assert.equal(await integral.evaluate(field=>field._mathfield.model.at(field.position)?.command),'\\int',
      'Integral insertion leaves the caret on the operator side of the operand');
    // Keep the two limit keystrokes in one browser task so focus changes
    // between Playwright calls cannot move the caret into the integrand.
    const typeLimit=value=>integral.evaluate((field,value)=>{
      const keydown={bubbles:true,cancelable:true,composed:true};
      field.dispatchEvent(new KeyboardEvent('keydown',{...keydown,key:'_',code:'Minus',shiftKey:true}));
      field.dispatchEvent(new KeyboardEvent('keydown',{...keydown,key:value,code:value==='i'?'KeyI':'Digit0'}));
    },value);
    await typeLimit('i');
    await page.keyboard.press('Control+j');
    await integral.evaluate(field=>field.executeCommand('moveToMathfieldEnd'));
    await page.keyboard.press('ControlOrMeta+i');
    await integral.evaluate(field=>{
      const model=field._mathfield.model;
      for(let i=field.lastOffset;i>0;i--) if(model.at(i)?.command==='\\int'){field.position=i;break;}
    });
    await typeLimit('0');
    assert.match(await integral.evaluate(field=>field.value),/\\int_\{?i\}?[\s\S]*\\int_\{?0\}?/);
    assert.ok(!(await integral.evaluate(field=>field.value)).includes('\\space'));
    await importSource('alpha beta gamma');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='alpha beta gamma');
    await paper.locator('p').scrollIntoViewIfNeeded();
    const words=await paper.locator('p').evaluate(paragraph=>{
      const bounds=[];
      const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()) {
        for(const word of node.textContent.matchAll(/alpha|gamma/g)) {
          const range=document.createRange();range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);
          const rect=range.getBoundingClientRect();bounds.push({left:rect.left,right:rect.right,y:(rect.top+rect.bottom)/2});
        }
      }
      return bounds;
    });
    for (let index=0;index<words.length;index++) {
      if(index) await page.keyboard.down('ControlOrMeta');
      const word=words[index];
      await page.mouse.move(word.left+0.5,word.y);await page.mouse.down();
      await page.mouse.move(word.right-0.5,word.y,{steps:8});await page.mouse.up();
      if(index) await page.keyboard.up('ControlOrMeta');
      const selected=await page.evaluate(()=>window.getSelection().toString());
      assert.equal(selected,index?'gamma':'alpha',JSON.stringify(word));
    }
    await page.waitForFunction(()=>document.querySelectorAll('.lineae-multi-selected').length>=2);
    await page.waitForFunction(()=>document.querySelectorAll('.document-selection > span').length===2, null, {timeout:4000});
    await page.keyboard.press('Delete');
    assert.equal((await paper.locator('p').textContent()).trim(),'beta');
    await page.waitForFunction(()=>!document.querySelector('.document-selection > span'), null, {timeout:4000});
    await importSource('\\indent $x+y$ tail');
    await page.waitForFunction(()=>document.querySelector('math-field'));
    const inlineWidth=await page.locator('math-field').evaluate(field=>{
      const view=field.closest('[data-math-view]');
      const host=field.getBoundingClientRect(),base=field.shadowRoot.querySelector('.ML__base').getBoundingClientRect();
      return {viewLeft:view.getBoundingClientRect().left,hostLeft:host.left,host:host.width,base:base.width};
    });
    assert.ok(Math.abs(inlineWidth.host-inlineWidth.base)<1,'Inline math keeps no inherited indent gap: '+JSON.stringify(inlineWidth));
    assert.ok(inlineWidth.hostLeft-inlineWidth.viewLeft<1,'Inline math has no leading space: '+JSON.stringify(inlineWidth));
    const handlePlace=await page.locator('math-field').evaluate(field=>{
      const handle=field.closest('[data-math-view]').querySelector('.math-drag-handle');
      const f=field.getBoundingClientRect(),h=handle.getBoundingClientRect();
      return {fieldLeft:f.left,handleRight:h.right,handleTop:h.top,fieldTop:f.top};
    });
    const handleGap=handlePlace.fieldLeft-handlePlace.handleRight;
    assert.ok(handleGap>=1&&handleGap<=6,'Inline drag handle sits directly left of the formula: '+JSON.stringify(handlePlace));
    await page.locator('math-field').click();
    await page.evaluate(()=>{
      const paragraph=document.querySelector('.math-drag-handle').closest('p');
      const sample=()=>{const box=paragraph.getBoundingClientRect();return [box.top,box.height];};
      const baseline=sample();
      window.handleHoverGeometry={baseline,maxDelta:0};
      const observe=()=>{
        const trace=window.handleHoverGeometry;
        if(!trace)return;
        const [top,height]=sample();
        trace.maxDelta=Math.max(trace.maxDelta,Math.abs(top-baseline[0]),Math.abs(height-baseline[1]));
        requestAnimationFrame(observe);
      };
      observe();
    });
    await page.locator('.math-drag-handle').hover();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.lineae-tooltip').isVisible(),false,'Drag handle tooltip waits before appearing');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.lineae-tooltip').isVisible(),true);
    assert.equal(await page.locator('.lineae-tooltip').textContent(),'拖动公式');
    const handleTooltipPlacement=await page.evaluate(()=>{
      const handle=document.querySelector('.math-drag-handle').getBoundingClientRect();
      const tip=document.querySelector('.lineae-tooltip').getBoundingClientRect();
      return {handle:{top:handle.top,bottom:handle.bottom},tip:{top:tip.top,bottom:tip.bottom}};
    });
    assert.ok(handleTooltipPlacement.tip.bottom<=handleTooltipPlacement.handle.top+.5||handleTooltipPlacement.tip.top>=handleTooltipPlacement.handle.bottom-.5,
      'Drag handle tooltip does not cover the handle: '+JSON.stringify(handleTooltipPlacement));
    await page.mouse.move(0,0);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const hoverDelta=await page.evaluate(()=>{
      const delta=window.handleHoverGeometry.maxDelta;
      delete window.handleHoverGeometry;
      return delta;
    });
    assert.ok(hoverDelta<.5,'Hovering the formula handle must keep the paragraph on its baseline: '+hoverDelta);
    await importSource('Tail $x$');
    await page.waitForFunction(()=>document.querySelector('math-field')&&document.querySelector('.space-overlay text'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const parAfterMath=await page.evaluate(()=>{
      const page=document.querySelector('.document-page');
      const pageRect=page.getBoundingClientRect();
      const zoom=pageRect.width/page.offsetWidth||1;
      const mark=[...document.querySelectorAll('.space-overlay text')].find(node=>node.textContent==='¶');
      const field=document.querySelector('math-field').getBoundingClientRect();
      return { markX:Number(mark?.getAttribute('x')), fieldRight:(field.right-pageRect.left)/zoom };
    });
    assert.ok(parAfterMath.markX>=parAfterMath.fieldRight+1,'Paragraph mark follows the formula: '+JSON.stringify(parAfterMath));
    await paper.locator('.math-inline math-field').first().click();
    await page.keyboard.type('abc');
    await page.waitForFunction(initial=>{
      const field=document.querySelector('.math-inline math-field').getBoundingClientRect();
      const page=document.querySelector('.document-page'),rect=page.getBoundingClientRect();
      const mark=[...document.querySelectorAll('.space-overlay text')].find(node=>node.textContent==='¶');
      return (field.right-rect.left)*page.offsetWidth/rect.width>initial+5 &&
        mark?.getBoundingClientRect().left>field.right;
    },parAfterMath.fieldRight,{timeout:3000});
    await importSource('前 后');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='前 后');
    await paper.locator('p').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{
      const paragraph=document.querySelector('.ProseMirror p');
      const overlay=document.querySelector('.space-overlay');
      if(!overlay || paragraph.childElementCount!==0)return false;
      const range=document.createRange();
      range.setStart(paragraph.firstChild,1);range.setEnd(paragraph.firstChild,2);
      const page=document.querySelector('.document-page');
      const pageRect=page.getBoundingClientRect();
      const zoom=pageRect.width/page.offsetWidth||1;
      const rect=range.getBoundingClientRect();
      const left=(rect.left-pageRect.left)/zoom;
      const right=(rect.right-pageRect.left)/zoom;
      return [...overlay.querySelectorAll('circle')].some(circle=>{
        const x=Number(circle.getAttribute('cx'));
        return x>=left-1&&x<=right+1;
      });
    });
    await paper.locator('p').click();
    await page.keyboard.press('End');
    const documentCaret=page.locator('.document-caret');
    await documentCaret.waitFor();
    const cdp=await page.context().newCDPSession(page);
    const compose=(text, offset=text.length)=>cdp.send('Input.imeSetComposition',{text,selectionStart:offset,selectionEnd:offset});
    const waitForText=text=>page.waitForFunction(expected=>document.querySelector('.ProseMirror p')?.textContent===expected,text,{timeout:4000});
    const paragraphMark=page.locator('.space-overlay text').first();
    const initialMark=await paragraphMark.getAttribute('x');
    for (const [text,offset] of [['zhong',5],['zhongwen',5],['zhongwe',7]]) {
      await compose(text,offset);
      await waitForText('前 后'+text);
      await documentCaret.waitFor({state:'hidden'});
      assert.equal(await paper.evaluate(element=>document.activeElement===element &&
        getComputedStyle(element).caretColor!=='rgba(0, 0, 0, 0)'),true,'The IME owns the focused text caret during preedit');
    }
    assert.notEqual(await paragraphMark.getAttribute('x'),initialMark,'The paragraph mark follows preedit text');
    assert.equal(await page.evaluate(async()=>{
      let dot=document.querySelector('.space-overlay circle');
      let stable=0;
      for (let frame=0;frame<10;frame++) {
        await new Promise(requestAnimationFrame);
        const next=document.querySelector('.space-overlay circle');
        if (!next) return false;
        // Allow an in-flight DOM or resize notification from the last update.
        stable=next===dot ? stable+1 : 0;
        if (stable===3) return true;
        dot=next;
      }
      return false;
    }),true,'The space dot stays visible and idle while waiting for a candidate');

    const committed=await samplePaintedCaret(page,()=>cdp.send('Input.insertText',{text:'中文'}));
    assertPaintedEdit(committed,'前 后中文',-1,'IME commit');
    await compose('ce');
    await waitForText('前 后中文ce');
    await documentCaret.waitFor({state:'hidden'});
    await compose('');
    await waitForText('前 后中文');
    await documentCaret.waitFor();
    assert.equal(await documentCaret.evaluate(caret=>caret.getAnimations().some(a=>a.id==='lineae-caret-glide')),false,
      'Cancelling a candidate does not animate a text edit');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator('p').textContent(),'前 后中');
    const firstGlyph=await paper.locator('p').evaluate(paragraph=>{
      const range=document.createRange();
      range.setStart(paragraph.firstChild,0);range.setEnd(paragraph.firstChild,1);
      const box=range.getBoundingClientRect();
      return {x:box.left+box.width/4,y:box.top+box.height/2};
    });
    await page.mouse.click(firstGlyph.x,firstGlyph.y);
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.selection.$head.parentOffset===0);
    await page.keyboard.press('Delete');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.trimStart()==='后中');
    // Compose at the paragraph end even when TeX layout just split the
    // editable text into decorated runs after Delete.
    const paragraphEnd=await paper.locator('p').evaluate(paragraph=>{
      const view=paragraph.closest('.ProseMirror').editor.view;
      const end=view.posAtDOM(paragraph,paragraph.childNodes.length);
      const {left,top,bottom}=view.coordsAtPos(end,-1);
      return {x:left-1,y:(top+bottom)/2};
    });
    await page.mouse.click(paragraphEnd.x,paragraphEnd.y);
    await page.waitForFunction(()=>{
      const selection=document.querySelector('.ProseMirror').editor.state.selection;
      return selection.empty&&selection.$head.parentOffset===selection.$head.parent.content.size;
    },undefined,{timeout:4000});
    let literalText=await paper.locator('p').textContent();
    for (const symbol of ['\\','$','`','，']) {
      await compose('x');
      await waitForText(literalText+'x');
      await cdp.send('Input.insertText',{text:symbol});
      literalText+=symbol;
      await waitForText(literalText);
      assert.equal(await paper.evaluate(element=>document.activeElement===element),true,
        'Symbols committed by the IME stay in prose');
    }
    await cdp.detach();
    await importSource('\\section{First}\\label{sec:first}\n\nMark \\label{note} here and see \\ref{sec:first}');
    await page.waitForFunction(()=>document.querySelector('.label-node')&&document.querySelector('.ref-node'));
    assert.equal(await page.locator('.ref-node').textContent(),'1','References show only the resolved number');
    await importSource('\\section{First}\n\n\\subsection{Child}\n\nBody \\label{yes}.\n\n\\section{Second}\n\nSee \\ref{yes}.');
    await page.waitForFunction(()=>document.querySelector('.ref-node')?.textContent==='1.1');
    assert.equal(await page.locator('.ref-node').textContent(),'1.1','Inline label uses the most recent numbered section');
    await importSource('\\section{First}\\label{sec:first}\n\nMark \\label{note} here and see \\ref{sec:first}');
    await page.waitForFunction(()=>document.querySelector('.label-node')&&document.querySelector('.ref-node'));
    const labelPlacement=await page.evaluate(()=>{
      const label=document.querySelector('.label-node');
      const page=document.querySelector('.document-page');
      const content=document.querySelector('.ProseMirror');
      return { position:getComputedStyle(label).position, left:label.getBoundingClientRect().left, right:label.getBoundingClientRect().right, pageLeft:page.getBoundingClientRect().left, contentLeft:content.getBoundingClientRect().left };
    });
    assert.equal(labelPlacement.position,'absolute','Labels do not occupy text width');
    assert.ok(labelPlacement.left>=labelPlacement.pageLeft&&labelPlacement.right<=labelPlacement.contentLeft,'Labels sit in the left page margin: '+JSON.stringify(labelPlacement));
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    await page.getByRole('button',{name:'ref',exact:true}).click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.reference-dialog')));
    assert.match(await page.locator('.reference-dialog select').textContent(),/sec:first/,'Reference dialog lists existing labels');
    await page.locator('.reference-dialog select').selectOption('sec:first');
    await page.locator('.reference-dialog button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelectorAll('.ref-node').length===2);
    await importSource('Footnote here');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Footnote here');
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    await page.getByRole('button',{name:'fn',exact:true}).click();
    await page.locator('.page-footnote-input').fill('A note');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror .footnote-node')?.textContent==='1');
    await importSource('Citation here');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Citation here');
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    const [citationChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button',{name:'cite',exact:true}).click(),
    ]);
    await citationChooser.setFiles({name:'refs.bib',mimeType:'text/plain',buffer:Buffer.from('@article{knuth1984,title={Literate Programming},author={Knuth}}')});
    await page.waitForFunction(()=>Boolean(document.querySelector('.citation-dialog')));
    await page.locator('.citation-dialog select').selectOption('knuth1984');
    await page.locator('.citation-dialog button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror .cite-node')?.textContent.includes('knuth1984'));
    await importSource('alpha beta alpha');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='alpha beta alpha');
    await paper.locator('p').click();
    await editorChord('f');
    const findPanel=page.locator('.document-find');
    await findPanel.locator('input').first().fill('alpha');
    await findPanel.locator('.document-find-row input').fill('gamma');
    await findPanel.locator('[data-action="replace-all"]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='gamma beta gamma');
    await page.keyboard.press('Escape');
    // The find input keeps focus, so ProseMirror's own scrollIntoView is a
    // no-op. Jumping to a match must still bring the visible page to it.
    await importSource(Array.from({length:90},(_,i)=>'Paragraph '+(i+1)+'.').join('\n\n')+'\n\nNEEDLE at the end.');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror p').length>=90);
    await page.evaluate(()=>{document.querySelector('.ProseMirror').editor.commands.setTextSelection(1);document.querySelector('main').scrollTop=0;});
    await paper.locator('p').first().click();
    await editorChord('f');
    await findPanel.locator('input').first().fill('NEEDLE');
    await findPanel.locator('input').first().press('Enter');
    await page.waitForFunction(()=>Boolean(document.querySelector('.find-current')));
    const findScroll=await page.evaluate(()=>{
      const viewport=document.querySelector('main'),match=document.querySelector('.find-current');
      const box=viewport.getBoundingClientRect(),rect=match.getBoundingClientRect();
      return {scrollTop:viewport.scrollTop,visible:rect.top>=box.top&&rect.bottom<=box.bottom};
    });
    assert.ok(findScroll.scrollTop>0&&findScroll.visible,'Find scrolls the document to the match: '+JSON.stringify(findScroll));
    await page.keyboard.press('Escape');
    await importSource('See \\eqref{eq:y} and \\ref{eq:y}.\n\n\\begin{equation}x\\end{equation}\n\n\\begin{equation*}z\\end{equation*}\n\n\\begin{equation}y\\label{eq:y}\\end{equation}');
    await page.waitForFunction(()=>document.querySelectorAll('.math-display[data-numbered="true"]').length===2);
    const equationNumbers=await page.locator('.math-equation-number').evaluateAll(nodes=>nodes.map(node=>({value:node.dataset.equationValue,content:getComputedStyle(node,'::after').content.replace(/["\s]/g,'')})));
    assert.equal(equationNumbers.length,2);
    assert.deepEqual(equationNumbers,[{value:'1',content:'(1)'},{value:'2',content:'(2)'}],'Painted equation numbers follow the shared reference counter and skip starred equations');
    assert.deepEqual(await paper.locator('.ref-node').allTextContents(),['(2)','2']);
    assert.equal(await paper.locator('math-field').last().evaluate(field=>field.value),'y');
    await importSource('\\begin{equation}x=1\\tag{A}\\end{equation}\n\n\\begin{align}a&=b\\tag{2.1}\\label{eq:a}\\\\c&=d\\notag\\end{align}');
    await page.waitForFunction(()=>document.querySelectorAll('.math-display').length===2);
    assert.equal(await page.evaluate(()=>[...document.querySelectorAll('math-field')].some(field=>/\\\\tag|\\\\notag|\\\\label/.test(field.value))),false,
      'MathLive never receives \\tag, \\notag or \\label');
    assert.deepEqual(await paper.locator('.math-equation-tag').allTextContents(),['(A)','(2.1)'],
      'Equation tags render in the number column');
    assert.equal(await paper.locator('.math-equation-number').count(),0,
      'Tagged and suppressed rows do not use the automatic counter');
    await page.locator('[data-source-mode="source"]').click();
    const taggedSource=await page.locator('.tex-code .cm-content').innerText();
    assert.match(taggedSource,/\\tag\{A\}/);
    assert.match(taggedSource,/\\tag\{2\.1\}/);
    assert.match(taggedSource,/\\label\{eq:a\}/);
    assert.match(taggedSource,/\\notag/);
    await page.locator('[data-source-mode="body"]').click();
    await importSource('See \\eqref{eq:a}.\n\n\\begin{align}a&=b\\tag{2.1}\\label{eq:a}\\end{align}');
    await page.waitForFunction(()=>document.querySelector('.ref-node')?.textContent==='(2.1)');
    assert.equal(await paper.locator('.ref-node').textContent(),'(2.1)',
      'References resolve a tagged equation to its custom tag');
    await importSource('Before break.\n\n\\newpage');
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount==='2');
    assert.equal(await paper.locator('.page-break').count(),1,'A terminal page break creates a second sheet');
    await importSource(Array.from({length:100},(_,index)=>`Paragraph ${String(index+1).padStart(3,'0')}.`).join('\n\n'));
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount==='3');
    const pagination=await page.evaluate(()=>{
      const sheet=document.querySelector('.document-page');
      const pages=[...sheet.querySelectorAll(':scope > .document-sheets > .document-sheet')].map(node=>node.getBoundingClientRect());
      const paragraphs=[...document.querySelectorAll('.ProseMirror > p')];
      const bounds=index=>paragraphs[index].getBoundingClientRect();
      return {
        pageSize:[pages[0].width,pages[0].height],
        pageCount:pages.length,
        pageOneLast:bounds(45).bottom,
        pageTwoTop:pages[1].top,
        pageTwoFirst:bounds(46).top,
        pageTwoLast:bounds(91).bottom,
        pageThreeTop:pages[2].top,
        pageThreeFirst:bounds(92).top,
        sheetsInsideEditor:document.querySelectorAll('.ProseMirror .document-sheet').length,
        styledParagraphs:paragraphs.filter(node=>node.hasAttribute('style')).length,
      };
    });
    assert.deepEqual(pagination.pageSize.map(Math.round),[816,1056],'The native article page matches XeLaTeX Letter output at 96 CSS dpi');
    assert.equal(pagination.pageCount,3,'One hundred single-line paragraphs paginate like XeLaTeX');
    assert.ok(pagination.pageOneLast<pagination.pageTwoTop&&pagination.pageTwoFirst>pagination.pageTwoTop&&
      pagination.pageTwoLast<pagination.pageThreeTop&&pagination.pageThreeFirst>pagination.pageThreeTop,
    'XeLaTeX page distribution is 46 / 46 / 8 without content in the page gaps: '+JSON.stringify(pagination));
    assert.equal(pagination.sheetsInsideEditor,0,'Pagination does not insert nodes into the editable document');
    assert.equal(pagination.styledParagraphs,0,'Pagination does not write layout state onto editable nodes');
    const boundaryParagraph=paper.locator(':scope > p').nth(46);
    await boundaryParagraph.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' edited');
    assert.equal(await boundaryParagraph.textContent(),'Paragraph 047. edited','Editing works on a visually translated page');
    const paginationButton=page.locator('.pagination-toggle');
    assert.equal(await paginationButton.getAttribute('aria-pressed'),'true','The status bar starts in paginated mode');
    assert.equal(await paginationButton.getAttribute('data-mode'),'pages');
    await paginationButton.click();
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pagination==='flow');
    assert.equal(await page.locator('.document-sheet').count(),1,'Continuous flow uses one sheet');
    assert.equal(await paginationButton.getAttribute('aria-pressed'),'false');
    assert.equal(await paginationButton.getAttribute('data-mode'),'flow');
    const flowColor=await paginationButton.evaluate(node=>getComputedStyle(node).backgroundColor);
    const continuous=await page.evaluate(()=>{
      const page=document.querySelector('.document-page');
      const paragraphs=[...document.querySelectorAll('.ProseMirror > p')];
      return {height:page.getBoundingClientRect().height,first:paragraphs[0].getBoundingClientRect().top,
        boundary:paragraphs[46].getBoundingClientRect().top};
    });
    assert.ok(continuous.boundary-continuous.first<950,'Continuous flow removes the page gap');
    assert.ok(continuous.height>=1056-.5,'Continuous flow still shows at least one page length: '+continuous.height);
    await paginationButton.click();
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount==='3');
    assert.equal(await paginationButton.getAttribute('aria-pressed'),'true','Paginated mode restores the original pages');
    assert.equal(await paginationButton.getAttribute('data-mode'),'pages');
    assert.notEqual(await paginationButton.evaluate(node=>getComputedStyle(node).backgroundColor),flowColor,
      'Pages and continuous modes use different button colors');
    await page.locator('input[type=file]').setInputFiles({
      name:'fonts.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass[12pt]{article}\n\\usepackage{fontspec}\n\\setmainfont{Arial}\n\\setmonofont{Courier New}\n\\linespread{1.2}\n\\begin{document}\n\nBody text.\n\n\\end{document}\n'),
    });
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.documentClass==='article'&&
      document.querySelector('.ProseMirror')?.textContent.includes('Body text'));
    const fontProfile=await page.evaluate(()=>{
      const page=document.querySelector('.document-page');
      const style=getComputedStyle(page);
      return {family:style.fontFamily,fontSize:parseFloat(style.fontSize),lineHeight:parseFloat(style.lineHeight),
        mono:page.style.getPropertyValue('--tex-mono-font-family'),
        cjk:page.style.getPropertyValue('--tex-cjk-font-family')};
    });
    assert.match(fontProfile.family,/Arial/,'fontspec main font is applied');
    assert.match(fontProfile.family,/Latin Modern Roman/,'Latin Modern remains the fallback');
    assert.ok(Math.abs(fontProfile.lineHeight/fontProfile.fontSize-1.45)<.02,
      'linespread scales the 12pt baseline: '+JSON.stringify(fontProfile));
    assert.match(fontProfile.mono,/Courier New/,'fontspec mono font is applied');
    assert.match(fontProfile.cjk,/Songti SC/,'CJK falls back to the system Song font');
    await page.locator('input[type=file]').setInputFiles({
      name:'ctex-fonts.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass[fontset=fandol]{ctexart}\n\\begin{document}\n\n中文测试。\n\n\\end{document}\n'),
    });
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.rawDocumentClass==='ctexart'&&
      document.querySelector('.ProseMirror')?.textContent.includes('中文测试'));
    assert.match(await page.evaluate(()=>document.querySelector('.document-page').style.getPropertyValue('--tex-cjk-font-family')),
      /FandolSong/,'ctex fontset selects the matching CJK font');
    const longParagraph=Array.from({length:1200},(_,index)=>`word${index}`).join(' ');
    await importSource(longParagraph);
    await page.waitForFunction(()=>Number(document.querySelector('.document-page')?.dataset.pageCount)>1&&
      document.querySelectorAll('.pagination-line-break').length>0);
    assert.equal(await page.evaluate(async()=>{
      const before=document.querySelector('.pagination-line-break');
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return before===document.querySelector('.pagination-line-break');
    }),true,'Stable pagination reuses its line-break decorations');
    const linePagination=await page.evaluate(expected=>{
      const page=document.querySelector('.document-page');
      const paragraph=document.querySelector('.ProseMirror > p');
      const zoom=page.getBoundingClientRect().width/page.offsetWidth;
      const style=getComputedStyle(page);
      const top=parseFloat(style.paddingTop)*zoom;
      const bottom=parseFloat(style.paddingBottom)*zoom;
      const bodies=[...page.querySelectorAll(':scope > .document-sheets > .document-sheet')].map(sheet=>{
        const rect=sheet.getBoundingClientRect();
        return {top:rect.top+top,bottom:rect.bottom-bottom};
      });
      const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
      const lines=[];
      for(let node=walker.nextNode();node;node=walker.nextNode()) {
        const range=document.createRange();range.selectNodeContents(node);
        lines.push(...[...range.getClientRects()].filter(rect=>rect.width>.1).map(rect=>({top:rect.top,bottom:rect.bottom})));
      }
      const outside=lines.filter(line=>!bodies.some(body=>{
        const middle=(line.top+line.bottom)/2;
        return middle>=body.top-3&&middle<=body.bottom+3;
      }));
      const editor=document.querySelector('.ProseMirror').editor;
      return {breaks:document.querySelectorAll('.pagination-line-break').length,outside,
        paragraphs:editor.state.doc.childCount,text:editor.state.doc.textContent,
        styled:paragraph.hasAttribute('style')};
    },longParagraph);
    assert.ok(linePagination.breaks>=1,'A long paragraph receives visual line-level page breaks');
    assert.deepEqual(linePagination.outside,[],'Long-paragraph lines stay out of page margins and gaps');
    assert.equal(linePagination.paragraphs,1,'Line pagination does not split the ProseMirror paragraph');
    assert.equal(linePagination.text,longParagraph,'Line pagination does not alter document text');
    assert.equal(linePagination.styled,false,'Line pagination does not write style attributes onto the paragraph');
    await page.evaluate(()=>document.querySelector('.ProseMirror').editor.commands.focus('end'));
    await page.keyboard.insertText(' edited');
    assert.ok((await paper.locator(':scope > p').textContent()).endsWith(' edited'),
      'Editing works after a visual line page break');
    await paginationButton.click();
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pagination==='flow');
    assert.equal(await page.locator('.pagination-line-break').count(),0,'Continuous flow removes line page breaks');
    await paginationButton.click();
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pagination==='pages');
    // Xe CJK lines keep the TeX strut, so inline formulas do not deepen the
    // paragraph; use enough paragraphs to span more than one page.
    await importSource(Array.from({length:60},()=> '设 $x_{n}\\to a$，且 $\\lim_{n\\to\\infty}x_n=a$。').join('\n\n'));
    await page.waitForFunction(()=>Number(document.querySelector('.document-page')?.dataset.pageCount)>1);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const pageOverflow=await page.evaluate(()=>{
      const sheet=document.querySelector('.document-page');
      const pageRect=sheet.getBoundingClientRect();
      const zoom=pageRect.width/sheet.offsetWidth||1;
      const pageHeight=sheet.querySelector('.document-sheet').offsetHeight;
      const gap=parseFloat(getComputedStyle(sheet).getPropertyValue('--page-gap'))||0;
      const pitch=pageHeight+gap;
      const marginTop=parseFloat(getComputedStyle(sheet).paddingTop);
      const marginBottom=parseFloat(getComputedStyle(sheet).paddingBottom);
      return [...document.querySelectorAll('.ProseMirror > *')].flatMap((node,index)=>{
        const rect=node.getBoundingClientRect();
        const top=(rect.top-pageRect.top)/zoom;
        const bottom=(rect.bottom-pageRect.top)/zoom;
        const pageIndex=Math.floor(top/pitch);
        const bodyTop=pageIndex*pitch+marginTop;
        const bodyBottom=pageIndex*pitch+pageHeight-marginBottom;
        // Xe CJK lines keep inline math on the text strut, so the last line's
        // ink may hang a few pixels below the body edge.
        return bottom>bodyBottom+4||top<bodyTop-1 ? [{index,top,bottom,bodyTop,bodyBottom}] : [];
      });
    });
    assert.deepEqual(pageOverflow,[],'Mixed math paragraphs never cross the page body: '+JSON.stringify(pageOverflow));
    await revealToolbar(page); await page.locator('[data-group=layout]').click();
    const layoutSelects=page.locator('#layout-panel select');
    await layoutSelects.nth(0).selectOption('a5');
    await layoutSelects.nth(1).selectOption('landscape');
    await layoutSelects.nth(2).selectOption('narrow');
    const pageLayout=await page.evaluate(()=>{
      const page=document.querySelector('.document-page');
      return ['--page-width','--page-height','--page-margin-top','--page-margin-right'].map(name=>page.style.getPropertyValue(name));
    });
    [793.7008,559.3701,48.0002,48.0002].forEach((expected,index)=>
      assert.ok(Math.abs(parseFloat(pageLayout[index])-expected)<.01,
        'Layout controls update the page metrics: '+pageLayout[index]+' != '+expected+'px'));
    await page.keyboard.press('ControlOrMeta+z');
    assert.notEqual(await layoutSelects.nth(2).inputValue(),'narrow','Undo restores the previous margins');
    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await layoutSelects.nth(2).inputValue(),'narrow','Redo restores the margin change');

    const pageNumberGap=()=>page.evaluate(()=>{
      const sheet=document.querySelector('.document-sheet');
      const number=document.querySelector('.document-page-number');
      const zoom=sheet.getBoundingClientRect().width/sheet.offsetWidth||1;
      return (sheet.getBoundingClientRect().bottom-number.getBoundingClientRect().bottom)/zoom;
    });
    const narrowNumberGap=await pageNumberGap();
    const bottomMargin=page.locator('#layout-panel input').nth(2);
    await bottomMargin.fill('30mm');
    await bottomMargin.dispatchEvent('change');
    await page.waitForFunction(()=>Math.abs(parseFloat(document.querySelector('.document-page')?.style.getPropertyValue('--page-margin-bottom'))-30*96/25.4)<.01);
    const wideNumberGap=await pageNumberGap();
    assert.ok(Math.abs((wideNumberGap-narrowNumberGap)-((30-12.7)*96/25.4))<2,
      'The page number follows the bottom margin: '+JSON.stringify({narrowNumberGap,wideNumberGap}));
    await layoutSelects.nth(2).selectOption('narrow');
    await importSource('\\begin{theorem}[Example]\nStatement.\n\\end{theorem}\n\n\\begin{proof}\nArgument.\n\\end{proof}');
    await paper.locator('[data-theorem="proof"]').waitFor();
    assert.equal(await paper.locator('[data-theorem="theorem"] p').textContent(),'Statement.');
    const theoremStyle=await paper.locator('[data-theorem="theorem"]').evaluate(node=>({
      body:getComputedStyle(node).fontStyle,
      heading:getComputedStyle(node,'::before').fontStyle,
    }));
    assert.deepEqual(theoremStyle,{body:'italic',heading:'normal'},'Theorem bodies are italic and headings are upright');
    const proofStyle=await paper.locator('[data-theorem="proof"]').evaluate(node=>({
      body:getComputedStyle(node.querySelector('p')).fontStyle,
      heading:getComputedStyle(node,'::before').fontStyle,
    }));
    assert.deepEqual(proofStyle,{body:'normal',heading:'italic'},'Proof bodies are upright and the label is italic');
    assert.equal(await paper.locator('[data-theorem] > p .tex-paragraph-break').count(),0,
      'A short theorem and proof share the first line with their labels');
    await paper.evaluate(element=>{
      const transfer=new DataTransfer();
      const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII='),char=>char.charCodeAt(0));
      transfer.items.add(new File([png],'drop-test.png',{type:'image/png'}));
      const rect=element.getBoundingClientRect();
      element.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:rect.left+10,clientY:rect.top+10}));
    });
    await paper.locator('figure.document-image img').waitFor({state:'visible'});
    await paper.locator('figure.document-image img').click();
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('i');
    await page.waitForFunction(()=>document.querySelector('.document-image')?.dataset.align==='center');
    assert.equal(await page.locator('.document-image').getAttribute('data-align'),'center',
      'Ctrl+E I centers a selected image');
    const firstParagraph=paper.locator('p').first();
    try { await firstParagraph.click(); }
    catch(error){
      const bounds=await firstParagraph.evaluate(node=>({
        paragraph:node.outerHTML,parent:node.parentElement.tagName,
        display:getComputedStyle(node).display,rect:node.getBoundingClientRect().toJSON(),
      }));
      throw new Error('The first paragraph must remain clickable after an image drop: '+JSON.stringify(bounds),{cause:error});
    }
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+c');
    await page.waitForFunction(async()=>{
      const entries=await navigator.clipboard.read();
      for(const entry of entries)if(entry.types.includes('text/html')&&(await (await entry.getType('text/html')).text()).includes('data-document-image="drop-test.png"'))return true;
      return false;
    });
    await page.keyboard.press('ArrowRight');
    await revealToolbar(page); await page.locator('[data-group=reference]').click();
    const bibChooser=page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'cite',exact:true}).click();
    await (await bibChooser).setFiles({name:'works.bib',mimeType:'text/plain',buffer:Buffer.from('@misc{example,title={Example}}')});
    await page.locator('.citation-dialog select').selectOption('example');
    await page.locator('.citation-dialog button[type=submit]').click();
    await paper.locator('.cite-node').waitFor();
    await revealToolbar(page); await page.locator('[data-group=files]').click();
    const downloading=page.waitForEvent('download');
    await page.locator('#download').click();
    const downloaded=await downloading;
    assert.match(downloaded.suggestedFilename(),/\.zip$/);
    const projectBytes=await readFile(await downloaded.path());
    assert.ok(projectBytes.includes(Buffer.from('drop-test.png')));
    assert.ok(projectBytes.includes(Buffer.from('works.bib')));
    assert.ok(projectBytes.includes(Buffer.from('\\addbibresource{works.bib}')));
    await importSource('Before \\fbox{Box} after');
    const boxedText=paper.locator('[data-boxed]');
    await boxedText.waitFor();
    await boxedText.click();
    await page.waitForFunction(()=>Boolean(document.querySelector('.space-overlay [data-active-box]')));
    await page.keyboard.press('Control+j');
    await page.waitForFunction(()=>!document.querySelector('.space-overlay [data-active-box]'));
    const outsideCaret=await page.locator('.box-edge-caret[data-side="outside"]').boundingBox();
    const boxBounds=await boxedText.boundingBox();
    await page.keyboard.press('ArrowLeft');
    const insideCaret=page.locator('.box-edge-caret[data-side="inside"]');
    await insideCaret.waitFor();
    assert.ok((await insideCaret.boundingBox()).x<boxBounds.x+boxBounds.width &&
      outsideCaret.x>boxBounds.x+boxBounds.width,'The two caret positions straddle the border');
    await page.keyboard.type('I');
    assert.equal(await boxedText.textContent(),'BoxI');
    const expandedBox=await boxedText.boundingBox();
    await page.mouse.click(expandedBox.x+expandedBox.width+1,expandedBox.y+expandedBox.height/2);
    await page.locator('.box-edge-caret[data-side="outside"]').waitFor();
    await page.keyboard.type('X');
    assert.equal(await boxedText.textContent(),'BoxI');
    assert.match(await paper.textContent(),/BoxIX after/);
    const leftBox=await boxedText.boundingBox();
    await page.mouse.click(leftBox.x+2,leftBox.y+leftBox.height/2);
    await page.locator('.box-edge-caret[data-edge="left"][data-side="inside"]').waitFor();
    await page.keyboard.press('ArrowLeft');
    await page.locator('.box-edge-caret[data-edge="left"][data-side="outside"]').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.box-edge-caret[data-edge="left"][data-side="inside"]').waitFor();
    await page.keyboard.type('L');
    assert.equal(await boxedText.textContent(),'LBoxI');
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+Shift+b');
    assert.equal(await page.locator('.empty-box-preview').isVisible(),false,'The old boxed-text shortcut is inactive');
    await editorChord('b');
    await page.locator('.empty-box-preview').waitFor();
    await editorChord('b');
    await page.locator('.empty-box-preview').waitFor({state:'hidden'});
    await boxedText.click();
    await editorChord('b');
    assert.equal(await boxedText.count(),0,'The shortcut unwraps the whole box from inside');
    assert.match(await paper.textContent(),/LBoxIX after/);
    await importSource('中文\\fbox{甲} \\fbox{乙}');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror [data-boxed]').length===2);
    const firstBox=paper.locator('[data-boxed]').first();
    const firstBounds=await firstBox.boundingBox();
    await page.mouse.click(firstBounds.x+firstBounds.width+1,firstBounds.y+firstBounds.height/2);
    await page.locator('.box-edge-caret[data-edge="right"][data-side="outside"]').waitFor();
    await page.keyboard.press('Delete');
    assert.equal(await paper.locator('[data-boxed]').count(),2);
    assert.equal(await paper.locator('p').first().textContent(),'中文甲乙');
    await editorChord('b');
    await page.locator('.empty-box-preview').waitFor();
    await page.keyboard.type('Z');
    assert.deepEqual(await paper.locator('[data-boxed]').allTextContents(),['甲','Z','乙']);
    await page.locator('[data-source-mode="source"]').click();
    assert.match(await page.locator('.tex-code .cm-content').innerText(),/\\usepackage\{ctex\}/);
    await page.locator('[data-source-mode="body"]').click();
    await importSource('\\begin{quote}\nQuoted text.\n\\end{quote}');
    await paper.locator('blockquote p').click();
    await page.keyboard.press('Control+j');
    await page.keyboard.type('Outside');
    assert.equal(await paper.locator('blockquote').textContent(),'Quoted text.');
    assert.equal(await paper.locator(':scope > p').last().textContent(),'Outside');
    await importSource('\\begin{enumerate}\n\\item One\n\\item Two\n\\end{enumerate}');
    await page.waitForFunction(()=>{
      const list=document.querySelector('.ProseMirror ol');
      return list && list.querySelectorAll('p').length===2 && document.querySelectorAll('.space-overlay text').length>=2;
    });
    await paper.locator('li p').first().click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>document.querySelectorAll('.space-overlay text').length===document.querySelectorAll('.ProseMirror p').length);
    await paper.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('\\');
    await completion.locator('input').fill('fbox');
    assert.equal(await completion.getByRole('option',{name:'\\fbox',exact:true}).count(),1);
    await page.keyboard.press('Escape');
    for (const width of [1280,390]) {
      await page.setViewportSize({width,height:1400});
      let ribbonHeight;
      for (const group of ['files','home','insert','layout','format','reference','math']) {
        await revealToolbar(page); await page.locator(`[data-group=${group}]`).click();
        const layout=await page.locator('.ribbon').evaluate(element=>{
          const panel=[...element.querySelectorAll('.tools')].find(node=>!node.hidden);
          const bounds=element.getBoundingClientRect();
          const tabs=element.querySelector('.ribbon-tabs');
          const collapse=element.querySelector('#toolbar-collapse').getBoundingClientRect();
          const headerFooter=tabs.querySelector('[data-group=headerFooter]').getBoundingClientRect();
          const sidebar=parseFloat(getComputedStyle(document.body).getPropertyValue('--sidebar-width'));
          return {left:bounds.left,right:bounds.right,height:bounds.height,scroll:panel.scrollWidth,client:panel.clientWidth,
            groupCaptions:[...panel.querySelectorAll(".ribbon-group-label")].some(label=>label.getClientRects().length),
            panelHeight:panel.clientHeight,toolbarOffset:(bounds.left+bounds.right-innerWidth-sidebar)/2,
            tabOffset:(tabs.getBoundingClientRect().left+collapse.right-bounds.left-bounds.right)/2,
            collapseGap:tabs.scrollWidth===tabs.clientWidth ? collapse.left-headerFooter.right : null};
        });
        assert.ok(layout.left>=-1 && layout.right<=width+1 && layout.scroll<=layout.client+1,JSON.stringify({group,width,layout}));
        assert.ok(Math.abs(layout.toolbarOffset)<0.5,'The ribbon is centered in the editor area');
        assert.ok(Math.abs(layout.tabOffset)<0.5,'Tabs and the collapse button are centered together');
        if (layout.collapseGap!==null) assert.ok(layout.collapseGap>=0 && layout.collapseGap<=5,'Collapse follows Header & Footer');
        assert.equal(layout.groupCaptions,false,'Ribbon groups have no captions below the controls');
        assert.equal(layout.panelHeight,64,'The ribbon command area uses the compact height');
        ribbonHeight??=layout.height;
        assert.equal(layout.height,ribbonHeight,'Switching tabs preserves the ribbon height');
      }
    }
    const chrome=await page.evaluate(()=>{
      const modes=document.querySelector('.tex-modes').getBoundingClientRect();
      return {
        collapseInside:Boolean(document.querySelector('.ribbon #toolbar-collapse')),
        modesFit:modes.left>=0&&modes.right<=innerWidth,
        environmentClipped:getComputedStyle(document.querySelector('.environment-tag')).clipPath,
      };
    });
    assert.deepEqual(chrome,{collapseInside:true,modesFit:true,environmentClipped:'inset(50%)'});
    await page.locator('[data-group=headerFooter]').click();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.locator('.hf-close').count(),0,
      'Header & Footer has no dedicated close button');
    assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('.hf-cell'))),false,
      'Opening Header & Footer leaves header and footer fields unfocused');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.ribbon').getAttribute('data-ribbon-page'),'home',
      'Escape leaves Header & Footer');
    await page.emulateMedia({reducedMotion:'no-preference'});
    const layoutFrames=await page.evaluate(async()=>{
      document.querySelector('[data-group="layout"]').click();
      const positions=()=>[...document.querySelectorAll('#layout-panel > .ribbon-group')].map(group=>{
        const {x,y,width,height}=group.getBoundingClientRect();
        return [x,y,width,height];
      });
      const first=positions();
      const animations=document.querySelector('#layout-panel').getAnimations().map(animation=>animation.animationName);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return {animations,first,last:positions()};
    });
    assert.ok(layoutFrames.animations.includes('ribbon-panel-enter'),'Switching to Layout animates the panel');
    assert.deepEqual(layoutFrames.first,layoutFrames.last,'Layout groups do not move after the tab opens');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('[data-group=files]').click();
    const fileRibbon=page.locator('.file-ribbon');
    assert.deepEqual(await fileRibbon.evaluate(panel=>panel.getAnimations().map(animation=>animation.animationName)),
      [],'Tab switches respect reduced motion');
    assert.deepEqual(await fileRibbon.locator(':scope>[data-ribbon-group]').evaluateAll(groups=>groups.map(group=>group.dataset.ribbonGroup)),
      ['file-document','file-project','file-resources'],'File commands stay in the editor ribbon');
    await page.emulateMedia({reducedMotion:null});
    await page.setViewportSize({width:1280,height:1400});
    const assertUntouchedFormulaSource=async body=>{
      await page.evaluate(()=>{navigator.clipboard.writeText=async text=>{window.formulaSourceCopy=text;};});
      await page.locator('.tex-actions button').nth(2).click();
      assert.equal(await page.evaluate(()=>window.formulaSourceCopy),
        '\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n',
        'Visual formula wrapping must not change any byte of an unedited document');
    };
    const longFormula='x+y+'.repeat(160)+'z';
    await importSource('Lead $'+longFormula+'$\n\n\\['+longFormula+'\\]');
    await page.waitForFunction(latex=>[...document.querySelectorAll('.ProseMirror [data-math-view]')].filter(node=>node.dataset.latex===latex).length===2,longFormula);
    const formulaOverflow=await paper.evaluate(element=>{
      const right=element.getBoundingClientRect().right;
      return [...element.querySelectorAll('math-field')].map(field=>field.getBoundingClientRect().right-right);
    });
    assert.ok(formulaOverflow.every(value=>value<=1),'Formula overflow in pixels: '+formulaOverflow);
    assert.ok(await page.evaluate(()=>{
      const main=document.querySelector('main');
      return main.scrollWidth<=main.clientWidth+1;
    }),'Long formulas do not add a page scrollbar');
    await page.locator('[data-source-mode="source"]').click();
    await assertUntouchedFormulaSource('Lead $'+longFormula+'$\n\n\\['+longFormula+'\\]');
    await page.locator('[data-source-mode="body"]').click();
    const wrappedFormula='x+y+'.repeat(10)+'z';
    await importSource('W'.repeat(40)+'$'+wrappedFormula+'$');
    await page.waitForFunction(latex=>document.querySelector('[data-math-view]')?.dataset.latex===latex,wrappedFormula);
    await page.locator('[data-source-mode="source"]').click();
    await assertUntouchedFormulaSource('W'.repeat(40)+'$'+wrappedFormula+'$');
    await page.locator('[data-source-mode="body"]').click();
    const nestedLists=Array.from({length:32},(_,index)=>index%2?'enumerate':'itemize');
    await importSource(nestedLists.map(kind=>'\\begin{'+kind+'}\n\\item Level\n').join('')+
      nestedLists.reverse().map(kind=>'\\end{'+kind+'}\n').join(''));
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li').length===32);
    assert.ok(await paper.evaluate(element=>{
      const right=element.getBoundingClientRect().right;
      return [...element.querySelectorAll('li')].every(item=>item.getBoundingClientRect().left<right-20);
    }),'Deep mixed lists retain room for text');
    const fiveLevels=Array.from({length:5},(_,index)=>index%2?'enumerate':'itemize');
    await importSource(fiveLevels.map(kind=>'\\begin{'+kind+'}\n\\item Level\n').join('')+
      fiveLevels.slice().reverse().map((kind,index)=>(index===0?'\\item Extra\n':'')+'\\end{'+kind+'}\n').join(''));
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li').length===6);
    const deepestDepth=()=>page.evaluate(()=>Math.max(...[...document.querySelectorAll('.ProseMirror li')].map(item=>{
      let depth=1;
      for(let parent=item.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='LI')depth++;
      return depth;
    })));
    await paper.getByText('Extra',{exact:true}).click();
    await page.keyboard.press('End');
    await revealToolbar(page); await page.locator('[data-group=format]').click();
    const indentList=page.getByRole('button',{name:/^(Indent list item|列表降一级)$/});
    await indentList.click();
    assert.equal(await deepestDepth(),6,'Mixed lists can sink to the sixth level');
    await indentList.click();
    assert.equal(await deepestDepth(),6,'Mixed lists stop at the TeX list depth limit');
    await importSource('Before $x$ after');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.includes('Before') && document.querySelector('[data-math-view]')?.dataset.latex==='x');
    await page.locator('math-field').evaluate(field=>{field.focus();field.executeCommand('moveToMathfieldEnd');});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.press('ArrowRight');
    assert.ok(await paper.evaluate(element=>element===document.activeElement),'ArrowRight exits at the end of inline math');
    await page.keyboard.type('Q');
    await page.locator('[data-source-mode="source"]').click();
    assert.match(await page.locator('.tex-code .cm-content').innerText(),/\$x\$Q after/);
    await page.locator('[data-source-mode="body"]').click();
    await importSource('Before $\\int_{0}^{1} x\\,dx$ after');
    await page.waitForFunction(()=>document.querySelector('[data-math-view]')?.dataset.latex==='\\int_{0}^{1} x\\,dx');
    const entryBox=await page.locator('math-field').boundingBox();
    await page.mouse.click(entryBox.x+entryBox.width+4,entryBox.y+entryBox.height/2);
    await page.waitForFunction(()=>document.activeElement?.tagName!=='MATH-FIELD');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    assert.equal(await page.locator('math-field').evaluate(field=>field.position),
      await page.locator('math-field').evaluate(field=>field.lastOffset),
      'One Left crosses the trailing space and enters the formula');
    await importSource('Before $x$ after');
    await page.waitForFunction(()=>document.querySelector('[data-math-view]')?.dataset.latex==='x');
    await page.locator('math-field').evaluate(field=>{field.focus();field.executeCommand('moveToMathfieldEnd');});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror-selectednode'));
    assert.equal(await page.locator('[data-math-view]').count(),1,'The first Backspace only selects the formula');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>!document.querySelector('[data-math-view]'));
    assert.equal(await page.locator('[data-math-view]').count(),0,'The second Backspace deletes the selected formula');
    await importSource('Before $x$ after');
    await page.waitForFunction(()=>document.querySelector('math-field'));
    const innerScrollers=await page.locator('math-field').evaluate(field=>{
      const content=field.shadowRoot.querySelector('.ML__content');
      const scrollers=[...field.shadowRoot.querySelectorAll('*')].filter(node=>
        ['auto','scroll'].includes(getComputedStyle(node).overflowX)&&node.scrollWidth>node.clientWidth+1).length;
      return {overflow:getComputedStyle(content).overflowX,scrollers};
    });
    assert.equal(innerScrollers.overflow,'visible','MathLive does not scroll inline formulas');
    assert.equal(innerScrollers.scrollers,0,'Inline formulas show no inner scrollbar');
    await importSource('Before $a+b$ after');
    await page.waitForFunction(()=>document.querySelector('[data-math-view]')?.dataset.latex==='a+b');
    await page.locator('math-field').evaluate(field=>{field.focus();field.executeCommand('moveToMathfieldEnd');});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await revealToolbar(page); await page.locator('[data-group=math]').click();
    await page.getByRole('button',{name:'\\left',exact:true}).click();
    await page.waitForSelector('.delimiter-ghost');
    const ghostPlace=await page.locator('.delimiter-ghost').evaluate(preview=>{
      const ghost=preview.getBoundingClientRect();
      const caret=preview.nextElementSibling.getBoundingClientRect();
      return {slots:preview.children.length,right:ghost.right,caret:caret.left};
    });
    assert.equal(ghostPlace.slots,2,'Delimiter insertion shows two in-place highlights');
    assert.ok(ghostPlace.right<=ghostPlace.caret+1,
      'Delimiter highlights take up space before the caret: '+JSON.stringify(ghostPlace));
    await page.keyboard.press('(');
    await page.keyboard.press(')');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\left('));
    assert.match(await page.locator('math-field').evaluate(field=>field.value),/\\right\)$/);
    assert.equal(await page.locator('.delimiter-ghost').count(),0,'The highlights disappear after both delimiters are typed');
    await importSource('');
    await paper.locator('p').last().click();
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
    const languageDialog=page.locator('.editor-dialog input');
    await languageDialog.fill('yaml');
    await languageDialog.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.matches('.ProseMirror') && document.activeElement.querySelector('pre[data-language="yaml"]'));
    for (const [index,line] of ['name: demo','items:','- one','count: 42','# note'].entries()) {
      if (index) await page.keyboard.press('Enter');
      await page.keyboard.type(line);
    }
    assert.match(await paper.locator('pre code').textContent(),/items:\n  - one\n/,'YAML keys automatically indent their values');
    assert.equal(await paper.locator('pre[data-language="yaml"]').count(),1,'Code block keeps its language');
    await page.waitForFunction(()=>Boolean(
      document.querySelector('.ProseMirror pre .code-token-property')
      && document.querySelector('.ProseMirror pre .code-token-comment')));
    const yamlTokens=await paper.locator('pre span[class^="code-token-"]').evaluateAll(nodes=>[...new Set(nodes.flatMap(node=>[...node.classList]))]);
    assert.ok(yamlTokens.includes('code-token-property')&&yamlTokens.includes('code-token-comment'),
      'YAML keys and comments are highlighted: '+JSON.stringify(yamlTokens)+' '+await paper.locator('pre code').textContent());
    assert.equal(await paper.locator('pre[data-language="yaml"]').evaluate(element=>getComputedStyle(element,'::before').content),'"yaml"',
      'The code block shows its language');
    await page.keyboard.press('Enter');
    assert.match(await paper.locator('pre code').textContent(),/\n {2}$/,'Enter preserves YAML indentation');
    await page.keyboard.press('Tab');
    await page.keyboard.type('tail');
    assert.match(await paper.locator('pre code').textContent(),/\n {4}tail$/,'Tab adds two spaces to the retained YAML indentation');
    await page.keyboard.press('Shift+Tab');
    assert.match(await paper.locator('pre code').textContent(),/\n {2}tail$/,'Shift+Tab removes one YAML indent');
    assert.ok(await page.evaluate(()=>document.activeElement?.classList.contains('ProseMirror')),'Shift+Tab keeps editor focus');
    await importSource('');
    await paper.locator('p').last().click();
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
    await languageDialog.fill('python');
    await languageDialog.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.matches('.ProseMirror') && document.activeElement.querySelector('pre[data-language="python"]'));
    for (const [index,line] of ['def greet(name):','# note','return "hi"'].entries()) {
      if (index) await page.keyboard.press('Enter');
      await page.keyboard.type(line);
    }
    assert.equal(await paper.locator('pre code').textContent(),'def greet(name):\n    # note\n    return "hi"','Python block indentation continues');
    assert.ok(await paper.locator('pre .code-token-keyword').count(),'Python keywords are highlighted');
    assert.ok(await paper.locator('pre .code-token-string').count(),'Python strings are highlighted');

    await importSource('Plain text');
    await paper.locator('p').last().click();
    await page.keyboard.press(richLineEnd);
    await revealToolbar(page); await page.locator('[data-group=format]').click();
    await page.getByRole('button',{name:'box',exact:true}).click();
    await page.waitForTimeout(50);
    await page.keyboard.press('Escape');
    await page.keyboard.type('unboxed');
    assert.equal(await paper.locator('[data-boxed]').count(),0,'Escape cancels a pending box');

    const nestedList='\\begin{enumerate}\n\\item One\n\\begin{enumerate}\n\\item Two\n\\begin{enumerate}\n\\item Three\n\\end{enumerate}\n\\end{enumerate}\n\\item Four\n\\end{enumerate}';
    await importSource(nestedList);
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li').length===4);
    await paper.locator('li p').nth(2).click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator(':scope > p[data-indent-level="3"]').count(),1,
      'Backspace leaves the list at the current indentation');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator(':scope > p[data-indent-level]').count(),0,
      'A second Backspace returns to the page margin');
    assert.equal(await paper.locator(':scope > p').last().getAttribute('data-indent'),'true',
      'Returning to the page margin restores the paragraph first-line indent');
    await page.keyboard.type('continuation');
    assert.ok(await paper.locator(':scope > p').last().evaluate(node=>parseFloat(getComputedStyle(node).textIndent)>0),
      'The restored paragraph uses the document first-line indent');

    await importSource(nestedList);
    await paper.locator('li p').nth(2).click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText('好的');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    const afterList=paper.locator(':scope > p').last();
    assert.equal(await afterList.textContent(),'好的','Backspace keeps the continuation outside the list');
    assert.equal(await afterList.getAttribute('data-indent-level'),null,'Backspace clears inherited list indentation on a nonempty paragraph');
    assert.equal(await paper.locator('li').count(),4,'Outdenting does not create or remove any list items');
    assert.equal(await afterList.evaluate(node=>getSelection().anchorOffset===0&&node.contains(getSelection().anchorNode)),true);
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await afterList.getAttribute('data-indent-level'),'3','Undo restores indentation without removing the typed text');
    assert.equal(await afterList.textContent(),'好的');
    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await afterList.getAttribute('data-indent-level'),null,'Redo removes the indentation again');

    await importSource('');
    await paper.locator('p').last().click();
    await page.keyboard.type('1. ');
    await page.keyboard.press('Enter');
    await page.keyboard.type('1. ');
    const restarted=paper.locator(':scope > ol > li > p');
    assert.equal(await restarted.count(),1);
    assert.equal(await restarted.evaluate(p=>parseFloat(getComputedStyle(p).marginLeft)),0,
      'Restarting a numbered list does not inherit its previous list depth');

    await importSource('Nested tables');
    await paper.locator('p').last().click();
    await revealToolbar(page); await page.locator('[data-group=insert]').click();
    for (let level=0;level<4;level++) {
      await page.getByRole('button',{name:'▦',exact:true}).click();
      await page.locator('.table-size-grid [data-rows="2"][data-cols="2"]').click();
      await page.waitForTimeout(80);
    }
    const tableWidths=await paper.locator('table').evaluateAll(tables=>tables.map(table=>table.getBoundingClientRect().width));
    assert.equal(tableWidths.length,4,'Nested tables stay editable: '+JSON.stringify(tableWidths));
    assert.ok(tableWidths.every(width=>width>24),
      'Nested content-width tables keep a usable size: '+JSON.stringify(tableWidths));
    await importSource('\\begin{tabular}{ll}\n'+
      Array.from({length:60},(_,index)=>`${index+1} & Row ${index+1} \\\\`).join('\n')+'\n\\end{tabular}');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror tr').length===60);
    await page.waitForFunction(()=>{
      const view=document.querySelector('.tableWrapper:has(table[data-atomic-tabular])');
      return view && view.scrollHeight>view.clientHeight && getComputedStyle(view).overflowY==='auto';
    });
    assert.equal(await page.locator('.table-continuation-header').count(),0,
      'A TeX tabular is one overflowing box and has no continuation header');

    // Authored rich tables still support the editor's optional continuation headers.
    await importSource('Rich table');
    await paper.locator('p').last().click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.press('Enter');
    await paper.evaluate(element=>{
      const clipboard=new DataTransfer();
      const rows=Array.from({length:60},(_,i)=>'<tr><td>'+ (i+1) +'</td><td>Row '+(i+1)+'</td></tr>');
      clipboard.setData('text/html','<table><tbody>'+rows.join('')+'</tbody></table>');
      element.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}));
    });
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror tr').length===60);
    await page.waitForFunction(()=>Number(document.querySelector('.document-page')?.dataset.pageCount)>1);
    await page.waitForFunction(()=>document.querySelectorAll('.table-continuation-header').length>0);
    assert.equal(await page.locator('.table-continuation-header').first().textContent(),'1Row 1',
      'The continued table repeats its header');
    const continuedRow=paper.locator('tr').nth(45);
    await continuedRow.locator('td').nth(1).click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.type(' edited');
    assert.equal((await continuedRow.locator('td').nth(1).textContent()).trim(),'Row 46 edited',
      'Rows on a continued page remain editable');
    await revealToolbar(page); await page.locator('[data-group=table]').click();
    const continueButton=page.getByRole('button',{name:/续表/});
    await continueButton.click();
    await page.waitForFunction(()=>document.querySelectorAll('.table-continuation-header').length===0);
    assert.equal(await page.evaluate(()=>/padding-top:/.test(document.querySelector('style[data-lineae-pagination]').textContent)),false,
      'Disabling continuation removes table row padding');
    await continueButton.click();
    await page.waitForFunction(()=>document.querySelectorAll('.table-continuation-header').length>0);

    await paper.locator('p').first().click();
    await paper.evaluate(element=>{
      const clipboard=new DataTransfer();
      const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
      clipboard.items.add(new File([png],'image.png',{type:'image/png'}));
      element.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}));
    });
    await paper.locator('figure.document-image img').waitFor({state:'visible'});
    const clipboardImageName=await paper.locator('figure.document-image img').getAttribute('alt');
    assert.match(clipboardImageName,/^clipboard-.*\.png$/);
    await revealToolbar(page); await page.locator('[data-group=files]').click();
    const clipboardDownload=page.waitForEvent('download');
    await page.locator('#download').click();
    assert.ok((await readFile(await (await clipboardDownload).path())).includes(Buffer.from(clipboardImageName)),
      'The downloaded project contains the pasted image');

    await importSource('Custom preferences');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Custom preferences');
    await revealToolbar(page); await page.locator('[data-group=files]').click();
    await page.locator('#settings-open').click();
    const configFile = page.waitForEvent('filechooser');
    await page.getByRole('button',{name:/^(Import YAML|导入 YAML)$/}).click();
    await (await configFile).setFiles({
      name:'custom.yaml',mimeType:'application/yaml',buffer:Buffer.from([
        'version: 2', 'interface:', '  language: en', '  theme: dark', '  zoom: 125',
        '  formattingMarks: false', '  caretMotion: false', 'editing:', '  autoReplaceLigatures: true',
        'keybindings:', '  editor:', '    insertDisplayMath: ctrl+q c',
      ].join('\n')),
    });
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='YAML settings applied');
    assert.equal(await page.locator('input[type=range]').inputValue(),'125');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('.document-page').getAttribute('data-formatting-marks'),'false');
    assert.equal(await paper.locator('p').textContent(),'Custom preferences','Config import preserves the open document');
    const exportedConfig=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export YAML',exact:true}).click();
    const {parseYaml}=await import('../apps/web/src/editor/config.mjs');
    const profile=parseYaml(await readFile(await (await exportedConfig).path(),'utf8'));
    assert.equal(profile.interface.theme,'dark');
    assert.equal(profile.keybindings.editor.insertDisplayMath,'ctrl+q c');
    assert.equal(profile.editing.autoReplaceLigatures,true);
    await page.locator('#settings-close').click();
    await paper.locator('p').click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.type(' office ');
    assert.match(await paper.locator('p').textContent(),/oﬃce/,'The imported ligature option applies to typed prose');
    await page.keyboard.press('ControlOrMeta+z');
    assert.match(await paper.locator('p').textContent(),/office$/,'Undo restores the original letters');
    await page.keyboard.press('ControlOrMeta+f');
    assert.equal(await paper.locator('math-field').count(),0,'The previous binding no longer inserts a display formula');
    await page.keyboard.press('Control+q');
    await page.keyboard.press('c');
    await page.waitForFunction(()=>document.activeElement?.closest('.math-display'));

    const restored = await browserContext.newPage();
    restored.on('pageerror',error=>errors.push(error.message));
    await restored.goto(page.url());
    await restored.locator('.document-page[data-formatting-marks="false"][data-caret-motion="false"]').waitFor();
    assert.equal(await restored.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await restored.locator('input[type=range]').inputValue(),'125','YAML preferences persist on reopening');
    await importSource('\\[\\int_{-1}\\]');
    const integralWithLimit=paper.locator('math-field').first();
    await integralWithLimit.evaluate(field=>{
      field.focus();
      const model=field._mathfield.model;
      for (let offset=field.lastOffset;offset>=0;offset--) {
        if (model.at(offset)?.parentBranch==='subscript') { field.position=offset; break; }
      }
    });
    await page.waitForFunction(()=>document.querySelector('.environment-tag')?.textContent.includes('Subscript'));
    for(let index=0;index<3;index++) await page.keyboard.press('Backspace');
    assert.notEqual(await integralWithLimit.evaluate(field=>field.value),'','Backspacing at an empty limit first selects the integral');
    await page.keyboard.press('Backspace');
    assert.equal(await integralWithLimit.evaluate(field=>field.value),'','A second Backspace at an empty limit removes the selected integral');
    await importSource('\\[\\int\\mathord{x}\\]\n\nafter');
    const operandField=paper.locator('math-field').first();
    const operandMark=operandField.locator('[data-lineae-integrand]').first();
    await operandMark.waitFor();
    await operandField.click();
    await page.waitForFunction(()=>{
      const field=document.activeElement;
      if (!field?.matches('math-field[data-lineae-editing]') || field._mathfield?.focusBlurInProgress) return false;
      const operand=field.shadowRoot?.querySelector('[data-lineae-integrand]');
      const background=operand && getComputedStyle(operand).backgroundColor;
      return Boolean(background && background!=='rgba(0, 0, 0, 0)');
    });
    // Click the already selected Document mode to leave the formula without
    // changing the document or opening a dialog.
    const documentMode=page.locator('[data-source-mode="body"][aria-pressed="true"]');
    await documentMode.click();
    assert.equal(await documentMode.evaluate(button=>button===document.activeElement),true);
    await page.waitForFunction(()=>!document.querySelector('math-field')?.hasAttribute('data-lineae-editing'));
    await expect(operandMark,'The visible operand loses its highlight on blur')
      .toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const leftWhilePending=await operandField.evaluate(field=>{
      const editor=field.closest('.ProseMirror').editor;
      const next=[...editor.view.dom.querySelectorAll('p')].find(p=>p.textContent==='after');
      // Deliver both real DOM focus changes in one task. The MathLive timer
      // is still pending when the user moves back to the prose paragraph.
      field.focus();
      field.shadowRoot.querySelector('[part~="keyboard-sink"]').focus();
      const pending=field._mathfield.focusBlurInProgress && document.activeElement===field;
      editor.commands.setTextSelection(editor.view.posAtDOM(next,next.childNodes.length));
      editor.view.focus();
      return pending;
    });
    assert.equal(leftWhilePending,true,'The formula lost focus before its keyboard was ready');
    await page.waitForFunction(()=>!document.querySelector('.document-page math-field')._mathfield.focusBlurInProgress);
    await expect(paper,'The paragraph keeps keyboard focus when MathLive finishes opening').toBeFocused();
    await page.keyboard.type('X');
    await expect(paper.locator('p').filter({hasText:'after'})).toHaveText('afterX');
    await expect(operandMark).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await importSource('\\[\\frac{\\placeholder{}}{\\placeholder{}}\\]');
    const slotField=paper.locator('math-field').first();
    await slotField.evaluate(field=>{field.focus();field.position=0;});
    await page.waitForFunction(()=>document.activeElement?.matches('math-field[data-lineae-editing]'));
    const slotBranch=()=>slotField.evaluate(field=>{
      const model=field._mathfield.model;
      const atom=model.at(field.selection.ranges[0][1]);
      for(let child=atom;child?.parent;child=child.parent) {
        if (child.parent.type==='genfrac') return child.parentBranch;
      }
      return {value:field.value,selection:field.selection,atoms:Array.from({length:field.lastOffset+1},(_,offset)=>{
        const item=model.at(offset);
        return [item.type,item.parentBranch];
      })};
    });
    await page.keyboard.press('Tab');
    assert.equal(await slotBranch(),'above');
    await page.keyboard.press('Tab');
    assert.equal(await slotBranch(),'below');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await slotBranch(),'above');
    assert.equal(await slotField.evaluate(field=>field.hasFocus()),true);
    await importSource('\\[x\\]');
    const directOperand=paper.locator('math-field').first();
    await directOperand.evaluate(field=>{field.focus();field.position=field.lastOffset;});
    await page.waitForFunction(()=>document.activeElement?.matches('math-field[data-lineae-editing]'));
    await page.keyboard.press('Control+Shift+s');
    assert.equal(await directOperand.evaluate(field=>field._mathfield.model.at(field.position)?.command),'\\sum');
    await page.keyboard.type('k');
    assert.match(await directOperand.evaluate(field=>field.value),/\\sum\\mathord\{k\}/,
      'Typing without limits replaces the empty operand slot');
    await importSource('\\begin{enumerate}\\item 2\\begin{enumerate}\\item 3\\begin{enumerate}\\item 4\\end{enumerate}\\end{enumerate}\\end{enumerate}\n\n\\noindent');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li').length===3);
    await paper.locator(':scope > p').last().click();
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator('li').count(),3,'Backspace after a nested list does not add another item');
    assert.equal(await page.evaluate(()=>document.getSelection().focusNode?.textContent),'4');
    await importSource(' ');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='');
    await paper.locator('p').first().click();
    await page.keyboard.type('(3) ');
    assert.equal(await paper.locator('ol').getAttribute('start'),'3');
    assert.equal(await paper.locator('ol').getAttribute('data-label-style'),'decimal-parens');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator('ol').count(),0);
    assert.match(await paper.locator('p').textContent(),/^\(3\)/);
    await importSource('Before $x$');
    const inline=paper.locator('math-field');
    await inline.click();
    await inline.evaluate(field=>{field.position=field.lastOffset;});
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD' &&
      !document.activeElement._mathfield?.focusBlurInProgress);
    await page.keyboard.press('Shift+Digit1');
    await page.waitForFunction(()=>document.activeElement?.value?.endsWith('!'));
    await page.keyboard.press('Equal');
    assert.match(await inline.evaluate(field=>field.value),/\\ne(?:q)?\b/);
    await page.keyboard.press('Backspace');
    assert.match(await inline.evaluate(field=>field.value),/!\s*=/);
    await page.keyboard.press('Control+Shift+j');
    assert.ok(await paper.evaluate(element=>element===document.activeElement),'Ctrl+Shift+J focuses the document');
    assert.equal(await paper.evaluate(element=>element.editor.state.storedMarks),null,
      'Leaving a formula does not arm a stored-mark cursor that can restart composition');
    await page.bringToFront();
    // Headless Chromium's IME client can lag behind DOM focus on Linux.
    // Let the contenteditable focus reach the browser before sending CDP input.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const ime=await browserContext.newCDPSession(page);
    await ime.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.endsWith('zhong'));
    await ime.send('Input.insertText',{text:'中'});
    const paragraph=paper.locator('p').first();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.endsWith('中'));
    assert.doesNotMatch(await paragraph.textContent(),/zhong/,'IME commit replaces the preedit');
    await page.keyboard.press('Comma');
    assert.match(await paragraph.textContent(),/中,$/,'The first punctuation after composition is inserted once');
    await ime.detach();
    await importSource('正文 $\\int$');
    const integralAtEnd=paper.locator('.math-inline math-field');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.startsWith('正文') &&
      document.querySelector('.math-inline math-field')?.value==='\\int');
    const formulaBox=await integralAtEnd.boundingBox();
    await page.mouse.click(formulaBox.x+formulaBox.width+8,formulaBox.y+formulaBox.height/2);
    assert.ok(await paper.evaluate(element=>element===document.activeElement),'Clicking after inline math focuses prose');
    assert.equal(await paper.evaluate(element=>element.editor.state.storedMarks),null,
      'Clicking after inline math leaves the native composition cursor alone');
    const clickIme=await browserContext.newCDPSession(page);
    await clickIme.send('Input.imeSetComposition',{text:'s',selectionStart:1,selectionEnd:1});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.endsWith('s'));
    assert.equal(await paper.evaluate(element=>element.editor.state.doc.firstChild.textContent),'正文 ',
      'The first preedit syllable stays in the browser until the candidate commits');
    const firstCaret = await paper.evaluate(async element=>{
      const formula=element.querySelector('.math-inline');
      const native=document.getSelection();
      const range=native.getRangeAt(0);
      const anchor=native.focusNode;
      const offset=native.focusOffset;
      const before=range.getBoundingClientRect();
      // Reproduce the Windows first-keystroke geometry without resetting
      // the browser's live IME selection.
      range.getBoundingClientRect=()=>new DOMRect(formula.getBoundingClientRect().right,before.top,0,before.height);
      try {
        window.dispatchEvent(new Event('resize'));
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const painted=document.querySelector('.preedit-caret');
        const walker=document.createTreeWalker(formula.parentElement,NodeFilter.SHOW_TEXT);
        let first;
        while ((first=walker.nextNode()) && !(formula.compareDocumentPosition(first)&Node.DOCUMENT_POSITION_FOLLOWING && first.data==='s')) {}
        if (!first) return {visible:false};
        const end=document.createRange();
        end.setStart(first,1);
        end.collapse(true);
        return {
          visible:painted.getAttribute('visibility')==='visible',
          delta:Math.abs(painted.getBoundingClientRect().left-end.getBoundingClientRect().left),
          selectionKept:native.focusNode===anchor && native.focusOffset===offset,
        };
      } finally {
        delete range.getBoundingClientRect;
      }
    });
    assert.ok(firstCaret.visible && firstCaret.delta<1 && firstCaret.selectionKept,JSON.stringify(firstCaret));
    await clickIme.send('Input.imeSetComposition',{text:'shi',selectionStart:3,selectionEnd:3});
    const preedit=paper.locator('p').first();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.endsWith('shi'),null,{timeout:3000})
      .catch(async()=>assert.fail('IME preedit after clicking inline math: '+await preedit.textContent()));
    assert.ok(await paper.evaluate(element=>element.editor.view.composing),'Pinyin updates keep the native composition active');
    await page.waitForFunction(()=>document.querySelector('.preedit-caret')?.getAttribute('visibility')==='hidden');
    await page.waitForTimeout(1700); // Leave the candidate open past the old expiry.
    await clickIme.send('Input.imeSetComposition',{text:'士',selectionStart:1,selectionEnd:1});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.endsWith('士'));
    assert.ok(await paper.evaluate(element=>element.editor.view.composing),'Showing a candidate keeps composition active');
    assert.equal(await paper.locator('.tex-interchar-glue').count(),0,
      'The formula keeps its layout until the candidate is committed');
    await clickIme.send('Input.insertText',{text:'是'});
    await page.waitForFunction(()=>{
      const text=document.querySelector('.ProseMirror')?.editor.state.doc.firstChild.textContent;
      return text === '正文 是';
    },null,{timeout:3000}).catch(async()=>assert.fail('IME committed beside inline math: '+await preedit.textContent()));
    assert.doesNotMatch(await paper.locator('p').first().textContent(),/shi/);
    await paper.locator('.tex-interchar-glue').first().waitFor({state:'attached'});
    await clickIme.detach();
    // CDP IME input never emits compositionend, so ProseMirror's own
    // composing flag can outlive the commit on Windows and swallow the next
    // keydown. Close the composition the way a real IME would before typing.
    await paper.evaluate(element=>{
      const view=element.editor.view;
      if(view.composing)element.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'是'}));
    });
    await page.waitForFunction(()=>!document.querySelector('.ProseMirror')?.editor?.view?.composing);
    await page.keyboard.press('ControlOrMeta+0');
    assert.equal(await page.locator('input[type=range]').inputValue(),'100');
    await importSource(' ');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='');
    for (const [prefix,style] of [['a.','lower-alpha'],['AA.','upper-alpha'],['IV.','upper-roman'],['甲','cjk-heavenly-stem-bare'],['二、','cjk-ideographic-comma']]) {
      await paper.locator('p').first().click();
      await page.keyboard.insertText(prefix);
      // CDP insertText starts a composition for CJK markers (and can leave
      // ProseMirror composing after a commit, since it never emits
      // compositionend). Close it once it lands and wait until the marker is
      // synced into the document, or the next space keydown is swallowed and
      // no list rule can fire.
      await page.waitForFunction(prefix=>{
        const editor=document.querySelector('.ProseMirror')?.editor;
        if(!editor)return false;
        const view=editor.view;
        if(view.composing){
          view.dom.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
          return false;
        }
        return editor.state.doc.textContent.endsWith(prefix);
      },prefix,{polling:100,timeout:5000});
      // A keydown space after CJK text can be routed to the Windows IME
      // candidate picker, and a space that does land may sit in the DOM
      // unapplied while ProseMirror treats it as composition input. Retry
      // until the settled text reaches the document state and an input-rules
      // pass converts it: compositionend flushes the pending DOM diff and
      // makes the rules re-evaluate the text before the cursor. The late IME
      // space can trail a text-input fallback space, leaving a double space
      // that no marker rule matches, so collapse it with Backspace first.
      await page.keyboard.press('Space');
      let reinserted=false;
      for(let attempt=0;attempt<12;attempt++){
        await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,120)));
        if(await paper.locator('ol').count()) break;
        const status=await page.evaluate(([prefix,fallback])=>{
          const view=document.querySelector('.ProseMirror')?.editor?.view;
          if(!view) return 'missing';
          if(view.composing){
            view.dom.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
            return 'composing';
          }
          const stateText=view.state.doc.textContent,domText=view.dom.textContent;
          if(stateText.endsWith(prefix+'  ')||domText.endsWith(prefix+'  ')) return 'double';
          if(!stateText.endsWith(prefix+' ')&&!domText.endsWith(prefix+' ')) return fallback?'settled':'wait';
          view.dom.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
          return 'settled';
        },[prefix,reinserted]);
        if(status==='double'){
          await page.keyboard.press('Backspace');
        }else if(status==='wait'&&attempt>=4){
          reinserted=true;
          await page.keyboard.insertText(' ');
        }
      }
      await paper.locator('ol').first().waitFor({timeout:5000}).catch(async()=>{
        assert.fail(JSON.stringify(prefix)+' did not convert to a list; paragraph='+JSON.stringify(await paper.locator('p').first().textContent()));
      });
      assert.equal(await paper.locator('ol').getAttribute('data-label-style'),style);
      await page.keyboard.press('Backspace');
      assert.equal(await paper.locator('ol').count(),0);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
    }
    await importSource('Scripts $x+y$');
    const script=paper.locator('.math-inline math-field');
    await script.click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await script.evaluate(field=>{field.position=1;});
    await page.keyboard.press('Control+6');
    await page.waitForFunction(()=>document.activeElement?._mathfield?.model.at(document.activeElement.position)?.parentBranch==='superscript');
    await page.keyboard.press('Control+j');
    await page.waitForFunction(()=>!document.activeElement?.value?.includes('^'));
    await script.evaluate(field=>{field.position=1;});
    await page.keyboard.press('Control+Minus');
    await page.waitForFunction(()=>document.activeElement?._mathfield?.model.at(document.activeElement.position)?.parentBranch==='subscript');
    await paper.locator('p').first().click({position:{x:3,y:6}});
    await page.waitForFunction(()=>document.querySelector('.math-inline math-field')?.value==='x+y');
    await script.click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await script.evaluate(field=>{field.position=1;});
    await page.keyboard.press('Control+6');
    await page.waitForFunction(()=>document.activeElement?._mathfield?.model.at(document.activeElement.position)?.parentBranch==='superscript');
    await page.keyboard.press('2');
    await page.waitForFunction(()=>document.activeElement?.value?.includes('2'));
    await page.keyboard.press('Control+Shift+j');
    assert.match(await script.evaluate(field=>field.value),/x\^\{?2\}?\+y/);
    await importSource('Single $x+y$');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent.startsWith('Single'));
    await script.click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await script.evaluate(field=>{field.position=1;});
    await page.keyboard.press('Shift+Digit6');
    await page.keyboard.press('Shift+Digit6');
    assert.match(await script.evaluate(field=>field.value),/\\text\{ˆ\}/,'Doubled caret inserts a literal caret');
    await script.evaluate(field=>{field.position=1;});
    await page.keyboard.press('Shift+Digit6');
    await page.keyboard.press('2');
    await page.keyboard.press('z');
    assert.match(await script.evaluate(field=>field.value),/x\^\{?2\}?z/,'Single caret enters one character and returns to the baseline');
    await page.keyboard.press('Control+2');
    await page.waitForFunction(()=>document.activeElement?.value?.includes('\\sqrt{'));
    await page.keyboard.press('Control+Shift+Digit2');
    await page.waitForFunction(()=>document.activeElement?.value?.includes('\\sqrt['));
    await page.keyboard.press('Control+Shift+j');
    for (const [key,align] of [['l','left'],['r','right'],['i','center']]) {
      await editorChord(key);
      assert.equal(await paper.locator('p').first().getAttribute('data-align'),align);
    }
    await importSource('Centered text');
    await paper.locator('p').click();
    await editorChord('i');
    const centeredText=await paper.locator('p').first().textContent();
    await paper.locator('p').first().click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
    await page.keyboard.press('Backspace');
    assert.equal(await paper.locator('p').first().getAttribute('data-align'),'left',
      'Backspace at the start of centered text returns it to the left margin');
    assert.equal(await paper.locator('p').first().textContent(),centeredText,
      'Resetting the alignment does not delete text');
    await importSource('中文$x$汉字 and $y$ text');
    await paper.locator('.tex-interchar-glue').first().waitFor({state:'attached'});
    assert.equal(await paper.locator('.tex-interchar-glue').count(),2,
      'CJK/formula boundaries use one token glue on each side');
    await importSource('\\[a\\]');
    const display=paper.locator('.math-display math-field');
    await display.click();
    await page.waitForFunction(()=>document.activeElement?.closest('.math-display'));
    await display.evaluate(field=>{field.position=field.lastOffset;});
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.value?.includes('\\begin{gathered}'));
    await page.keyboard.type('b');
    assert.match(await display.evaluate(field=>field.value),/\\begin\{gathered\}a\s*\\\\\s*b/);
    await page.keyboard.type('$$');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')===document.activeElement);

    // Ctrl+E R / C with the caret inside a formula in a table cell belongs to the
    // table: the formula must not be turned into a displaylines matrix.
    await importSource('\\begin{tabular}{ll}\n & \\\\\n & \\\\\n\\end{tabular}');
    await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror table')));
    await page.waitForTimeout(250);
    await paper.locator('td').first().click();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
    await page.keyboard.type('$');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.type('x');
    const cellFormula=paper.locator('math-field').first();
    await page.waitForFunction(()=>/^\\displaystyle\s*x$/.test(document.querySelector('math-field')?.value??''));
    const cellFormulaValue=await cellFormula.evaluate(field=>field.value);
    const tableRows=await paper.locator('table tr').count();
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('r');
    await page.waitForFunction(expected=>document.querySelectorAll('.ProseMirror table tr').length===expected,tableRows+1);
    assert.equal(await cellFormula.evaluate(field=>field.value),cellFormulaValue,
      'The table row chord leaves the cell formula alone');
    const tableCells=await paper.locator('table td, table th').count();
    await paper.locator('math-field').first().click();
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('c');
    await page.waitForFunction(expected=>document.querySelectorAll('.ProseMirror table td, .ProseMirror table th').length>expected,tableCells);
    await paper.locator('td').last().click();

    // Deleting the last character of a line that follows a hard break also
    // removes the break, so the paragraph collapses instead of keeping a blank
    // line whose height never recovers.
    await importSource('Alpha');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='Alpha');
    await paper.locator(':scope > p').first().click();
    await page.keyboard.press(richLineEnd);
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.keyboard.type('x');
    const paragraphHeight=()=>paper.locator(':scope > p').first()
      .evaluate(element=>Math.round(element.getBoundingClientRect().height));
    const brokenHeight=await paragraphHeight();
    await page.keyboard.press('Backspace');
    await page.waitForFunction(height=>document.querySelector('.ProseMirror > p').getBoundingClientRect().height<height,brokenHeight);
    assert.equal(await paper.locator(':scope > p').first().locator('br').count(),0,
      'The trailing hard break is removed with the text');

    // An operator whose body is still empty is selected first and removed whole
    // on the second press, instead of leaving its placeholder behind.
    await importSource('\\[x\\]');
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display math-field')));
    const limitOperatorField=paper.locator('.math-display math-field').first();
    await limitOperatorField.evaluate(field=>{
      field.value='\\int\\mathord{\\placeholder{}}';
      field.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForTimeout(80);
    await limitOperatorField.click();
    await limitOperatorField.evaluate(field=>{
      field.focus();
      const model=field._mathfield.model;
      const group=model.root.branch('body').find(atom=>atom.command==='\\mathord');
      const placeholder=group?.branch('body')?.find(atom=>atom.type==='placeholder');
      field.position=placeholder?model.offsetOf(placeholder):field.lastOffset;
    });
    const limitOperatorValue=await limitOperatorField.evaluate(field=>field.value);
    await limitOperatorField.press('Backspace');
    await page.waitForFunction(()=>{
      const field=document.querySelector('.math-display math-field');
      const range=field?.selection?.ranges?.[0];
      return Boolean(range&&range[0]!==range[1]);
    });
    assert.equal(await limitOperatorField.evaluate(field=>field.value),limitOperatorValue,
      'The first Backspace selects the empty operator instead of deleting part of it');
    await limitOperatorField.press('Backspace');
    await page.waitForFunction(()=>{
      const field=document.querySelector('.math-display math-field');
      return !field||field.value==='';
    });

    // Display style keeps typing inside the styled expression and must not
    // duplicate absolute-value bars.
    await importSource('$\\left|a\\right|+\\left|b\\right|$');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\left|'));
    const styleField=paper.locator('math-field').first();
    await styleField.click({button:'right'});
    await page.locator('[data-command="display-style"]').click();
    await page.waitForFunction(()=>{
      const field=document.querySelector('.ProseMirror math-field');
      return field===document.activeElement && field?.value.startsWith('\\displaystyle') &&
        field.hasFocus() && !field._mathfield?.focusBlurInProgress && field.position===Math.max(0,field.lastOffset-2);
    });
    await page.keyboard.type('c');
    const styledValue=await styleField.evaluate(field=>field.value);
    assert.match(styledValue,/\\displaystyle[\s\S]*c\s*\}+$/,'Typing continues inside the display-style formula: '+styledValue);
    assert.equal((styledValue.match(/\\left\|/g)||[]).length,2,'Display style does not duplicate absolute-value bars: '+styledValue);

    assert.deepEqual(errors,[]);
    console.log('Browser regressions passed');
  }finally{
    await browser.close();
    await new Promise(done=>server.close(done));
  }
})().catch(error=>{
  console.error(error);
  if (process.env.GITHUB_ACTIONS) {
    const detail = String(error.stack || error).replaceAll('%','%25').replaceAll('\r','%0D').replaceAll('\n','%0A');
    console.log('::error::'+detail);
  }
  process.exitCode=1;
  server.close();
});
