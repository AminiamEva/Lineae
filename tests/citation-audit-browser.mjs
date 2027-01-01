import {createXeReferenceServer,openXeReference} from './xe-reference-page.cjs';
import {revealToolbar} from './workspace-ui-helpers.cjs';
import {readBibliographyMetadata} from '../apps/web/src/editor/project-assets.js';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {test,after} from 'node:test';
const runtime=await build({entryPoints:['apps/web/src/editor/citation-library.js'],bundle:true,write:false,format:'iife',globalName:'citations'});
const browser=await chromium.launch();
after(()=>browser.close());
async function fixture(t,text='@book{one,title={First}}\n@misc{two,title={Second}}',source='\\cite{one}'){
  const page=await browser.newPage({viewport:{width:1280,height:960}});
  t.after(()=>page.close());
  page.setDefaultTimeout(3500);
  await page.addScriptTag({content:runtime.outputFiles[0].text});
  page.on('dialog',d=>d.accept());
  await page.evaluate(async({text,source})=>{
    window.library=citations.createCitationLibrary({registerAssets:false});
    await library.addFile(new File([text],'refs.bib'));
    window.events=[];
    citations.openCitationPanel({library,texSource:source,onChange:()=>events.push('changed'),
      onRename:({newKey})=>events.push(newKey),onInsertCitation:({command})=>events.push(command),
      onInsertBibliography:({command})=>events.push(command),onInsert:entry=>events.push(entry.key)});
  },{text,source});
  return page;
}
const choose=page=>page.locator('.citation-entry button').first();
const insert=page=>page.locator('.citation-panel > .editor-dialog-actions button').last();
const edit=page=>page.locator('.citation-entry').first().locator('button').nth(1).click();
const entry=page=>page.locator('.citation-entry-editor');
test('E11 deselecting the only entry disarms insertion',async t=>{
  const page=await fixture(t);
  await choose(page).click();await choose(page).click();
  assert.equal(await insert(page).isDisabled(),true);
});
test('E12 a deleted entry cannot be inserted by an outstanding selection',async t=>{
  const page=await fixture(t);
  await choose(page).click();
  await page.locator('.citation-entry').first().locator('button').last().click();
  assert.equal(await page.locator('.citation-entry').count(),1);
  assert.equal(await insert(page).isDisabled(),true);
});
test('E13 pre-note only still occupies the first of two optional citation arguments',async t=>{
  const page=await fixture(t);
  await choose(page).click();
  await page.locator('.citation-panel > select').last().selectOption('parencite');
  await page.locator('.citation-panel > input:not([type])').first().fill('see');
  await insert(page).click();
  assert.deepEqual(await page.evaluate(()=>events),['\\parencite[see][]{one}']);
});
test('E14 renaming and editing the title together saves both changes',async t=>{
  const page=await fixture(t);
  await edit(page);
  await entry(page).locator('input').first().fill('updated');
  await entry(page).locator('[data-field=title]').fill('New');
  await entry(page).locator('button[type=submit]').click();
  assert.equal(await page.evaluate(()=>library.entries.find(e=>e.key==='updated')?.title),'New');
});
test('E15 a trimmed bibliography key is used consistently for the TeX rename',async t=>{
  const page=await fixture(t);
  await edit(page);
  await entry(page).locator('input').first().fill('  updated  ');
  await entry(page).locator('button[type=submit]').click();
  assert.equal(await page.evaluate(()=>library.entries[0].key),'updated');
  assert.equal(await page.evaluate(()=>events.at(-1)),'updated');
});
test('E16 a style alone does not authorize an empty database command',async t=>{
  const page=await fixture(t,undefined,'\\bibliographystyle{plain}');
  await page.locator('.citation-panel > button').filter({hasText:/插入参考文献列表|Insert bibliography list/}).click();
  assert.deepEqual(await page.evaluate(()=>events),[]);
});
test('E17 search redraw keeps selection visible when the entry reappears',async t=>{
  const page=await fixture(t);
  await choose(page).click();
  const search=page.locator('input[type=search]');
  await search.fill('Second');await search.fill('');
  assert.equal(await choose(page).getAttribute('aria-selected'),'true');
});
test('E18 picking a duplicate and editing it targets that occurrence',async t=>{
  const page=await fixture(t,'@book{one,title={First}}\n@misc{one,title={Second}}');
  await page.locator('details summary').first().click();
  await page.locator('details button').last().click();
  await edit(page);
  await entry(page).locator('[data-field=title]').fill('New');
  await entry(page).locator('button[type=submit]').click();
  assert.deepEqual(await page.evaluate(()=>library.search('',{file:'refs.bib'}).map(e=>e.title)),['First','New']);
});
test('E06 the file picker resolves concatenated fields before importing',async t=>{
  const page=await fixture(t);
  await page.locator('.citation-panel input[type=file]').last().setInputFiles({
    name:'batch.bib',mimeType:'text/plain',buffer:Buffer.from('@string{root="Part"}\n@book{p,title=root # " two"}'),
  });
  await page.waitForFunction(()=>library.entries.length===3);
  assert.equal(await page.evaluate(()=>library.entries[2].title),'Part two');
});
test('E19–E20 actual editor writes TeX commands, metadata, and a reversible synchronized rename',async t=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const page=await browser.newPage({viewport:{width:1500,height:980}});
  t.after(()=>page.close());
  page.setDefaultTimeout(8000);
  page.on('dialog',d=>d.accept());
  await openXeReference(page,'http://127.0.0.1:'+server.address().port+'/');
  const tex='\\documentclass{article}\n\\usepackage{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\n\nCitation here \\cite{one}.\n\n\\end{document}\n';
  await page.locator('input[type=file]').first().setInputFiles({name:'work.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
  const paragraph=page.locator('.ProseMirror p').filter({hasText:'Citation here'}).first();
  const open=async()=>{
    await paragraph.click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await revealToolbar(page);
    await page.locator('[data-group=reference]').click();
    await page.getByRole('button',{name:'cite',exact:true}).click();
  };
  const source=async()=>{
    await page.locator('[data-source-mode=source]').click();
    const draft=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    await page.locator('[data-source-mode=body]').click();
    return draft;
  };
  const bib='@book{one,title={First}}\n@misc{two,title={Second}}';
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),open()]);
  await chooser.setFiles({name:'refs.bib',mimeType:'text/plain',buffer:Buffer.from(bib)});
  await choose(page).waitFor();
  const close=()=>page.locator('.citation-panel > .editor-dialog-actions button').first().click();
  await close();
  const imported=await source();
  assert.equal(readBibliographyMetadata(imported).sources[0].sourceText,bib);
  await open();
  await edit(page);
  await entry(page).locator('input').first().fill('  updated  ');
  await entry(page).locator('[data-field=title]').fill('New');
  await entry(page).locator('button[type=submit]').click();
  await close();
  const renamed=await source();
  assert.ok(renamed.includes('\\cite{updated}'));
  assert.ok(readBibliographyMetadata(renamed).sources[0].sourceText.includes('@book{updated,title={New}}'));
  await paragraph.click();
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await source(),imported);
  await paragraph.click();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await source(),renamed);
  await open();
  await choose(page).click();
  await page.locator('.citation-panel > select').last().selectOption('parencite');
  await page.locator('.citation-panel > input:not([type])').first().fill('see');
  await insert(page).click();
  const cited=await source();
  assert.equal(cited,renamed.replace('\\cite{updated}.','\\cite{updated}.\\parencite[see][]{updated}'));
  await open();
  await page.locator('.citation-panel > button').filter({hasText:/插入参考文献列表|Insert bibliography list/}).click();
  assert.ok((await source()).includes('\\printbibliography'));
  await paragraph.click();
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await source(),cited);
});
test('E21 an asynchronous desktop cancellation cannot delete a bibliography record',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{window.confirm=()=>new Promise(resolve=>{window.decide=resolve;});});
  await page.locator('.citation-entry').first().locator('button').last().click();
  await page.waitForFunction(()=>typeof window.decide==='function');
  assert.equal(await page.evaluate(()=>library.entries.length),2);
  await page.evaluate(()=>window.decide(false));
  assert.equal(await page.evaluate(()=>library.entries.length),2);
  assert.deepEqual(await page.evaluate(()=>events),[]);
});
test('E21 declining asynchronous synchronization preserves in-text keys',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{window.confirm=async()=>false;});
  await edit(page);
  await entry(page).locator('input').first().fill('newKey');
  await entry(page).locator('button[type=submit]').click();
  assert.equal(await page.evaluate(()=>library.entries[0].key),'newKey');
  assert.deepEqual(await page.evaluate(()=>events),['changed']);
});
test('E21 a late confirmation cannot delete from the replacement library',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{window.confirm=()=>new Promise(resolve=>{window.decide=resolve;});});
  await page.locator('.citation-entry').first().locator('button').last().click();
  await page.waitForFunction(()=>typeof window.decide==='function');
  await page.evaluate(()=>{
    library.restoreState({sources:[{path:'refs.bib',sourceText:'@misc{one,title={Replacement}}'}]});
    window.decide(true);
  });
  assert.equal(await page.evaluate(()=>library.entries[0].title),'Replacement');
  assert.deepEqual(await page.evaluate(()=>events),[]);
});
test('E21 a failed confirmation is never authorization to mutate the library',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{window.confirm=async()=>{throw new Error('Decision unavailable')};});
  await page.locator('.citation-entry').first().locator('button').last().click();
  assert.equal(await page.evaluate(()=>library.entries.length),2);
  assert.deepEqual(await page.evaluate(()=>events),[]);
  assert.match(await page.locator('.citation-panel [role=status]').textContent(),/Decision unavailable/);
});
