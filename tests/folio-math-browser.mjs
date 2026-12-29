// Exercise the Folio MathLive boundary directly, without relying on a previously
// built bundle. The full paper + source workflow lives in folio-browser.mjs.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createXeReferenceServer} from './xe-reference-page.cjs';

const server=createXeReferenceServer();
const browser=await chromium.launch();
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const page=await browser.newPage({viewport:{width:830,height:480}});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/color-names.json',async route=>route.fulfill({response:await route.fetch(),contentType:'application/json'}));
  await page.route('**/folio/probe.html',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="../pages.css"><link rel="stylesheet" href="./formula.css">'+
    '<script src="../vendor/mathlive/mathlive.min.js"></script><body><div id="host"></div><button id="next">Done</button></body></html>'}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/folio/probe.html');
  await page.evaluate(async()=>{
    const {createFormulas}=await import('./formula.mjs');
    const host=document.querySelector('#host'),next=document.querySelector('#next');
    const macros={norm:{args:1,def:'\\left\\lVert #1 \\right\\rVert',captureSelection:false}};
    const api=window.api=createFormulas(host,{
      focus(){},resize(){},selection(n,a,b){output.range=[a-n.bodyFrom,b-n.bodyFrom];},leave(n,way){output.leave=way;next.focus();},
      preview(n,s){output.preview=s;},commit(n,s){output.commits.push(s);},
      promote(){output.promoted=true;next.focus();},
      invalid(){output.invalid=true;},
    });
    window.reset=(s=' ',display=false)=>{
      api.finish();api.begin('');api.end();
      window.output={commits:[]};
      const node=window.node={from:0,to:s.length+2,bodyFrom:1,bodyTo:s.length+1,display,macros};
      api.begin('$'+s+'$');
      api.measure(node,s);api.place(node,s,60,35,false);api.end();
      api.edit(node);
      window.field=host.querySelector('math-field');
    };
    reset();
  });
  const reset=(s,display=false)=>page.evaluate(args=>reset(...args),[s,display]);
  const press=k=>page.keyboard.press(k);
  const type=text=>page.keyboard.type(text);
  const value=()=>page.evaluate(()=>field.value);
  const output=()=>page.evaluate(()=>output);
  const cmd=async name=>{await press('\\');await type(name);await press('Enter');};
  const select=(a,b=a)=>page.evaluate(([a,b])=>field.selection={ranges:[[a,b]]},[a,b]);
  const range=()=>page.evaluate(()=>field.selection.ranges[0]);
  const sourceRange=async(a,b)=>{
    await page.evaluate(([a,b])=>api.editSource(node,node.bodyFrom+a,node.bodyFrom+b),[a,b]);
    assert.deepEqual((await output()).range,[a,b]);
  };
  const commit=async(expected,key='Enter')=>{
    await press(key);
    const out=await output();
    assert.equal(out.invalid,undefined);
    assert.deepEqual(out.commits,[expected]);
    assert.equal(out.preview,expected);
  };
  const menu=page.locator('.folio-math-menu');
  await press('\\');
  assert.ok(await menu.isVisible());
  assert.ok(await menu.locator('[role=option]').count()<=24);
  await press('End');await press('Home');await type('fr');
  assert.equal(await menu.locator('[aria-selected=true] span').textContent(),'Fraction');
  await press('Escape');
  assert.equal(await value(),'');
  assert.deepEqual((await output()).commits,[]);
  await page.evaluate(()=>document.documentElement.lang='zh-CN');
  await press('\\');await type('sqrt');
  assert.equal(await menu.locator('[aria-selected=true] span').textContent(),'平方根');
  await menu.locator('[data-command=sqrt]').click();await type('x');await press('Enter');
  assert.deepEqual((await output()).commits,['\\sqrt{x}']);

  await reset('a+b');await press('Control+a');await press('Control+f');await type('c');
  assert.equal(await value(),'\\frac{a+b}{c}');
  await press('Enter');assert.deepEqual((await output()).commits,['\\frac{a+b}{c}']);
  await reset();await cmd('pmatrix');await press('Shift+Tab');
  assert.deepEqual(await page.evaluate(()=>field.selection.ranges[0]),[7,8]);
  for(const ch of 'abcd'){await press('Tab');await type(ch);}
  assert.equal(await value(),'\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}');
  assert.equal(await page.evaluate(()=>api.inArray),true);
  await press('Enter');await press('Control+e');await press('c');
  const dimensions=()=>page.evaluate(()=>{
    const array=field._mathfield.model.root.body[1];
    return [array.rowCount,array.colCount];
  });
  assert.deepEqual(await dimensions(),[3,3]);
  await page.evaluate(()=>{api.run('removeColumn');api.run('removeRow');});
  assert.deepEqual(await dimensions(),[2,2]);
  await press('Control+Shift+j');
  assert.equal((await output()).commits[0].includes('\\placeholder'),false);

  await reset();await press('Control+e');await press('Shift+KeyC');
  await type('x');await press('Tab');await type('y');
  assert.match(await value(),/^\\begin\{cases\}x & y/);
  await reset();await cmd('to');await press('Tab');
  assert.equal(await value(),'\\uparrow');
  await reset();await cmd('leftrightarrow');await press('Tab');
  assert.equal(await value(),'\\updownarrow');
  await reset();await cmd('sum');await type('_i^n');await press('Tab');await type('x');
  assert.match(await value(),/^\\sum(?:_\{i\}\^\{n\}|\^\{n\}_\{i\})x$/);
  await commit('\\sum_{i}^{n}x');
  await reset();await cmd('sum');await press('Backspace');
  assert.deepEqual(await page.evaluate(()=>field.selection.ranges[0]),[0,2]);
  await press('Backspace');assert.equal(await value(),'');
  for(const name of ['int','iint','iiint','oint','oiint','sum','prod']){
    await reset();await cmd(name);await type('t');await commit('\\'+name+' t');
  }
  // A command directly before a letter requires a TeX token separator.
  await reset('xyz');await select(0);await cmd('int');await commit('\\int xyz');
  await reset('\\mathord{x} + x');await select(4,5);await cmd('sum');await type('_i^n');
  await commit('\\mathord{x} + \\sum_{i}^{n} x');
  await reset('\\mathord{x}+\\mathord{x}');await sourceRange(21,22);await type('q');
  await commit('\\mathord{x}+\\mathord{q}');
  const ordered='\\sum^n_{i=0}  x_i % keep\r\n + y';
  await reset(ordered);await sourceRange(8,9);await type('q');await commit(ordered.replace('i=0','q=0'));
  await reset(ordered);await sourceRange(5,6);await type('m');await commit(ordered.replace('^n','^m'));
  await reset('a^{2} + b^{3}');await select(0);await type('q');
  await page.evaluate(()=>field.position=field.lastOffset);await type('z');
  await commit('qa^{2} + b^{3}z');
  const annotated='a  + b %hey\r\n + c';
  await reset(annotated);await press('Control+a');await cmd('frac');await type('y');
  await commit('\\frac{'+annotated+'}{y}');
  await reset('x x x');await select(1,2);await press('Delete');await commit('x  x');
  await reset('\\frac{ a }{ b }');await sourceRange(12,13);await type('q');await commit('\\frac{ a }{ q }');
  // Locate the requested occurrence, including in structures whose
  // MathLive branches aren't in source order. Never select a sibling.
  for(const [tex,letter] of [
    ['\\frac{1}{2} + \\frac{ 1 }{ 2 }','2'],['\\frac12','2'],
    ['\\binom{x}{x}','x'],['\\sqrt[k]{k}','k'],['\\sqrt[k]{b}','k'],
    ['\\left\\{x+x\\right\\}','x'],['\\hat{x}','x'],['\\boxed{x}','x'],
    ['\\overset{a}{b}','a'],['\\underset{a}{b}','b'],
    ['\\begin{matrix}x & x \\\\ x & x\\end{matrix}','x'],
  ]){
    const i=tex.lastIndexOf(letter,tex.includes('matrix')?tex.indexOf('\\end')-1:tex.length);
    await reset(tex);await sourceRange(i,i+1);await type('q');
    await commit(tex.slice(0,i)+'q'+tex.slice(i+1),'Control+Shift+j');
  }
  await reset('\\frac{1}{2}');
  assert.equal(await page.evaluate(()=>api.editSource(node,node.bodyFrom+6,node.bodyFrom+10)),false);
  assert.deepEqual((await output()).commits,[]);
  await reset('\\frac12 %keep\r\n + x');await select(3,4);await type('qr');
  await commit('\\frac1{qr} %keep\r\n + x');
  await reset('\\frac{1}{2} + xy');await select(6,8);await press('Control+f');await type('c');
  await commit('\\frac{1}{2} + \\frac{xy}{c}');
  await reset('abc');await sourceRange(2,0);
  assert.equal(await page.evaluate(()=>field.selection.direction),'backward');
  for(const name of ['text','mathbf','mathbb','mathit','mathcal']){
    const tex='x+\\'+name+'{ABC}+y',i=tex.indexOf('B');
    await reset(tex);await sourceRange(i,i+1);
    assert.equal(await page.evaluate(()=>api.canUndo),false);
    await type('Z');await press('Control+z');assert.deepEqual(await range(),[3,4]);
    await press('Control+y');await commit(tex.replace('B','Z'));
  }
  await reset('\\mathbb{ABC}');await select(0,3);await type('Z');await commit('\\mathbb{Z}');
  await reset('\\mathbb{ABC}');await select(1);await type('Z');await commit('\\mathbb{AZBC}');
  await reset('\\mathbb{ABC}');await select(3);await type('Z');await commit('\\mathbb{ABC}Z');
  await reset('x+y');await select(1,2);await press('Control+2');await press('Control+z');
  assert.deepEqual(await range(),[1,2]);
  await press('Control+y');assert.equal(await value(),'x\\sqrt{+}y');
  for(const [key,pos] of [['Backspace',4],['Delete',3]]){
    await reset('x_{ij}  + b');await select(pos);await press(key);await press('Control+z');
    assert.deepEqual(await range(),[pos,pos]);
    await press('Control+y');assert.deepEqual(await range(),[3,3]);
    await commit('x_{i}  + b');
  }
  for(const [keys,wrapped] of [
    [['Control+l','[',']'],'\\left['+annotated+'\\right]'],
    [['Control+Shift+2','3'],'\\sqrt[3]{'+annotated+'}'],
    [['Control+e','t'],'\\displaystyle '+annotated],
  ]){
    await reset(annotated);await press('Control+a');
    for(const key of keys)await press(key);
    await commit(wrapped);
  }
  await reset('\\operatorname{rank} A');await sourceRange(15,16);await type('q');
  await commit('\\operatorname{rqnk} A');
  await reset();await cmd('operatorname');await type('rank');
  assert.equal(await value(),'\\operatorname{rank}');
  await reset('x+y');await press('Control+a');await press('Control+l');await type('[]');
  assert.equal(await value(),'\\left[x+y\\right]');
  await reset('x+y');await select(0,1);await press('Control+l');
  await press('ArrowRight');await press('Escape');
  assert.deepEqual(await range(),[2,2],'cancelling a stale picker must not restore the previous range');
  await reset('x+y');await select(0,1);await press('Control+l');await press('Escape');
  assert.deepEqual(await range(),[0,1],'ordinary cancellation restores the selected operand');
  await reset('x+y');await press('Control+e');await press('t');
  assert.match(await value(),/\\displaystyle/);
  await press('Control+e');await press('t');assert.equal(await value(),'x+y');
  await reset('{\\displaystyle '+annotated+'}');await press('Control+e');await press('t');
  await commit('{ '+annotated+'}');
  for(const [at,key] of [[0,'Backspace'],[1,'Backspace'],[2,'Delete']]){
    await reset('xy',true);await select(at);await press('Shift+Enter');
    const two=await value();await press('Control+z');assert.deepEqual(await range(),[at,at]);
    await press('Control+y');assert.deepEqual(await range(),[at+2,at+2]);
    if(key==='Delete')await press('ArrowLeft');
    await press(key);assert.equal(await value(),'xy');assert.deepEqual(await range(),[at,at]);
    await press('Control+z');assert.equal(await value(),two);
    await press(key);assert.equal(await value(),'xy');
  }
  await reset('xy',true);await select(1);await press('Shift+Enter');await press('Shift+Enter');
  assert.deepEqual(await dimensions(),[3,1]);
  await press('Backspace');assert.deepEqual(await dimensions(),[2,1]);
  await press('Backspace');assert.equal(await value(),'xy');
  await reset('\\begin{gathered}x\\\\ y\\end{gathered}',true);
  await select(3);await press('Backspace');assert.deepEqual(await dimensions(),[2,1]);
  await reset(annotated,true);await select(1);await press('Shift+Enter');
  await commit('\\begin{gathered}a\\\\'+annotated.slice(1)+'\\end{gathered}','Control+Shift+j');
  await reset(annotated,true);await select(1);await press('Shift+Enter');await type('q');
  await press('ArrowLeft');await press('Backspace');await commit('aq'+annotated.slice(1));
  await reset('x+y');await press('Control+a');await press('Control+b');await press('Enter');
  assert.deepEqual((await output()).commits,['\\mathbf{x+y}']);
  await reset('a\\,b');await select(1);await cmd('int');await type('q');
  for(let i=0;i<2;i++){
    await press('Control+z');assert.equal((await output()).preview,'a\\int\\,b');
    await press('Control+y');assert.equal((await output()).preview,'a\\int q\\,b');
  }
  await commit('a\\int q\\,b');
  await reset('x_{ij}  + c');await select(4);await press('Backspace');await commit('x_{i}  + c');
  await reset('x_i + c');await select(3);await type('j');await commit('x_{ij} + c');
  const unchanged='\\int  \\limits_{0}^{1}\\mathord{ f(x) }\\,dx % keep\r\n + \\norm{x}';
  await reset(unchanged);await press('Enter');assert.deepEqual((await output()).commits,[]);
  await reset(unchanged);await type('+y');await commit(unchanged+'+y');
  await reset('a+\\sqrt{x}');await press('Backspace');assert.equal(await value(),'a+\\sqrt{x}');
  await press('Backspace');assert.equal(await value(),'a+');
  await press('Control+z');assert.equal(await value(),'a+\\sqrt{x}');
  await reset();await cmd('norm');await type('z');await press('Enter');
  assert.deepEqual((await output()).commits,['\\norm{z}']);
  await reset();await press('#');assert.equal((await output()).promoted,true);
  assert.deepEqual((await output()).commits,[]);
  await reset();await page.keyboard.insertText('#');assert.equal((await output()).promoted,true);
  await reset('x');await press('ArrowRight');assert.equal((await output()).leave,'after');
  await page.evaluate(()=>{
    api.openPalette({rect:{left:100,top:200,bottom:220},extra:['section'],choose:name=>output.command=name});
  });
  await type('section');await press('Tab');assert.equal((await output()).command,'section');
  await page.evaluate(()=>api.destroy());
  // Reference boxes from math-tex-rendering.cjs, 10 pt article. Both
  // profiles share the display box, but use different inline radicals.
  for(const engine of ['xelatex','lualatex'])for(const display of [false,true]){
    const expected=display?[32.367,27.059,9.342]:
      engine==='xelatex'?[30.063,18.092,6.308]:[29.591,19.146,5.254];
    const boxes=await page.evaluate(async({engine,display})=>{
      const {createFormulas}=await import('./formula.mjs');
      const owner=document.body.appendChild(document.createElement('div'));
      const api=createFormulas(owner,{engine,focus(){},resize(){},commit(){throw Error('Focus changed source');}});
      const s='\\sqrt{\\frac{\\sqrt[\\frac13]{\\frac15}}{2}}';
      const n={from:0,to:s.length+2,bodyFrom:1,bodyTo:s.length+1,display};
      api.begin('$'+s+'$');api.measure(n,s,10*96/72.27,10);api.place(n,s,20,50);api.end();
      const root=owner.querySelector('math-field').shadowRoot,boxes=[];
      for(const action of [()=>{},()=>api.edit(n),()=>api.finish()]){
        action();await new Promise(requestAnimationFrame);await document.fonts.ready;await new Promise(requestAnimationFrame);
        const rect=q=>root.querySelector(q).getBoundingClientRect(),top=rect('.ML__strut');
        boxes.push([rect('.ML__base').width,top.height,rect('.ML__strut--bottom').bottom-top.bottom].map(x=>x*72.27/96));
      }
      api.destroy();owner.remove();
      return boxes;
    },{engine,display});
    for(const box of boxes)assert.ok(box.every((x,j)=>Math.abs(x-expected[j])<.5),engine+' '+box+' vs '+expected);
  }
  assert.deepEqual(errors,[]);
  console.log('Folio math commands, editing and source handoff passed');
}finally{
  await browser.close();
  server.close();
}
