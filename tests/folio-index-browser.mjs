import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const native=process.argv.includes('--native');
const source=[
  '\\documentclass[fontset=fandol]{ctexart}',
  '\\usepackage{makeidx}',
  '\\makeindex',
  '\\begin{document}',
  'Before\\index{First entry} after.',
  '',
  '汉字\\index{sort@中文}后文。',
  '',
  'A\\label{position}BC.',
  '',
  'A new citation.',
  '\\end{document}',
].join('\r\n');
const {page,close}=await launchFolio({headless:true,inspect:true,trust:doc=>native&&[sample,source].includes(doc.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const press=k=>page.keyboard.press(k);
async function check(text){
  assert.equal(await page.evaluate(()=>folio.model.source),text);
  if(native){
    await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
      null,{timeout:45000});
    assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  }
  assert.deepEqual(errors,[]);
}
async function point(at,mark){
  return page.evaluate(({at,mark})=>{
    const cells=folio.layout.lines.flatMap(l=>l.cells);
    const c=cells.find(c=>c.from===at&&!!c.atom===mark);
    if(!c||mark&&(!c.atom.writeMark||c.width!==0))throw Error('Missing paper target '+at+' in '+JSON.stringify(
      cells.map(c=>[c.from,c.to,c.width,c.atom?.type])));
    const paper=document.querySelector('#paper');
    paper.scrollTop=c.y*folio.scale-paper.clientHeight/2;
    const r=document.querySelector('#stack').getBoundingClientRect();
    return [r.left+(c.x+c.width*.15)*folio.scale,r.top+(c.y+(mark?2:c.height*.58))*folio.scale];
  },{at,mark});
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({source,name:'index.tex',assets:new Map()}),source);
  await check(source);
  const at=source.indexOf('\\label{position}');
  await page.mouse.dblclick(...await point(at,true));
  const label=page.locator('[data-kind=label][open] [name=key]');
  assert.equal(await label.inputValue({timeout:3000}),'position');
  await label.fill('revised');await press('Enter');
  const amended=source.replace('position','revised');
  await check(amended);
  await page.mouse.click(...await point(amended.indexOf('BC.'),false));
  await page.keyboard.insertText('X');await check(amended.replace('BC.','XBC.'));
  await press('Control+z');await press('Control+z');await check(source);
  const dialog=page.locator('[data-kind=index][open]');
  const input=dialog.locator('[name=key]');
  for(const [old,key,next,letter] of [['First entry','New entry',' after','Q'],['sort@中文','sort@术语','后文','改']]){
    const at=source.indexOf('\\index{'+old+'}');
    await page.mouse.dblclick(...await point(at,true));
    assert.equal(await input.inputValue({timeout:3000}),old);
    await input.fill('bad!entry');await press('Enter');
    assert.ok(await dialog.isVisible());
    await input.fill(key);await press('Enter');
    const revised=source.replace(old,key);
    await check(revised);
    await page.mouse.click(...await point(revised.indexOf(next),false));
    await page.keyboard.insertText(letter);
    const changed=revised.replace(next,letter+next);
    await check(changed);
    await press('Control+z');await check(revised);
    await press('Control+z');await check(source);
    await press('Control+y');await press('Control+y');await check(changed);
    await press('Control+z');await press('Control+z');await check(source);
  }
  await page.mouse.click(...await point(source.indexOf(' citation'),false));
  await page.keyboard.type('\\index');await press('Enter');
  await input.fill('Additional entry',{timeout:3000});await press('Enter');
  const after=source.replace(' citation','\\index{Additional entry} citation');
  await check(after);
  await page.locator('[data-action=source]:visible').first().click();
  assert.equal(await page.evaluate(()=>folio.cm.state.doc.toString()),after.replaceAll('\r\n','\n'));
  await page.locator('[data-action=paper]:visible').first().click();await check(after);
  console.log('Index writes, paper markers, neighboring Chinese and English text, history, source round trip passed.',native?'rtex':'Draft');
}finally{await close();}
