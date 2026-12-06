const assert = require('node:assert/strict');
const { chooseEngine, setIndentOnSave } = require('./workspace-ui-helpers.cjs');

module.exports = async (context, url) => {
  const page = await context.newPage();
  try {
    await page.goto(url);
    await setIndentOnSave(page, false);
    const source = '\\documentclass{article}\n\\begin{document}\nPlain paragraph.\n\\end{document}\n';
    await page.locator('input#file').setInputFiles({
      name: 'column-boundary.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await chooseEngine(page, 'xelatex');
    await page.locator('[data-source-mode=body]').click();
    await page.locator('.ProseMirror p').first().click();
    const result = await page.locator('.ProseMirror').evaluate(element => {
      const editor = element.editor;
      const before = editor.state.doc.toJSON();
      const available = ['addColumnBefore', 'addColumnAfter', 'deleteColumn'].map(command => editor.can()[command]());
      const executed = ['addColumnBefore', 'addColumnAfter', 'deleteColumn'].map(command => editor.commands[command]());
      return { before, after: editor.state.doc.toJSON(), available, executed };
    });
    assert.deepEqual(result.available, [false, false, false], 'column availability is safe outside tables');
    assert.deepEqual(result.executed, [false, false, false], 'column commands refuse an outside-table selection');
    assert.deepEqual(result.after, result.before, 'unavailable commands preserve the document');
  } finally {
    await page.close();
  }
};
