import assert from 'node:assert/strict';

// Run in the desktop bridge so edits go through the same Modules dialog
// and the same source transaction as an actual Beta document.
export async function bibliographyFlow(page,surface,native){
  const original=[
    '\\documentclass{article}',
    '\\begin{filecontents*}[overwrite]{inline.bib}',
    '@book{alpha, title = "Original title", author={A. Doe}, year=2021, note={Leave unchanged}}',
    '\\end{filecontents*}',
    '\\makeindex','\\begin{document}',
    'Body\\index{Entry} with a citation \\cite{beta}.',
    '\\begin{thebibliography}{9}',
    '% Preserve this comment',
    '\\bibitem[B]{beta} Second entry.',
    '\\end{thebibliography}',
    '\\end{document}',
  ].join('\n');
  const changed=original.replace('Original title','Revised title');
  const saved=changed.replace('[B]{beta} Second entry.','[B2]{beta} Revised entry.');
  const source=surface.locator('#source .cm-content');
  const value=()=>source.evaluate(el=>el.cmView.view.state.doc.toString());
  const frame=page.frame({url:/\/folio\/index\.html/});
  const settle=async text=>{
    await frame.waitForFunction(({text,native})=>{
      const state=document.querySelector('#sheets canvas')?.state;
      return state?.source===text&&(!native||state.layout.phase==='converged');
    },{text,native},{timeout:30000});
    if(native)assert.equal(await surface.locator('#typesetter').textContent(),'LuaLaTeX');
    assert.equal(await value(),text);
  };
  const key=k=>page.keyboard.press(k);
  await page.locator('[data-source-mode=source]').click();
  await source.click();await key('Control+a');await page.keyboard.insertText(original);
  assert.equal(await value(),original);
  await page.locator('[data-source-mode=body]').click();
  await settle(original);
  const manager=page.locator('#bibliography-manager');
  const open=async()=>{
    await page.locator('[data-group=modules]').click();
    await page.locator('[aria-controls=bibliography-manager]').click();
    await manager.waitFor();
  };
  const save=manager.getByRole('button',{name:'Save reference'});
  const files=manager.getByLabel('Bibliography file');
  await open();
  assert.deepEqual(await files.locator('option').allTextContents(),['inline.bib · filecontents','thebibliography 2']);
  await manager.getByRole('button',{name:/Original title/}).click();
  await manager.getByLabel('Title',{exact:true}).fill('Revised title');
  await save.click();await settle(changed);
  await files.selectOption({label:'thebibliography 2'});
  await manager.getByRole('button',{name:/Second entry/}).click();
  await manager.getByLabel('Label',{exact:true}).fill('B2');
  await manager.getByLabel('Entry text',{exact:true}).fill('Revised entry.');
  await save.click();await settle(saved);
  await key('Escape');await manager.waitFor({state:'hidden'});
  await surface.locator('#input').focus();
  await key('Control+z');await settle(changed);
  await key('Control+z');await settle(original);
  await key('Control+y');await key('Control+y');await settle(saved);
  await key('Control+s');
  await page.waitForFunction(text=>window.saved===text,saved);
  await open();
  await manager.getByRole('button',{name:/Revised title/}).waitFor();
  await files.selectOption({label:'thebibliography 2'});
  await manager.getByRole('button',{name:/Revised entry/}).waitFor();
  assert.equal(await value(),saved);
  console.log('Beta inline BibTeX and bibitem changes, label, index preservation, history and save passed.');
}
