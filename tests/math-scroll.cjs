const assert = require('node:assert/strict');
const {openXeReference} = require('./xe-reference-page.cjs');

async function checkMathScroll(browser, origin, mod) {
  const page = await browser.newPage({ viewport: { width: 1720, height: 935 }, locale: 'en-US' });
  const field = page.locator('.ProseMirror .math-display math-field');
  async function focusFormula(source, sheets) {
    await page.locator('#file').setInputFiles({ name:'scroll.tex', mimeType:'text/plain', buffer:Buffer.from(source) });
    await field.evaluate(() => {
      const zoom = document.querySelector('#document-zoom');
      zoom.value = '163';
      zoom.dispatchEvent(new Event('input'));
    });
    if (sheets) await page.waitForFunction(n => document.querySelector('.document-sheets')?.childElementCount === n, sheets);
    const point = await field.evaluate(async f => {
      const frame = () => new Promise(requestAnimationFrame);
      await document.fonts.ready;
      await frame();
      await frame();
      // Leave the prose caret offscreen and click directly into the equation.
      const editor = f.closest('.ProseMirror').editor;
      editor.commands.setTextSelection(1);
      editor.view.focus();
      const pane = f.closest('main'), scale = f.lineaePointerScale();
      pane.scrollTop += f.getBoundingClientRect().top * scale - 480;
      await frame();
      await frame();
      const rect = f.getBoundingClientRect();
      window.scrollSamples = [pane.scrollTop];
      pane.addEventListener('scroll', () => window.scrollSamples.push(pane.scrollTop));
      return [(rect.left + rect.width / 2) * scale, (rect.top + rect.height / 2) * scale];
    });
    await page.mouse.click(...point);
    await page.waitForFunction(() => document.activeElement.shadowRoot?.querySelector('.ML__caret'));
  }
  try {
    await page.goto(origin);
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.editor);
    const source = String.raw`\documentclass{article}
\begin{document}
${'A paragraph before the formula.\n\n'.repeat(30)}
\[ab-cd=a\left(bc\right)\]

\strut{}
\end{document}`;
    await focusFormula(source);
    const read = () => field.evaluate(async f => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return f.value;
    });
    const initial = await read();
    await page.keyboard.press('x');
    const edited = await read();
    assert.ok(edited.includes('x'));
    await page.keyboard.press(mod + '+z');
    assert.equal(await read(), initial);
    await page.keyboard.press(mod + '+Shift+z');
    assert.equal(await read(), edited);

    // MathLive moves its hidden input on the frame after composition starts.
    const aligned = await field.evaluate(async f => {
      const sink = f.shadowRoot.querySelector('[part~="keyboard-sink"]');
      const emit = (type, data) => sink.dispatchEvent(new CompositionEvent(type, {data, bubbles:true, composed:true}));
      const frame = () => new Promise(requestAnimationFrame);
      const caret = f.shadowRoot.querySelector('.ML__caret').getBoundingClientRect();
      emit('compositionstart', '');
      await frame();
      await frame();
      const input = sink.getBoundingClientRect();
      emit('compositionupdate', 'a');
      await frame();
      emit('compositionend', 'a');
      return Math.abs(input.left - caret.right) < 1 && Math.abs(input.top - caret.top) < 1;
    });
    const composed = await read();
    assert.notEqual(composed, edited);
    await page.keyboard.press('q');
    assert.ok((await read()).includes('q'));
    await page.keyboard.press('Backspace');
    assert.equal(await read(), composed);
    const samples = await page.evaluate(() => window.scrollSamples);
    assert.ok(samples[0] > 200 && Math.max(...samples) - Math.min(...samples) <= 1, JSON.stringify(samples));
    assert.ok(aligned, 'IME input should be next to the visible formula caret');

    // At a page boundary, changing a to a fraction can move the
    // display to the previous sheet. The focused field must remain in view.
    await openXeReference(page, origin);
    const bottom = browser.browserType().name() === 'webkit' ? 130 : 110;
    await focusFormula(String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage[top=125pt,bottom=${bottom}pt]{geometry}
\begin{document}
${'A\n\n'.repeat(45)}
\[a\]
\end{document}`, 2);
    await field.evaluate(f => { f.position = f.lastOffset; });
    const top = () => field.evaluate(f => f.getBoundingClientRect().top * f.lineaePointerScale());
    const before = await top();
    for (const key of ['/', 'x', 'a']) {
      if (key === 'a') await field.evaluate(f => f.executeCommand('selectAll'));
      await page.keyboard.press(key);
      const value = await read();
      if (key === 'a') assert.equal(value, 'a');
      else assert.ok(value.includes('\\frac'));
      assert.ok(Math.abs(await top() - before) < 20, 'display moved away during repagination');
    }
  } finally {
    await page.close();
  }
}

module.exports = { checkMathScroll };
