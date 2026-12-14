const assert = require('node:assert/strict');
const {revealToolbar, revealRibbonControl, setIndentOnSave} = require('./workspace-ui-helpers.cjs');

module.exports = async function checkContinuity(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url);
    await setIndentOnSave(page, false);
    const lineEnd = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End';
    const lineStart = process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home';
    const original = '\ufeff\\documentclass{article}\r\n\\begin{document}\nFirst  text. % untouched\r\n\r\nSecond \\emph{phrase}.\n\nThird.\r\n\\end{document}% tail';
    await page.evaluate(() => {
      window.savedLatex = null;
      window.showSaveFilePicker = async () => ({
        name: 'phase2.tex', createWritable: async () => ({
          write: async value => { window.savedLatex = value; }, close: async () => {},
        }),
      });
      navigator.clipboard.writeText = async value => { window.copiedLatex = value; };
    });
    const open = text => page.locator('#file').setInputFiles({
      name: 'phase2.tex', mimeType: 'text/plain', buffer: Buffer.from(text),
    });
    const mode = name => page.locator('[data-source-mode=' + name + ']').click();
    const paper = page.locator('main .ProseMirror');
    const paragraph = text => paper.locator('p').filter({hasText: text});
    const selection = () => paper.evaluate(el => {
      const {anchor, head} = el.editor.state.selection;
      return [anchor, head];
    });
    const source = async () => {
      await mode('source');
      await page.locator('.tex-actions button').nth(2).click();
      return page.evaluate(() => window.copiedLatex);
    };
    await open(original);
    await paragraph('Third.').click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.insertText('X');
    await paragraph('Third.X').waitFor();
    await page.keyboard.press('Shift+ArrowLeft');
    // Chromium may deliver selectionchange after the keyup. Check both
    // owners before capturing the selection for the source-mode round trip.
    await page.waitForFunction(() => {
      const {doc,selection:{from,to}}=document.querySelector('main .ProseMirror').editor.state;
      return document.getSelection().toString()==='X' && doc.textBetween(from,to)==='X';
    });
    const beforeSession = await selection();
    assert.notEqual(beforeSession[0], beforeSession[1]);
    await mode('split');
    await page.locator('.cm-content').evaluate(el => {
      const view = el.cmView.view;
      const from = view.state.doc.toString().indexOf('First');
      view.dispatch({changes: {from, to: from + 5, insert: 'Longer first'}});
    });
    await mode('source');
    await mode('body');
    await paragraph('Longer first').waitFor();
    await paragraph('Second').click();
    await page.keyboard.press(lineStart);
    await page.waitForFunction(() => {
      const { $head } = document.querySelector('main .ProseMirror').editor.state.selection;
      return $head.parentOffset === 0 && $head.parent.textContent.startsWith('Second');
    });
    const afterSession = await selection();
    await page.keyboard.press('ControlOrMeta+z');
    await paragraph('First').waitFor();
    assert.deepEqual(await selection(), beforeSession, 'undo restores the original rich selection, not new document offsets');
    assert.equal(await source(), original.slice(1).replace('Third.', 'Third.X'));
    await mode('body');
    await page.keyboard.press('ControlOrMeta+y');
    await paragraph('Longer first').waitFor();
    assert.deepEqual(await selection(), afterSession, 'redo restores the selection in the edited snapshot');

    const expected = original.replace('First', 'Longer first').replace('Third.', 'Third.XY');
    await paragraph('Third.X').click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.insertText('Y');
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(() => window.savedLatex !== null);
    assert.equal(await page.evaluate(() => window.savedLatex), expected);
    await open(expected);
    assert.equal(await source(), expected.slice(1), 'reopen and switch modes without changing any source text');
    await page.locator('.cm-content').evaluate(el => {
      const view = el.cmView.view;
      const pos = view.state.doc.toString().indexOf('Third.XY') + 'Third.XY'.length;
      view.dispatch({changes: {from: pos, insert: 'Z'}});
    });
    await mode('body');
    await paragraph('Third.XYZ').waitFor();
    await revealToolbar(page);
    const undo = page.locator('.ribbon [data-source-action="↶"]');
    if (!await undo.isVisible()) await page.locator('[data-group=home]').click();
    await revealRibbonControl(page, 'clipboard', undo);
    assert.ok(await undo.isEnabled(), 'source-only history must enable the Document undo button');
    await undo.click();
    assert.equal(await paper.getByText('Third.XY', {exact: true}).count(), 1);
    const redo = page.locator('.ribbon [data-source-action="↷"]');
    assert.ok(await redo.isEnabled(), 'the same checkpoint enables the Document redo button');
    await redo.click();
    assert.equal(await source(), expected.slice(1).replace('Third.XY', 'Third.XYZ'));

    // One transaction updates two owners, with a second transaction crossing
    // formatting runs. Check the real export and a fresh import, not just PM.
    const multi = '\\begin{document}\r\nLead \\textbf \t{bold} \\emph{italic} tail.\n\nFirst  word.\r\n\r\nSecond  word. % reference copy\n\nThird  word.\r\n\\end{document}% tail';
    const expectedMulti = multi.replace('{bold} \\emph{italic}', '{bo}\\emph{alic}')
      .replace('First ', 'FirstZ ').replace('Third ', 'ThirdB ');
    await open(multi);
    await mode('body');
    await paragraph('Lead bold italic tail.').waitFor();
    const replaceRich = async edits => paper.evaluate((el, edits) => {
      const {state, view} = el.editor;
      const position = ([needle, within]) => {
        let result;
        state.doc.descendants((node, at) => {
          const i = node.isText ? node.text.indexOf(needle) : -1;
          if (i >= 0) result = at + i + within;
        });
        if (result === undefined) throw Error('Missing rich segment: ' + needle);
        return result;
      };
      const tr = state.tr;
      for (const [a,b,insert] of edits) tr.insertText(insert, position(a), position(b));
      view.dispatch(tr);
      return el.editor.state.doc.eq(tr.doc);
    }, edits);
    assert.ok(await replaceRich([[['bold',2],['italic',2],'']]), 'visual edit straddles emphasis runs');
    assert.ok(await replaceRich([
      [['Third',5],['Third',5],'B'], [['First',5],['First',5],'Z'],
    ]), 'one transaction patches both non-adjacent owners');
    assert.equal(await source(), expectedMulti);
    await open(expectedMulti);
    await mode('body');
    assert.equal(await paper.locator('strong').textContent(), 'bo');
    assert.equal(await paper.locator('em').textContent(), 'alic');
    assert.equal(await paragraph('ThirdB').count(), 1);
  } finally {
    await page.close();
  }
};
