const assert = require('node:assert/strict');

module.exports = async function checkMarkerBatching(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url);
    await page.locator('#file').setInputFiles({
      name: 'marks.tex', mimeType: 'text/plain',
      buffer: Buffer.from('\\begin{document}\nFirst paragraph with spaces.\n\nSecond paragraph.\n\\end{document}'),
    });
    await page.locator('.ProseMirror').getByText('Second paragraph.', {exact: true}).waitFor();
    const group = page.locator('.space-overlay > g:nth-child(2)');
    await group.locator('circle').first().waitFor({state: 'attached'});
    await group.evaluate(marks => {
      const observer = new MutationObserver(() => {});
      observer.observe(marks, {childList: true});
      marks.closest('.document-page').addEventListener('lineae-markers-layout', () => {
        const records = observer.takeRecords();
        observer.disconnect();
        window.markerRedraw = {
          writes: records.length,
          added: records[0]?.addedNodes.length,
          visibleMarks: marks.childElementCount,
        };
      }, {once: true});
      window.dispatchEvent(new Event('lineae-layout'));
    });
    const redraw = await (await page.waitForFunction(() => window.markerRedraw)).jsonValue();
    assert.ok(redraw.visibleMarks > 1);
    assert.equal(redraw.writes, 0, 'Unchanged layout keeps its live marker groups');
    const editor=page.locator('.ProseMirror').first();
    await editor.evaluate(el=>{
      const paragraph=el.querySelector('p:last-of-type'),ed=el.editor;
      ed.commands.setTextSelection(ed.view.posAtDOM(paragraph,0)+paragraph.textContent.length);
      ed.view.focus();
    });
    const before=await group.evaluateHandle(marks=>({
      first:[...marks.querySelector('g').children],
      end:marks.querySelectorAll('text')[1].getAttribute('x'),
    }));
    await page.keyboard.press('Backspace');
    await page.waitForFunction(before=>{
      const el=document.querySelector('.ProseMirror');
      const ends=document.querySelectorAll('.space-overlay text');
      return el.editor.state.doc.lastChild.textContent==='Second paragraph' &&
        Number(ends[1].getAttribute('x'))<Number(before.end);
    },before);
    assert.ok(await before.evaluate(({first})=>first.length>0&&first.every(node=>node.isConnected)),
      'Deleting in the second paragraph preserves all first-paragraph marks');
  } finally {
    await page.close();
  }
};
