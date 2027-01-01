import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const fixture=[
  '\\documentclass{article}','\\begin{document}','Before. After.',
  '\\begin{thebibliography}{9}',
  '\\bibitem[S]{smith} Smith.',
  '\\bibitem{brown} Brown.',
  '\\end{thebibliography}','\\end{document}',
].join('\r\n');
const at=fixture.indexOf('. After.');
const saved=fixture.replace('. After.','\\cite{smith, brown}. After.');
const edited=saved.replace('Smith.','Smith \\& Jones.');
const root=[
  '\\documentclass{article}',
  '\\begin{filecontents*}{inline.bib}', '@book{draft,title={An embedded reference}}','\\end{filecontents*}',
  '\\begin{document}','\\input{ch/live}','','\\input{ch/list}','\\end{document}',
].join('\n');
const trusted=new Set([sample,fixture,saved,edited]);
const nativeChapter=process.argv.includes('--native');
if(nativeChapter)trusted.add(root);
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>trusted.has(args.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const key=k=>page.keyboard.press(k);
const source=()=>page.evaluate(()=>folio.model.source);
async function settled(){
  await page.waitForFunction(()=>window.folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision,
    null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  assert.deepEqual(errors,[]);
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await settled();
  await page.evaluate(source=>folio.open({name:'citations.tex',source,assets:new Map()}),fixture);
  await settled();
  const cite=page.locator('dialog[data-kind=cite][open]');
  const picker=cite.locator('[data-citations]');
  const add=cite.getByRole('button',{name:'Add key'});
  const open=async()=>{
    await page.evaluate(at=>folio.select({anchor:at,head:at}),at);
    await page.keyboard.type('\\cite');await key('Enter');await picker.waitFor({state:'visible'});
  };
  await open();await add.click();await add.click();
  await picker.selectOption({label:'brown · Brown.'});await add.click();
  assert.equal(await cite.locator('[name=key]').inputValue(),'smith, brown');
  await cite.locator('[type=submit]').click();
  await settled();assert.equal(await source(),saved);
  await open();await cite.getByRole('button',{name:'Edit entry'}).click();
  const title=page.locator('dialog[data-kind=citation-entry][open] input[name=title]');
  assert.equal(await title.inputValue(),'Smith.');
  await title.fill('Smith & Jones.');await title.press('Enter');
  await settled();assert.equal(await source(),edited);
  await key('Control+z');assert.equal(await source(),saved);
  await key('Control+z');assert.equal(await source(),fixture);
  await key('Control+y');await key('Control+y');assert.equal(await source(),edited);
  await settled();
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:at,head:at});
  await page.evaluate(source=>folio.open({name:'citations.tex',source,assets:new Map()}),edited);
  await settled();await open();
  assert.equal(await picker.locator('option').first().textContent(),'smith · Smith & Jones.');
  await key('Escape');assert.equal(await source(),edited);
  // Compile the main file while changing only the active chapter.
  const chapter='Before. After.';
  await page.evaluate(({chapter,root})=>{
    const path='ch/live.tex';
    const assets=new Map([
      ['ch/list.tex',new Blob(['\\begin{thebibliography}{9}\n\\bibitem{remote} A sibling.\n\\end{thebibliography}'])],
      ['orphan.tex',new Blob(['\\begin{thebibliography}{9}\n\\bibitem{unused} Orphan.\n\\end{thebibliography}'])],
    ]);
    folio.open({source:chapter,name:'live.tex',path,entry:{path,source:root,mainFile:'main.tex'},assets});
  },{chapter,root});
  if(nativeChapter)await settled();
  await page.waitForFunction(()=>!document.querySelector('#input').disabled&&folio.layout.lines.length,null,{timeout:4000});
  await page.evaluate(()=>folio.select({anchor:6,head:6}));
  await page.keyboard.type('\\cite');await key('Enter');await picker.waitFor({state:'visible'});
  const remote='remote · A sibling.';
  assert.deepEqual((await picker.locator('option').allTextContents()).sort(),['draft · An embedded reference',remote]);
  const edit=cite.getByRole('button',{name:'Edit entry'});
  for(const label of ['draft · An embedded reference',remote]){
    await picker.selectOption({label});
    assert.ok(await edit.isDisabled());
  }
  await add.click();await cite.locator('[type=submit]').click();
  const cited='Before\\cite{remote}. After.';
  assert.equal(await source(),cited);
  await key('Control+z');assert.equal(await source(),chapter);
  await key('Control+y');assert.equal(await source(),cited);
  if(nativeChapter)await settled();
  assert.deepEqual(errors,[]);
  console.log('Native inline citations, edit and reopening, and project lookup and history passed.',nativeChapter?'rtex':'Draft');
}finally{await close();}
