import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as initial} from '../apps/web/folio/sample.mjs';

const native=process.argv.includes('--native');
const source=['\\documentclass{article}','\\usepackage[normalem]{ulem}','\\usepackage{graphicx,xcolor,hyperref}',
  '\\begin{document}','Before {\\bfseries % preserve\r\n  \\itshape Alpha} after.','',
  'Left \\uline{Label} right.','','Read \\hyperlink{page.1}{Target} here.','',
  'Open \\textup{Plain} end.','',
  '{\\fontsize{14pt}{16pt}\\selectfont \\bfseries Delta} and \\textcolor[RGB]{0,0,255}{Azure}.','',
  'Left \\\\*[4pt]Below \\raisebox{1pt}[2ex][1ex]{Raised} and \\makebox[5em][l]{Aligned}.','',
  '\\end{document}',''].join('\r\n');
async function draft(){
  const browser=await chromium.launch(),page=await browser.newPage();
  await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
  return {page,close:()=>browser.close()};
}
const {page,close}=native
  ?await launchFolio({headless:true,inspect:true,trust:doc=>[initial,source].includes(doc.source)})
  :await draft();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=()=>page.evaluate(()=>folio.model.source);
const action=name=>page.locator('[data-action="'+name+'"]:visible').first().click();
async function ready(){
  if(native){
    await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
      document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:45000});
    assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  }
  assert.deepEqual(errors,[]);
}
async function check(expected){
  assert.equal(await read(),expected);
  await ready();
}
async function click(at){
  const pos=await page.evaluate(at=>{
    const c=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===at);
    if(!c||c.atom)throw Error('Missing editable glyph at '+at+' in '+folio.model.source.slice(at-1,at+8));
    const paper=document.querySelector('#paper');
    paper.scrollTop=c.y*folio.scale-paper.clientHeight/2;
    const r=document.querySelector('#stack').getBoundingClientRect();
    return [r.left+(c.x+c.width*.18)*folio.scale,r.top+(c.y+c.height*.5)*folio.scale];
  },at);
  await page.mouse.click(...pos);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),at);
}
try{
  await page.waitForFunction(()=>window.folio?.layout);
  await ready();
  await page.evaluate(source=>folio.open({source,name:'package.tex',assets:new Map()}),source);
  await check(source);
  await page.evaluate(()=>document.fonts.ready);
  await action('paper');
  let current=source;
  for(const word of ['Alpha','Label','Target','Plain','after','Delta','Azure','Below','Raised','Aligned']){
    const at=current.indexOf(word)+2;
    await click(at);
    await page.keyboard.type('X');
    const next=current.slice(0,at)+'X'+current.slice(at);
    await check(next);
    await page.keyboard.press('Control+z');await check(current);
    await page.keyboard.press('Control+Shift+z');await check(next);
    current=next;
    console.log('paper',word);
  }
  await action('source');
  await page.evaluate(()=>{
    const cm=folio.cm,pos=cm.state.doc.toString().indexOf('LaXbel');
    cm.focus();cm.dispatch({selection:{anchor:pos,head:pos+6}});
  });
  await page.keyboard.insertText('Fresh');
  const edited=current.replace('LaXbel','Fresh');
  await check(edited);
  await page.keyboard.press('Control+z');await check(current);
  await page.keyboard.press('Control+Shift+z');await check(edited);
  await action('split');
  await click(edited.indexOf('Fresh')+2);
  const [download]=await Promise.all([page.waitForEvent('download'),action('tex')]);
  const bytes=await readFile(await download.path());
  assert.equal(bytes.toString(),edited);
  if(native){
    const [pdf]=await Promise.all([page.waitForEvent('download'),page.locator('#pdf').click()]);
    const data=await readFile(await pdf.path());
    assert.equal(data.subarray(0,5).toString(),'%PDF-');
    if(process.argv.includes('--pdf-text')){
      const printed=execFileSync('pdftotext',['-layout',await pdf.path(),'-'],{encoding:'utf8'}).replace(/\s/g,'');
      assert.ok(printed.includes('BeforeAlXphaafXter.LeftFreshright.ReadTaXrgethere.OpenPlXainend.'),printed);
      assert.ok(printed.includes('DeXltaandAzXure.LeftBeXlowRaXisedandAlXigned.'),printed);
    }
    console.log('native PDF',data.length);
  }else{
    await action('new');
    await page.locator('#open').setInputFiles({name:'saved.tex',mimeType:'text/plain',buffer:bytes});
    await page.waitForFunction(text=>folio.model.source===text,edited);
    await click(edited.indexOf('Fresh')+2);
  }
  await check(edited);
  console.log('PASS',native?'native':'draft','paper, source, history and exact save');
}finally{await close();}
