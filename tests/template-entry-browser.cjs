const assert=require('node:assert/strict');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

module.exports=async function verifyTemplateEntry(browser,url) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const start=page.locator('#start-page');
  const direct=page.locator('[data-document-action=templates]');
  const back=start.locator('[data-library-back]');
  const action=id=>start.locator('[data-start-action="'+id+'"]');
  const tile=id=>start.locator('[data-template-id="'+id+'"]');
  const ids=()=>start.locator('[data-template-id]').evaluateAll(nodes=>nodes.map(node=>node.dataset.templateId));
  const create=start.locator('[data-create-template]');
  const focused=control=>control.evaluate(node=>node===document.activeElement);
  const escape=()=>page.keyboard.press('Escape');
  try {
    await page.goto(url);
    await openFileRibbon(page);
    assert.equal(await direct.getAttribute('aria-controls'),'start-page');
    await direct.press('Enter');
    assert.equal(await focused(start.locator('.start-search input')),true);
    assert.equal(await back.innerText(),'Back to editor');
    await start.locator('[data-kind=project][data-template-id]').first().waitFor();
    await escape();
    assert.equal(await start.isVisible(),false);
    assert.equal(await focused(direct),true);

    await direct.click();
    await tile('report-xetex').click();
    await start.getByRole('combobox',{name:'Document language'}).selectOption('zh');
    await create.click();
    await start.waitFor({state:'hidden'});
    await page.locator('[data-source-mode=source]').click();
    const editor=page.locator('.cm-content');
    assert.match(await editor.textContent(),/报告标题/);
    await editor.click();
    await page.keyboard.insertText('% keep this draft');
    await openFileRibbon(page);
    await direct.click();
    await tile('book-xetex').click();
    await create.click();
    await page.locator('[data-save-choice=cancel]').click();
    await start.locator('[data-create-template]:focus').waitFor();
    await escape();
    assert.equal(await focused(tile('book-xetex')),true);
    await back.click();
    assert.equal(await start.isVisible(),false);
    assert.match(await editor.textContent(),/keep this draft/);

    await (await openFileRibbon(page)).locator('#open-start-page').click();
    await action('library').click();
    assert.equal(await back.innerText(),'Back to start');
    await start.locator('[data-category=recent]').click();
    assert.deepEqual(await ids(),['book-xetex','report-xetex']);
    await start.locator('[data-facet=used]').click();
    assert.deepEqual(await ids(),['report-xetex']);
    await back.click();
    assert.equal(await focused(action('library')),true);
    await action('library-nav').click();
    await escape();
    assert.equal(await focused(action('library-nav')),true);
    await escape();
    assert.equal(await start.isVisible(),false);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
};
