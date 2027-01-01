// Run after building Folio with the desktop text-style action dispatcher.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as initial} from '../apps/web/folio/sample.mjs';

const file=body=>['\\documentclass{article}','\\usepackage[normalem]{ulem}','\\usepackage{xcolor}',
  '\\usepackage{soul}','\\begin{document}',body,'\\end{document}',''].join('\r\n');
const source=file('Left Word and Line after.');
const trusted=new Set([initial,source]);
const {page,close}=await launchFolio({headless:true,inspect:true,trust:doc=>trusted.has(doc.source)});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const action=(key,value)=>page.evaluate(([k,v])=>folio.action(k,v),[key,value]);
const read=()=>page.evaluate(()=>folio.model.source);
async function ready(expected){
  if(expected)assert.equal(await read(),expected);
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
    null,{timeout:60000});
  assert.deepEqual(errors,[]);
}
async function select(word,collapsed=false){
  const at=(await read()).indexOf(word);
  assert.ok(at>=0);
  const point=await page.evaluate(at=>{
    const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===at&&!c.atom);
    if(!cell)throw Error('Missing native target '+at);
    const paper=document.querySelector('#paper');
    paper.scrollTop=cell.y*folio.scale-paper.clientHeight/2;
    const box=document.querySelector('#stack').getBoundingClientRect();
    return [box.left+(cell.x+.2*cell.width)*folio.scale,box.top+(cell.y+.5*cell.height)*folio.scale];
  },at);
  await page.mouse.click(...point);
  if(!collapsed)for(const c of word)await page.keyboard.press('Shift+ArrowRight');
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:at,head:at+(collapsed?0:word.length)});
}
try{
  await ready();
  await page.evaluate(source=>folio.open({source,name:'styles.tex',assets:new Map()}),source);
  await ready(source);await action('paper');
  await select('Word');
  // A style-only change retains the native text and baseline. The selected
  // strip may change width immediately, but it must not take the full
  // baseline skip for one frame between two native glyph boxes.
  const [priorBox,draft]=await page.evaluate(()=>{
    const geometry=()=>{
      const row=folio.layout.lines.find(l=>l.cells.some(c=>c.text==='W'));
      return {phase:folio.layout.phase,top:row.y,height:row.height,base:row.base};
    };
    const prior=geometry();
    folio.action('bold');
    return [prior,geometry()];
  });
  assert.equal(draft.phase,'draft');
  for(const key of ['top','height','base'])assert.ok(Math.abs(priorBox[key]-draft[key])<.01,key);
  await ready();
  await page.keyboard.press('Control+z');await ready(source);
  await select('Word');
  let label='Word',line='Line';
  const current=()=>file('Left '+label+' and '+line+' after.');
  for(const [key,value,next] of [
    ['fontFamily','Arial','\\textsf{Word}'],
    ['color','red','\\textsf{\\textcolor{red}{Word}}'],
    ['color','#12ae46','\\textsf{\\textcolor[HTML]{12AE46}{Word}}'],
    ['highlight','yellow','\\textsf{\\textcolor[HTML]{12AE46}{{\\sethlcolor{yellow}\\hl{Word}}}}'],
    ['highlight','#ffde84','\\textsf{\\textcolor[HTML]{12AE46}{{\\definecolor{lineaehl}{HTML}{FFDE84}\\sethlcolor{lineaehl}\\hl{Word}}}}'],
  ]){
    await action(key,value);label=next;await ready(current());console.log(key,value);
  }
  await select('Line');
  await action('underlineStyle','double');line='\\uuline{Line}';await ready(current());
  const before=current();
  await action('underlineStyle','wavy');line='\\uwave{Line}';await ready(current());
  await page.keyboard.press('Control+z');await ready(before);
  await page.keyboard.press('Control+Shift+z');await ready(current());
  await select('after',true);
  await action('color','blue');await action('color','red');await action('fontFamily','Consolas');
  assert.equal(await read(),current());
  await page.keyboard.type('X');
  const changed=current().replace('after','\\textcolor{red}{\\texttt{X}}after');
  await ready(changed);
  await action('source');await action('paper');await ready(changed);
  const [saved]=await Promise.all([page.waitForEvent('download'),action('tex')]);
  const bytes=await readFile(await saved.path());assert.equal(bytes.toString(),changed);
  const [pdf]=await Promise.all([page.waitForEvent('download'),page.locator('#pdf').click()]);
  const printed=execFileSync('pdftotext',['-layout',await pdf.path(),'-'],{encoding:'utf8'}).replace(/\s/g,'');
  // The independent LuaLaTeX PDF has four lasy6 leader glyphs. Poppler
  // extracts these as colons. They stay in the PDF and out of caret text.
  assert.equal(printed,'LeftWordand::::LineXafter.1');
  const visible=await page.evaluate(()=>folio.layout.lines.flatMap(l=>l.cells).map(c=>c.text).join(''));
  assert.equal(visible,'Left Word and Line Xafter.');
  trusted.add(changed);
  await page.evaluate(source=>folio.open({source,name:'reopened.tex',assets:new Map()}),bytes.toString());
  await ready(changed);await select('Word');
  console.log('PASS native font, colour, highlight, underline, pending, history, source, save, PDF, reopen');
}finally{await close();}
