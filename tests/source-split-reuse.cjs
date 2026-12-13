const assert = require('node:assert/strict');

module.exports = async function checkSplitReuse(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url);
    const source = '\\begin{document}\r\nOriginal paragraph.\n\\end{document}% end';
    await page.locator('#file').setInputFiles({
      name: 'reuse.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    const paper = page.locator('.ProseMirror');
    await paper.getByText('Original paragraph.', {exact: true}).waitFor();
    await paper.evaluate(element => {
      window.documentChanges = 0;
      element.editor.on('transaction', ({transaction}) => {
        if (transaction.docChanged) window.documentChanges++;
      });
    });
    await page.locator('[data-source-mode=split]').click();
    assert.equal(await page.evaluate(() => window.documentChanges), 0,
      'Opening the current preview must not replace the imported document');
    await page.locator('.cm-line').filter({hasText: 'Original paragraph.'}).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Edited.');
    await paper.getByText('Original paragraph. Edited.', {exact: true}).waitFor();
    assert.ok(await page.evaluate(() => window.documentChanges > 0));

    const focused = await page.locator('.cm-content').evaluate(node => {
      const view = node.cmView.view;
      const draft = view.state.doc.toString();
      const from = draft.indexOf('Edited.');
      view.dispatch({changes:{from, to:from+'Edited.'.length, insert:'Latest.'}});
      document.querySelector('[data-source-mode=body]').click();
      return document.activeElement.matches('main .ProseMirror');
    });
    assert.equal(focused, true, 'Switching to Document focuses prose in the same turn as the source edit');
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Immediate.');
    assert.match(await paper.textContent(), /Original paragraph\. Latest\. Immediate\./);

    const paragraphs=Array.from({length:100},(_,index)=>'Scroll paragraph '+index+'.');
    await page.locator('#file').setInputFiles({
      name:'scroll.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\begin{document}\r\n'+paragraphs.join('\r\n\r\n')+'\r\n\\end{document}'),
    });
    await page.locator('[data-source-mode=split]').click();
    const preview=page.locator('.tex-preview');
    await preview.waitFor();
    await page.locator('.cm-editor').evaluate(element=>element.querySelector('.cm-scroller').scrollTop=1500);
    await page.waitForFunction(()=>document.querySelector('.tex-preview').scrollTop>100);
    // A pending source-to-preview alignment can overwrite a programmatic
    // preview scroll and swallow its event. Let the preview settle first.
    await page.waitForFunction(()=>{
      const element=document.querySelector('.tex-preview'),now=performance.now();
      if(window.__previewStable!==element.scrollTop){window.__previewStable=element.scrollTop;window.__previewStableAt=now;return false;}
      return now-window.__previewStableAt>150;
    });
    // The source scroll above can clamp the preview at its maximum. Assigning
    // scrollHeight again would then be a no-op and fire no scroll event, so
    // reset the preview and wait for the source to follow before the final jump.
    await preview.evaluate(element=>element.scrollTop=0);
    await page.waitForFunction(()=>document.querySelector('.cm-editor .cm-scroller').scrollTop<100);
    await preview.evaluate(element=>element.scrollTop=element.scrollHeight);
    await page.waitForFunction(()=>document.querySelector('.cm-editor').textContent.includes('Scroll paragraph 99.'));
    await page.locator('[data-source-mode=body]').click();
    assert.equal(await paper.locator('p').count(),100);
  } finally {
    await page.close();
  }
};
