import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const url=pathToFileURL('apps/web/folio/index.html');
url.searchParams.set('inspect','');
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:1060,height:580}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url.href);
  await page.waitForFunction(()=>window.folio?.layout);
  const open=(source,anchor=0,head=anchor)=>page.evaluate(([source,anchor,head])=>{
    folio.open({source,name:'Commands.tex',assets:new Map()});folio.select({anchor,head});
  },[source,anchor,head]);
  const source=()=>page.evaluate(()=>folio.model.source);
  const key=k=>page.keyboard.press(k),type=s=>page.keyboard.type(s);
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const menu=page.locator('.folio-math-menu:visible'),filter=menu.locator('input[role=combobox]');
  const field=page.locator('math-field[data-lineae-editing]');
  const cmd=async name=>{await type('\\'+name);await key('Enter');};
  const enter=async(name,value)=>{
    const input=page.locator('dialog[open] input[name="'+name+'"]');
    await input.fill(value);await input.press('Enter');
  };
  const current=()=>page.evaluate(()=>document.activeElement.tagName);
  const hasField=async()=>assert.equal(await current(),'MATH-FIELD');
  await page.evaluate(()=>{
    const entry={path:'main.tex',source:'\\documentclass{article}\n\\begin{document}\\input{body}\\end{document}'};
    folio.open({source:'A B',name:'body.tex',entry,assets:new Map()});
    folio.select({anchor:1,head:1});
  });
  for(const [name,pkg] of [['eqref','amsmath'],['resizebox','graphicx'],['sout','ulem']]){
    await cmd(name);
    assert.match(await page.locator('#message:visible').innerText({timeout:2500}),new RegExp(pkg));
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:1,head:1});
  }
  await type('!');
  assert.equal(await source(),'A! B');
  await open('A B',1);
  await cmd('textemdash');await cmd('copyright');
  assert.equal(await source(),'A\\textemdash{}\\copyright{} B');
  await open('A \\eqref{old} and \\eqref{old}.',0);
  const point=await page.evaluate(()=>{
    const cell=folio.layout.objects.at(-1),rect=document.querySelector('#stack').getBoundingClientRect();
    return [rect.x+(cell.x+cell.width/2)*folio.scale,rect.y+(cell.y+cell.height/2)*folio.scale];
  });
  await page.mouse.dblclick(...point);
  assert.equal(await page.locator('dialog[open] input[name=key]').inputValue(),'old');
  await enter('key','new');await type('!');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'input');
  assert.equal(await source(),'A \\eqref{old} and \\eqref{new}!.');
  await key('Control+z');await key('Control+z');
  assert.equal(await source(),'A \\eqref{old} and \\eqref{old}.');
  const bib='\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\nText.\n\\end{document}';
  await open(bib,bib.indexOf('Text.')+4);
  await cmd('citep');
  await enter('key','A,,B');
  assert.equal(await source(),bib);
  assert.equal(await page.locator('dialog[open] [role=alert]').count(),1);
  await enter('key','A, B');
  assert.equal(await source(),bib.replace('Text.','Text\\citep{A, B}.'));
  await key('Control+z');assert.equal(await source(),bib);
  await open('a b',1);
  await cmd('LaTeX');await cmd('TeX');
  assert.equal(await source(),'a\\LaTeX{}\\TeX{} b');
  await cmd('vspace');await enter('length','8pt');
  await cmd('hspace');await enter('length','1.25em');
  assert.equal(await source(),'\\vspace{8pt}a\\LaTeX{}\\TeX{}\\hspace{1.25em} b');
  await key('Control+z');
  assert.equal(await source(),'\\vspace{8pt}a\\LaTeX{}\\TeX{} b');
  await open('abc abc',4,7);
  await cmd('raisebox');await enter('shift','-2pt');
  assert.equal(await source(),'abc \\raisebox{-2pt}{abc}');
  await key('Control+z');assert.equal(await source(),'abc abc');

  const many=Array.from({length:12},(_,i)=>'Paragraph '+i+'.').join('\n\n');
  await open(many,many.length);
  await frame();await type('\\');
  const bounds=await menu.boundingBox();
  assert.ok(bounds);
  for(const ch of 'fracz'){
    await type(ch);await frame();
    const pos=await menu.boundingBox();
    assert.ok(Math.abs(pos.y-bounds.y)<.5&&Math.abs(pos.height-bounds.height)<.5,JSON.stringify({bounds,pos}));
    assert.equal(await current(),'INPUT');
    assert.ok((await filter.boundingBox()).height>=30);
  }
  assert.equal(await filter.inputValue(),'fracz');
  await key('Escape');assert.equal(await source(),many);
  await open('a b',1);await type('$x+y');
  await key('Control+j');await hasField();
  await key('Control+a');await type('\\fr');await key('Escape');await hasField();
  assert.deepEqual(await field.evaluate(f=>f.selection.ranges),[[0,3]]);
  await key('Control+l');await frame();
  const carets=()=>field.evaluate(f=>{
    const root=f.shadowRoot;
    const visible=el=>getComputedStyle(el,'::after').content!=='none'&&getComputedStyle(el,'::after').visibility!=='hidden';
    return [root.querySelectorAll('.delimiter-ghost-slot.is-active').length,
      [...root.querySelectorAll('.ML__caret,.ML__text-caret,.ML__latex-caret')].filter(visible).length];
  });
  assert.deepEqual(await carets(),[1,0]);
  await type('[');await frame();assert.deepEqual(await carets(),[1,0]);
  await type(']');await frame();assert.equal(await field.evaluate(f=>f.value),'\\left[x+y\\right]');
  await key('Control+Shift+j');await type('!');
  assert.equal(await source(),'a$\\left[x+y\\right]$! b');
  await open('a b',1);await type('$');await cmd('text');await type('R');
  await key('Control+j');await hasField();await type('+2');await key('Control+Shift+j');
  assert.match(await source(),/^a\$\\text\{R\}\s*\+2\$ b$/);
  await open('a b',1);await type('$x');await key('Control+6');await key('Control+j');
  assert.equal(await field.evaluate(f=>f.value),'x');
  await type('+');await key('Control+Shift+j');assert.equal(await source(),'a$x+$ b');
  await open('$x^{} + z$',10);await key('ArrowLeft');await type('p');await key('Control+Shift+j');
  assert.equal(await source(),'$x^{} + zp$');
  assert.deepEqual(errors,[]);
  console.log('Folio document commands, stable completion, selection, delimiters and environment exits passed');
}finally{await browser.close();}
