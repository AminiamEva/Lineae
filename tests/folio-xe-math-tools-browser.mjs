// Exercise the real MathLive selection and the Xe-only toolbar without a built bundle.
import assert from 'node:assert/strict';
import {compileKeybindings} from '../apps/web/src/editor/keybindings.mjs';
import {parse} from 'yaml';
import {readFileSync} from 'node:fs';
const config=compileKeybindings(parse(readFileSync('apps/web/config.yaml','utf8')).keybindings);
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createXeReferenceServer} from './xe-reference-page.cjs';

const server=createXeReferenceServer(),browser=await chromium.launch();
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const page=await browser.newPage({viewport:{width:850,height:560}});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // The source model imports CodeMirror by package name, just as the
  // shipping entry does. Resolve it here without changing the served app.
  const {outputFiles:[formula]}=await build({
    entryPoints:['apps/web/folio/formula.mjs'],bundle:true,format:'esm',write:false,
  });
  await page.route('**/folio/formula.mjs',route=>route.fulfill({body:formula.text,contentType:'text/javascript'}));
  await page.route('**/folio/probe.html',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="./formula.css">'+
    '<script src="../vendor/mathlive/mathlive.min.js"></script><body><div id="host"></div></body></html>'}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/folio/probe.html');
  await page.evaluate(async scopes=>{
    window.config={scopes:new Map(scopes),chordTimeoutMs:1500};
    const {createFormulas}=await import('./formula.mjs');
    const host=document.querySelector('#host');
    const api=window.api=createFormulas(host,{
      engine:'xelatex',getBindings:()=>window.config,getModel:()=>window.m,
      eraseEmpty(n){output.removed=n===window.node;},
      focus(){},resize(){},selection(){},leave(node,direction){output.leave=direction;output.at=node.from;},
      preview(n,s){output.preview=s;},commit(n,s,split,decorate){
        const op={edits:[{from:n.bodyFrom,to:n.bodyTo,insert:s}],next:{head:n.to,anchor:n.to}};
        const change=decorate?decorate(m,op):op;
        for(const edit of change.edits)if(edit.from<m.doc.from)m.doc.from+=edit.insert.length;
        output.commits.push({body:s,op:change});
      },
      invalid(){throw Error('Invalid style');},
    });
    window.reset=(s,whole,display=false)=>{
      api.finish();api.begin('');api.end();
      window.output={commits:[]};
      const head='\\documentclass{article}\n\\begin{document}';
      window.m={source:head+'$'+s+'$\\end{document}',eol:'\n',doc:{from:head.length},revision:0,selection:{anchor:0,head:0}};
      const from=head.length;
      const node=window.node={from,to:from+s.length+2,bodyFrom:from+1,bodyTo:from+s.length+1,display};
      api.begin(m.source);api.measure(node,s);api.place(node,s,240,130,true);api.end();
      window.field=host.querySelector('math-field');
      if(whole)api.selectObject(node.from,node.to);else api.edit(node);
    };
    window.menu=()=>{
      const items={};
      api.matrixMenu(node,{item:(key,en,zh,run)=>items[key]=run});
      return items;
    };
  },[...config.scopes]);
  const reset=(s,whole=false,display=false)=>page.evaluate(args=>reset(...args),[s,whole,display]);
  const selection=(a,b)=>page.evaluate(([a,b])=>field.selection={ranges:[[a,b]]},[a,b]);
  const bar=page.locator('.folio-math-tools');
  const click=cmd=>bar.locator('[data-command="'+cmd+'"]').click();
  const commit=()=>page.evaluate(()=>{api.finish();return output.commits.at(-1);});
  await reset('x+y',true);
  await click('boxed');
  const box=await commit();
  assert.equal(box.body,'\\boxed{x+y}');
  assert.match(box.op.edits[0].insert,/\\usepackage\{amsmath\}/);
  await reset('a+bc');
  await selection(2,4);
  await bar.getByRole('button',{name:'red',exact:true}).click();
  const color=await commit();
  assert.equal(color.body,'a+\\textcolor{red}{bc}');
  assert.match(color.op.edits[0].insert,/\\usepackage\{xcolor\}/);
  await reset('a+bc');
  await selection(2,4);await click('mathbb');
  assert.equal((await commit()).body,'a+\\mathbb{bc}');
  await reset('a+b');await selection(0,1);await click('underline');
  assert.equal((await commit()).body,'\\underline{a}+b');
  await reset('a+b');await selection(1,1);
  assert.ok(!await bar.isVisible());
  await reset('\\textcolor[HTML]{FF8040}{x}');
  assert.ok(!/HTML/.test(await page.evaluate(()=>field.value)));
  assert.equal(await commit(),undefined);
  const matrix='\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}';
  await reset(matrix,true);
  await page.evaluate(()=>menu()['matrix-bmatrix']());
  assert.equal((await commit()).body,matrix.replaceAll('pmatrix','bmatrix'));
  await reset('x+y',true);
  assert.equal(await page.evaluate(()=>typeof menu().copyMath),'function');
  for(const whole of [true,false]){
    await reset(matrix,whole);
    const delimiters=()=>page.evaluate(()=>{window.pick=menu()['matrix-custom']();});
    await delimiters();
    await page.keyboard.press('Escape');await page.evaluate(()=>pick);
    assert.equal(await commit(),undefined);
    await reset(matrix,whole);await delimiters();
    await page.keyboard.type('[)');await page.evaluate(()=>pick);
    assert.equal((await commit()).body,'\\left[ '+matrix.replaceAll('pmatrix','matrix')+' \\right)');
  }
  await reset(matrix,true);await page.evaluate(()=>menu().addRow());
  assert.equal(await page.evaluate(()=>field._mathfield.model.root.body[1].rowCount),3);
  await reset(matrix,true);await page.evaluate(()=>menu().addColumn());
  assert.equal(await page.evaluate(()=>field._mathfield.model.root.body[1].colCount),3);
  await reset('x+y');await selection(2,3);await click('mathbf');
  await page.keyboard.press('Control+z');assert.equal(await page.evaluate(()=>field.value),'x+y');
  await page.keyboard.press('Control+y');assert.equal((await commit()).body,'x+\\mathbf{y}');
  await reset('x+y');await selection(2,3);await click('underline');await click('underline');
  assert.equal(await commit(),undefined);
  await reset('\\textcolor[HTML]{FF8040}{x}');await page.keyboard.type('y');
  assert.equal((await commit()).body,'\\textcolor[HTML]{FF8040}{xy}');
  await reset('x+Y');await selection(2,3);await click('accent');await click('hat');
  assert.equal((await commit()).body,'x+\\hat{Y}');
  await reset('x+Y');await selection(2,3);await bar.getByRole('button',{name:'Size'}).click();await bar.getByRole('button',{name:'\\scriptstyle',exact:true}).click();
  assert.equal((await commit()).body,'x+{\\scriptstyle Y}');
  await reset('x+\\alpha');await selection(2,3);await click('boldsymbol');
  assert.equal((await commit()).body,'x+\\boldsymbol{\\alpha}');
  await reset('x+y');await selection(2,3);
  await bar.locator('input[type=color]').evaluate(input=>{
    const start=input.click;input.click=()=>{};
    input.parentNode.querySelector('[data-command=custom]').click();input.click=start;
    input.value='#4181bd';input.dispatchEvent(new Event('change'));
  });
  assert.equal((await commit()).body,'x+\\textcolor[HTML]{4181BD}{y}');
  await reset(matrix,true);
  await page.waitForFunction(()=>[...field.shadowRoot.querySelectorAll('span')].some(span=>span.textContent==='a'));
  const firstCell=await page.evaluate(()=>{
    const first=field.shadowRoot.querySelector('[data-atom-id="'+field._mathfield.model.root.body[1].getCell(0,0).at(-1).id+'"]');
    const el=first??[...field.shadowRoot.querySelectorAll('span')].find(span=>span.textContent==='a');
    const r=el.getBoundingClientRect();
    document.body.addEventListener('pointerdown',e=>{e.preventDefault();api.editAt(node,e);},{once:true});
    document.body.style.height='450px';
    return [r.x+r.width*.25,r.y+r.height/2];
  });
  await page.mouse.click(...firstCell);
  assert.deepEqual(await page.evaluate(()=>field._mathfield.model.at(field.position).parentBranch),[0,0]);

  const key=k=>page.keyboard.press(k),type=s=>page.keyboard.type(s);
  const value=()=>page.evaluate(()=>field.value);
  for(const display of [false,true]){
    await reset(' ',false,display);await key('Backspace');
    assert.equal(await page.evaluate(()=>output.removed),true);
    await reset('abc',false,display);await key('Control+a');await key('Delete');
    assert.equal(await value(),'');
    assert.equal(await page.evaluate(()=>output.removed),undefined);
    await key('Delete');
    assert.equal(await page.evaluate(()=>output.removed),true);
    assert.deepEqual(await page.evaluate(()=>output.commits),[]);
  }
  await reset('x+y');await selection(0,3);await key('Control+m');
  assert.equal(await value(),'\\begin{pmatrix}x+y\\end{pmatrix}');
  await key('Control+e');await key('c');await type('5');await key('Control+Shift+j');
  const result=await page.evaluate(()=>output);
  assert.equal(result.commits.length,1);
  assert.equal(result.commits[0].body,'\\begin{pmatrix}x+y&5\\end{pmatrix}');
  assert.match(result.commits[0].op.edits[0].insert,/\\usepackage\{amsmath\}/);
  assert.equal(result.at,await page.evaluate(()=>m.doc.from));
  assert.equal(result.leave,'after');
  for(const [input,arrow,literal] of [['<->','leftrightarrow','<-'],['<=>','Leftrightarrow','<='],['->','to','->'],['!=','ne','!=']]){
    await reset('a');await type(input);
    assert.equal(await value(),'a\\'+arrow);
    if(arrow==='to')await key('Tab');
    await key('Backspace');assert.equal(await value(),'a'+literal);
  }
  for(const [initial,trigger] of [['a_{}','^'],['a^{}','_'],['a','^'],['a','_']]){
    await reset(initial);await type(trigger);
    assert.equal(await commit(),undefined,'leaving an unused '+trigger+' must preserve '+initial);
    await reset(initial);await type(trigger);await key('ArrowRight');
    assert.equal(await commit(),undefined,'moving out of an empty slot must preserve '+initial);
  }
  for(const [initial,input,literal] of [['a_1','__','\\_'],['a_{}','^^','\\mbox{ˆ}'],['a_{}','//','/']]){
    await reset(initial);await type(input);
    assert.equal(await value(),initial+literal);
    await key('Control+z');assert.equal(await value(),initial);
    await key('Control+y');assert.equal(await value(),initial+literal);
    await type('x');await type('$');
    assert.equal(await page.evaluate(()=>output.leave),'after');
    assert.equal((await commit()).body,initial+literal+'x');
  }
  await reset('x',false,true);await type('$');
  assert.equal(await page.evaluate(()=>output.leave),undefined);
  await type('$');assert.equal(await page.evaluate(()=>output.leave),'after');
  await reset('\\mathit{x}+y');await selection(1,1);await key('ArrowRight');await type('q');
  assert.equal((await commit()).body,'\\mathit{x}q+y');
  await reset('\\mathbf{x}');await key('ArrowRight');
  assert.equal(await page.evaluate(()=>output.leave),undefined);
  await key('ArrowRight');assert.equal(await page.evaluate(()=>output.leave),'after');

  // The old native binding must not still run after a settings remap.
  await reset('a');await key('Control+f');
  await page.evaluate(()=>{config.scopes.get('math').find(e=>e.command==='nextSlot').first='f7';});
  const range=()=>page.evaluate(()=>field.selection.ranges[0]);
  const numerator=await range();
  await key('Tab');assert.deepEqual(await range(),numerator);
  await key('F7');assert.notDeepEqual(await range(),numerator);
  assert.deepEqual(errors,[]);
  console.log('Xe MathLive selection, native-source formatting and matrix controls passed.');
}finally{await browser.close();server.close();}
