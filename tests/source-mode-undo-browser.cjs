const assert = require('node:assert/strict');

// Undo across the source/visual boundary must restore the author's exact
// spelling, and undoing a math edit must not hand MathLive's canonical
// reserialization back to the field. Run in CI via editor.cjs.
module.exports = async function checkSourceModeUndo(context, url) {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url);
    await page.evaluate(() => {
      const write = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async text => {
        await write(text);
        window.clipboardProbe = text;
      };
    });
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    const panel = page.locator('.tex-workspace');
    const readSource = async () => {
      await page.evaluate(() => { window.clipboardProbe = null; });
      await panel.getByRole('button', { name: /复制源码|Copy source/ }).click();
      await page.waitForFunction(() => window.clipboardProbe !== null);
      return page.evaluate(() => window.clipboardProbe);
    };
    const docText = () => page.locator('.ProseMirror').evaluate(node => node.textContent);
    const docContains = fragment => page.waitForFunction(
      fragment => document.querySelector('.ProseMirror')?.textContent.includes(fragment), fragment);
    const resumeDocument=async()=>{
      await page.locator('[data-source-mode=body]').click();
      await page.waitForFunction(()=>document.activeElement?.matches('main .ProseMirror'));
    };

    // M13: undo of a math edit restores the author's abbreviated spelling in
    // the field instead of MathLive's canonical reserialization.
    const mathSource = '\\documentclass{article}\n\\begin{document}\n$\\frac12+x$\n\nAfter.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({
      name: 'math-undo.tex', mimeType: 'text/plain', buffer: Buffer.from(mathSource),
    });
    const field = page.locator('math-field').first();
    const focusMathEnd=async()=>{
      await field.click();
      await page.waitForFunction(()=>{
        const math=document.querySelector('.ProseMirror math-field');
        return math===document.activeElement && !math._mathfield?.focusBlurInProgress;
      });
      await page.keyboard.press('End');
    };
    await focusMathEnd();
    await page.keyboard.type('y');
    await page.waitForFunction(() =>
      JSON.stringify(document.querySelector('.ProseMirror')?.editor?.state?.doc.toJSON()).includes('\\frac12+xy'));
    await page.keyboard.press(mod + '+z');
    await page.waitForFunction(() => {
      const doc = JSON.stringify(document.querySelector('.ProseMirror')?.editor?.state?.doc.toJSON());
      return doc.includes('\\frac12+x') && !doc.includes('\\frac12+xy');
    });
    assert.equal(await field.evaluate(field => field.value.replace(/\s/g, '')),
      '\\frac12+x', 'undo must hand the author spelling back to the math field');
    // A follow-up edit keeps the author spelling through the contained path.
    await focusMathEnd();
    await page.keyboard.type('z');
    await page.waitForFunction(() =>
      JSON.stringify(document.querySelector('.ProseMirror')?.editor?.state?.doc.toJSON()).includes('\\frac12+xz'));
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(), mathSource.replace('+x$', '+xz$'),
      'typing after undo preserves the untouched fraction spelling in the TeX source');
    await resumeDocument();

    // D3: rich edits made before a source session undo byte-exactly after the
    // session, and redo replays both the rich edit and the source edit.
    const plainSource = '\\documentclass{article}\n\\begin{document}\nFirst.\n\nSecond.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({
      name: 'cross-mode.tex', mimeType: 'text/plain', buffer: Buffer.from(plainSource),
    });
    await page.locator('.ProseMirror p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await docContains('First.X');
    await page.locator('[data-source-mode=source]').click();
    const content = panel.locator('.cm-content');
    await content.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');
    await page.keyboard.insertText('\nThird.\n');
    await resumeDocument();
    await docContains('Third.');
    // Undo pops the source session, then reverts the pre-session rich edit.
    await page.keyboard.press(mod + '+z');
    await page.waitForFunction(()=>{
      const editor=document.activeElement;
      return editor?.matches('main .ProseMirror') && editor.textContent.includes('First.X') &&
        !editor.textContent.includes('Third.');
    });
    await page.keyboard.press(mod + '+z');
    await page.waitForFunction(() => {
      const text = document.querySelector('.ProseMirror')?.textContent ?? '';
      return text.includes('First.') && !text.includes('First.X') && !text.includes('Third.');
    });
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(), plainSource,
      'undoing across the session restores every pre-session byte');
    // Redo replays the rich edit, then the source session edit.
    await resumeDocument();
    await page.keyboard.press(mod + '+y');
    await docContains('First.X');
    assert.ok(!(await docText()).includes('Third.'),'first redo replays only the preceding rich edit');
    await page.keyboard.press(mod + '+y');
    await page.waitForFunction(() => {
      const text = document.querySelector('.ProseMirror')?.textContent ?? '';
      return text.includes('First.X') && text.includes('Third.');
    });
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(),
      plainSource.replace('First.', 'First.X').replace('\n\\end{document}', '\n\nThird.\n\\end{document}'),
      'redo replays the rich edit and the source edit byte-exactly');

    console.log('PASS: cross-mode undo restores author math spelling and pre-session source bytes');
  } finally {
    await page.close();
  }
};
