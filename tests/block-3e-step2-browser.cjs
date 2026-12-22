const assert = require('node:assert/strict');
const {openXeReference} = require('./xe-reference-page.cjs');

const doc = body => ['\\documentclass{article}', '\\usepackage{alltt}', '\\begin{document}', body, '\\end{document}', ''].join('\n');
const baseBody = [
  '\\begin{verbatim*}',
  "  a  b\t'q' `g`  ",
  'starline',
  '\\end{verbatim*}',
  '',
  '\\begin{alltt}',
  '  \\textbf{bold} \\(x^2\\)',
  '$dollar$ 50%',
  '\\end{alltt}',
].join('\n');
const base = doc(baseBody);

async function loadFile(page, name, text) {
  await page.locator('input#file').setInputFiles({name, mimeType: 'text/plain', buffer: Buffer.from(text)});
}

const readSource = page => page.locator('.tex-code .cm-content').evaluate(el => el.cmView.view.state.doc.toString());
const waitSource = (page, expected) => page.waitForFunction(value => {
  const el = document.querySelector('.tex-code .cm-content');
  return el?.cmView?.view?.state.doc.toString() === value;
}, expected);

module.exports = async function test(context, url) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await openXeReference(page, url);
    await loadFile(page, 'literal.tex', base);
    await page.locator('.ProseMirror pre[data-tex-literal="verbatim*"]').waitFor({state: 'attached'});
    await page.locator('.ProseMirror blockquote[data-alltt]').waitFor({state: 'attached'});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre[data-tex-literal="verbatim*"]')
      ?.querySelector('.tex-literal-glyph'));
    const styles = await page.evaluate(() => {
      const pre = document.querySelector('.ProseMirror pre[data-tex-literal="verbatim*"]');
      const block = document.querySelector('.ProseMirror blockquote[data-alltt]');
      const p = block.querySelector(':scope > p');
      const preStyle = getComputedStyle(pre), pStyle = getComputedStyle(p);
      return {
        visible: pre.dataset.texVisibleSpaces,
        preWhiteSpace: preStyle.whiteSpace,
        prePadding: preStyle.padding,
        preMarginTop: preStyle.marginTop,
        preMarginRight: preStyle.marginRight,
        preMarginBottom: parseFloat(preStyle.marginBottom),
        preMarginLeft: preStyle.marginLeft,
        pWhiteSpace: pStyle.whiteSpace,
        pMargin: pStyle.margin,
        pLineHeight: pStyle.lineHeight,
        pMinHeight: pStyle.minHeight,
        visibleGlyphs: [...pre.querySelectorAll('.tex-literal-glyph')].map(n => n.dataset.texGlyph),
      };
    });
    assert.equal(styles.visible, 'true');
    assert.equal(styles.preWhiteSpace, 'pre');
    assert.equal(styles.prePadding, '0px');
    assert.equal(styles.preMarginTop, '0px');
    assert.equal(styles.preMarginRight, '0px');
    assert.equal(styles.preMarginLeft, '0px');
    assert.ok(styles.preMarginBottom > 0);
    assert.equal(styles.pWhiteSpace, 'pre');
    assert.equal(styles.pMargin, '0px');
    assert.equal(styles.pMinHeight, styles.pLineHeight);
    assert.ok(styles.visibleGlyphs.length > 0 && styles.visibleGlyphs.every(glyph => glyph === '␣'));
    assert.equal(await page.locator('.ProseMirror pre[data-tex-literal="verbatim*"]').textContent(),
      "  a  b\t'q' `g`  \nstarline");

    // Edit one alltt text character; only the body bytes change and undo/redo restore it.
    await page.locator('.ProseMirror').evaluate(el => {
      const editor = el.editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes('bold')) target = pos + node.text.indexOf('bold') + 4;
      });
      editor.commands.setTextSelection(target);
      editor.view.focus();
    });
    await page.keyboard.type('X');
    const editedAlltt = base.replace('\\textbf{bold}', '\\textbf{boldX}');
    await waitSource(page, editedAlltt);
    assert.equal(await readSource(page), editedAlltt);
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitSource(page, editedAlltt);
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);

    // Edit an inline formula in alltt; only the formula body bytes change.
    await page.locator('.ProseMirror').evaluate(el => {
      const editor = el.editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'math') target = {pos, node};
      });
      editor.view.dispatch(editor.state.tr.setNodeMarkup(target.pos, undefined,
        {...target.node.attrs, latex: 'x^2+1'}));
    });
    const editedMath = base.replace('\\(x^2\\)', '\\(x^2+1\\)');
    await waitSource(page, editedMath);
    assert.equal(await readSource(page), editedMath);
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitSource(page, editedMath);
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);

    // Edit one verbatim* character; star and wrapper stay unchanged.
    await page.locator('.ProseMirror').evaluate(el => {
      const editor = el.editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'codeBlock' && node.textContent.includes("'q'")) {
          target = pos + 1 + node.textContent.indexOf("'q'") + 3;
        }
      });
      editor.commands.setTextSelection(target);
      editor.view.focus();
    });
    await page.keyboard.type('Z');
    const editedStar = base.replace("'q'", "'q'Z");
    await waitSource(page, editedStar);
    assert.ok((await readSource(page)).includes('\\begin{verbatim*}'));
    assert.ok((await readSource(page)).includes('\\end{verbatim*}'));
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitSource(page, editedStar);
    await page.keyboard.press('ControlOrMeta+z');
    await waitSource(page, base);

    // T1 verbatim glyphs: default curly; upquote keeps ASCII straight glyphs without rewriting source.
    const quoteBody = '\\begin{verbatim}\n\'q\' `g`\n\\end{verbatim}';
    const t1Preamble = ['\\documentclass{article}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}'];
    const withoutUpquote = [...t1Preamble, '\\begin{document}', quoteBody, '\\end{document}', ''].join('\n');
    await loadFile(page, 't1.tex', withoutUpquote);
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.texVerbatimQuotes === 'tex');
    await page.waitForFunction(() => document.querySelector('.ProseMirror .tex-literal-glyph[data-tex-glyph="’"]'));
    const t1 = await page.evaluate(() => {
      const pre = document.querySelector('.ProseMirror pre[data-tex-literal="verbatim"]');
      return {
        quotes: document.querySelector('.document-page').dataset.texVerbatimQuotes,
        upquote: document.querySelector('.document-page').dataset.texVerbatimUpquote,
        glyphs: [...pre.querySelectorAll('.tex-literal-glyph')].map(n => n.dataset.texGlyph),
        text: pre.textContent,
      };
    });
    assert.equal(t1.quotes, 'tex');
    assert.equal(t1.upquote, 'false');
    assert.deepEqual([...new Set(t1.glyphs)].sort(), ['‘', '’'].sort());
    assert.equal(t1.text, "'q' `g`", 'source characters are never rewritten');
    const withUpquote = [...t1Preamble, '\\usepackage{upquote}', '\\begin{document}', quoteBody, '\\end{document}', ''].join('\n');
    await loadFile(page, 't1-up.tex', withUpquote);
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.texVerbatimQuotes === 'ascii');
    const up = await page.evaluate(() => {
      const pre = document.querySelector('.ProseMirror pre[data-tex-literal="verbatim"]');
      return {
        quotes: document.querySelector('.document-page').dataset.texVerbatimQuotes,
        upquote: document.querySelector('.document-page').dataset.texVerbatimUpquote,
        glyphs: [...pre.querySelectorAll('.tex-literal-glyph')].map(n => n.dataset.texGlyph),
        text: pre.textContent,
      };
    });
    assert.equal(up.quotes, 'ascii');
    assert.equal(up.upquote, 'true');
    assert.deepEqual(up.glyphs, []);
    assert.equal(up.text, "'q' `g`");

    // Unsupported alltt commands remain Raw and cannot open the structured container.
    await loadFile(page, 'raw-alltt.tex', doc('\\begin{alltt}\n\\input{evil}\n\\end{alltt}'));
    await page.locator('.ProseMirror blockquote[data-alltt]').waitFor({state: 'detached'}).catch(() => {});
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre[data-raw]')?.textContent.includes('\\input{evil}'));
    assert.equal(await page.locator('.ProseMirror blockquote[data-alltt]').count(), 0);
    assert.equal(await page.locator('.ProseMirror pre[data-raw]').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};
