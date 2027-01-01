import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amssymb}
\begin{document}
Type here for a new formula.

Repeated $x+1$ then $x+1$.

Keep $\mathord{x} + y$ and $\frac{}{x}$.
\end{document}
`;
const fractions=String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol]{ctex}
\begin{document}
正文段落。
\begin{enumerate}
\item 行内 $g(t)=\frac{1}{2}$。
\end{enumerate}
\[
  f(t)=\frac{1}{2}
\]
\end{document}
`;
const rows='\\[\\begin{gathered}x\\\\y\\end{gathered}\\]';
const lines=source.replace('Keep $\\mathord{x} + y$ and $\\frac{}{x}$.','\\[xy\\]\n\n'+rows);
const split=lines.replace('\\[xy\\]',rows);
const navigation='\\documentclass{article}\n\\begin{document}\n'+[
  '\\[a\\]','\\[b\\]','$u$ text here.','$v$ on a longer line with more text.',
  '\\[\\frac{p}{q}\\]','\\[c\\]',
].join('\n\n')+'\n\\end{document}';
const daily='\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n'+
  'Before $x$ middle $y$ last.\\par\n\\[\\begin{pmatrix}a&b% one\r\n\\\\[1pt]c&d\\\\[2pt]e&f% three\r\n'+
  '\\end{pmatrix}\\]\nAfter $z$ words.\n\\end{document}';
const blank='\\documentclass{article}\n\\begin{document}\nStart.\n\n\\strut{}\n\nEnd.\n\\end{document}';
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[sample,source,fractions,lines,split,navigation,daily,blank].includes(args.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const current=()=>page.evaluate(()=>folio.model.source);
const press=k=>page.keyboard.press(k);
const type=s=>page.keyboard.type(s);
const field=page.locator('math-field[data-lineae-editing]');
const value=()=>field.evaluate(f=>f.value);
async function ready(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter')?.textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function hit(text,last=false,button='left'){
  const {x,y}=await page.evaluate(({text,last})=>{
    const {model,layout,scale}=folio;
    const pos=last?model.source.lastIndexOf(text):model.source.indexOf(text);
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    if(!cell)throw Error('missing native object '+text+' at '+pos);
    const rect=document.getElementById('stack').getBoundingClientRect();
    return {x:rect.x+(cell.x+cell.width*.2)*scale,y:rect.y+(cell.y+cell.height*.5)*scale};
  },{text,last});
  await page.mouse.click(x,y,{button});
}
const cmd=async name=>{await press('\\');await type(name);await press('Enter');};
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const visibleDraft=async()=>{
  const offenders=await page.locator('math-field:not([data-lineae-editing])').evaluateAll(fields=>fields.filter(f=>{
    const style=getComputedStyle(f);
    if(style.opacity==='0'||style.visibility==='hidden')return false;
    if(f.hasAttribute('data-empty')&&style.outlineStyle!=='none')return true;
    return [...f.shadowRoot.querySelectorAll('.lineae-placeholder,.ML__placeholder')].some(p=>
      getComputedStyle(p).visibility!=='hidden'&&p.getBoundingClientRect().width>0);
  }).map(f=>f.value));
  assert.deepEqual(offenders,[],'Inactive input slots must not paint on the page');
};
async function slots(count){
  await frames();
  const boxes=await field.evaluate(f=>{
    const outer=f.getBoundingClientRect();
    return [...f.shadowRoot.querySelectorAll('.lineae-placeholder')].map(p=>{
      const r=p.getBoundingClientRect();
      return {left:r.left-outer.left,top:r.top-outer.top,right:outer.right-r.right,bottom:outer.bottom-r.bottom};
    });
  });
  assert.equal(boxes.length,count);
  // Host/strut boxes can differ by a fractional CSS pixel at paper zoom.
  for(const b of boxes)assert.ok(Math.min(...Object.values(b))>=-0.5,JSON.stringify(b));
}
async function begin(keys){
  await hit('here');
  await page.evaluate(()=>{window.mathFrames=[];});
  await type(keys);
  assert.equal(await field.count(),1);
  assert.equal(await value(),'');
  assert.equal(await field.evaluate(f=>f.hasAttribute('data-display')),keys==='$$');
  await field.evaluate(f=>{
    const observed=[];
    window.monitor={field:f,observed};
    const watch=()=>{
      const r=f.getBoundingClientRect();
      // As in the ribbon editor, the real completion filter temporarily
      // owns focus. No other input or replacement formula may take it.
      const filtering=f.hasAttribute('data-lineae-command-open')&&
        document.activeElement.matches('.folio-math-menu:not([hidden]) > input[role=combobox]');
      const sample=[f.isConnected,f.hasAttribute('data-lineae-editing')&&(f.matches(':focus-within')||filtering),
        r.left,r.top,r.width,r.height];
      if(sample.some((v,i)=>v!==observed.at(-1)?.[i]))observed.push(sample);
      monitor.request=requestAnimationFrame(watch);
    };
    watch();
  });
  await page.waitForFunction(()=>mathFrames.includes('Converged'),null,{timeout:30000});
  await frames();
  const samples=await page.evaluate(()=>monitor.observed);
  assert.ok(samples.every(([mounted,focused,x,y,w,h])=>mounted&&focused&&w>0&&h>0&&
    Math.abs(samples[0][2]-x)<.5&&Math.abs(samples[0][3]-y)<.5),JSON.stringify(samples));
  assert.equal(await value(),'');
  await visibleDraft();
}
async function stable(){
  await frames();
  const snapshot=await page.evaluate(()=>{
    cancelAnimationFrame(monitor.request);
    return {same:monitor.field===document.activeElement&&monitor.field===document.querySelector('math-field[data-lineae-editing]'),
      samples:monitor.observed};
  });
  assert.ok(snapshot.same&&snapshot.samples.every(([present,focus])=>present&&focus),JSON.stringify(snapshot));
}
// Measure the actual editing strut against the printed baseline. The
// native row top is its ink extent, not the top of a MathLive text box.
async function aligned(){
  await frames();
  const box=await field.evaluate(f=>{
    const {layout,scale}=folio;
    const stack=document.getElementById('stack').getBoundingClientRect();
    const row=layout.lines.find(l=>l.cells.some(c=>c.from===Number(f.dataset.from)&&c.atom?.type==='math'));
    const index=row.cells.findIndex(c=>c.from===Number(f.dataset.from));
    const next=row.cells.slice(index+1).find(c=>c.text.trim());
    const actual=f.getBoundingClientRect();
    let ink=true;
    if(next&&layout.views){
      const sheet=document.querySelectorAll('#sheets canvas')[row.page-1];
      const {ratio,view}=sheet.native;
      const pixels=sheet.getContext('2d').getImageData(Math.ceil((next.x-view.left)*ratio),
        Math.floor((row.y-view.top)*ratio),Math.ceil(next.width*ratio),Math.ceil(row.height*ratio)).data;
      ink=pixels.some((channel,i)=>i%4===0&&channel<255);
    }
    return {base:stack.top+row.base*scale,ink,
      drawn:f.shadowRoot.querySelector('.ML__strut').getBoundingClientRect().bottom,
      right:actual.right,next:next?stack.left+next.x*scale:null};
  });
  assert.ok(Math.abs(box.base-box.drawn)<.5,'MathLive baseline '+JSON.stringify(box));
  if(box.next!=null)assert.ok(box.right<=box.next+.5,'Formula overlaps the next printed word '+JSON.stringify(box));
  assert.ok(box.ink,'Missing glyph after a live formula '+JSON.stringify(box));
  return box;
}
try{
  await ready();
  await page.evaluate(s=>folio.open({name:'Math.tex',source:s,assets:new Map()}),source);
  await ready();
  await page.evaluate(()=>window.addEventListener('lineae-native-tex',({detail:{event}})=>{
    if(event.event==='LayoutUpdate')window.mathFrames?.push(event.convergence?.state);
  }));

  // Selection must start on the first pointer gesture over the native
  // glyphs. An invisible MathLive shadow child must not intercept that hit.
  const point=await page.evaluate(()=>{
    const {model,layout,scale}=folio;
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===model.source.indexOf('$x+1$'));
    const rect=document.getElementById('stack').getBoundingClientRect();
    return {x:rect.left+(cell.x+1)*scale,y:rect.top+(cell.y+cell.height/2)*scale,w:cell.width*scale};
  });
  await page.mouse.move(point.x,point.y);await page.mouse.down();await frames();
  await page.mouse.move(point.x+point.w-2,point.y,{steps:8});await page.mouse.up();await frames();
  assert.deepEqual(await field.evaluate(f=>f.selection.ranges),[[0,3]]);
  assert.ok(await field.evaluate(f=>[...f.shadowRoot.querySelectorAll('.ML__selection')].some(el=>el.getBoundingClientRect().width>0)));
  assert.equal(await page.evaluate(()=>folio.model.source.slice(folio.model.selection.anchor,folio.model.selection.head)),'x+1');
  await type('t');await press('Control+Shift+j');await ready();
  assert.equal(await current(),source.replace('$x+1$',()=>'$t$'));
  await press('Control+z');await ready();assert.equal(await current(),source);
  console.log('Drag from native ink, visible selection, replacement, sibling preservation and undo');

  const bar=page.locator('.math-float-toolbar');
  await page.keyboard.down('Alt');
  await page.mouse.click(point.x+point.w/2,point.y);
  await page.keyboard.up('Alt');
  await bar.locator('[data-color=teal]').click();await ready();
  const painted=source.replace('\\begin{document}','\\usepackage{xcolor}\n\\begin{document}')
    .replace('$x+1$',()=>'$\\textcolor{teal}{x+1}$');
  assert.equal(await current(),painted);
  await press('Control+z');await ready();assert.equal(await current(),source);
  await press('Control+y');await ready();assert.equal(await current(),painted);
  await press('Control+z');await ready();assert.equal(await current(),source);
  console.log('Whole-object math selection, xcolor declaration and single-step history');

  // A native zero-width math list normally has no drawable content. Input
  // must survive its full layout, including a subsequent resize notification.
  await begin('$');
  await press('\\');await type('fr');
  const menu=page.locator('.folio-math-menu');
  assert.equal(await menu.locator('[aria-selected=true]').getAttribute('data-command'),'frac');
  await press('Enter');await slots(2);
  await type('i');await press('Tab');await type('2');await slots(0);
  await stable();
  assert.equal(await value(),'\\frac{i}{2}');
  await press('Enter');await ready();
  const fraction=source.replace('here',()=>'$\\frac{i}{2}$here');
  assert.equal(await current(),fraction);
  console.log('Converged empty inline, fraction completion and source commit');

  await begin('$$');
  await press('\\');await type('pmat');
  await menu.locator('[data-command=pmatrix]').click();
  await slots(4);
  await press('Shift+Tab');
  for(const letter of 'abcd'){await press('Tab');await type(letter);}
  await stable();
  await slots(0);
  const matrix='\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}';
  assert.equal(await value(),matrix);
  await press('Control+Shift+j');await ready();
  const afterMatrix=await current();
  assert.ok(afterMatrix.includes('\\['+matrix+'\\]'));
  assert.ok(!afterMatrix.includes('\\placeholder'));
  await visibleDraft();
  // Right-clicking native ink must not act on a stale cell left over
  // from the last edit. From the delimiter, append to the same matrix.
  await hit('\\[',false,'right');
  await page.locator('#folio-context [data-action=addRow]').click();
  const shape=()=>field.evaluate(f=>{
    const array=f._mathfield.model.root.body[1];
    return [array.environmentName,array.rowCount,array.colCount];
  });
  assert.deepEqual(await shape(),['pmatrix',3,2]);
  await press('Control+z');assert.equal(await value(),matrix);
  await press('Control+y');assert.deepEqual(await shape(),['pmatrix',3,2]);
  await press('Control+z');assert.equal(await value(),matrix);
  await press('Escape');await ready();
  await hit('\\[',false,'right');
  await page.locator('#folio-context [data-action=removeRow]').click();
  assert.equal(await value(),'\\begin{pmatrix}a & b\\end{pmatrix}');
  await press('Control+z');assert.equal(await value(),matrix);
  await field.evaluate(f=>f.position=2);
  await field.click({button:'right'});
  await page.locator('#folio-context [data-action=addColumn]').click();
  assert.deepEqual(await shape(),['pmatrix',2,3]);
  await press('Control+z');assert.equal(await value(),matrix);
  await press('Control+y');assert.deepEqual(await shape(),['pmatrix',2,3]);
  await press('Control+z');assert.equal(await value(),matrix);
  await field.evaluate(f=>f.position=2);
  await field.click({button:'right'});
  await page.locator('#folio-context [data-action=removeColumn]').click();
  assert.equal(await value(),'\\begin{pmatrix}b\\\\ d\\end{pmatrix}');
  await press('Control+z');assert.equal(await value(),matrix);
  await field.click({button:'right'});
  await page.locator('#folio-context [data-action=matrix-bmatrix]').click();
  await press('Control+Shift+j');await ready();
  assert.equal(await current(),afterMatrix.replaceAll('{pmatrix}','{bmatrix}'));
  await press('Control+z');await ready();assert.equal(await current(),afterMatrix);
  console.log('Consecutive dollars, display matrix, four aligned slots and navigation');

  await hit('$x+1$');
  const first=await aligned();
  await type('z');await aligned();
  await hit('$x+1$',true);
  const second=await aligned();
  assert.ok(Math.abs(first.base-second.base)<.5,'Switching identical formulas must keep the line on screen');
  assert.equal(await value(),'x+1');
  await type('q');await aligned();
  assert.equal(await value(),'x+1q');
  await press('Escape');await ready();
  const changed=afterMatrix.replace('$x+1$',()=>'$x+1z$');
  assert.equal(await current(),changed);
  await hit('$x+1$',true);await cmd('sum');await type('_i^n');await press('Tab');await type('t');
  await press('Enter');await ready();
  const operator=changed.replace('$x+1$',()=>'$x+1\\sum_{i}^{n}t$');
  assert.equal(await current(),operator);
  await hit('$\\mathord');await type('+z');await press('Enter');await ready();
  const authored=operator.replace('\\mathord{x} + y','\\mathord{x} + y+z');
  assert.equal(await current(),authored);
  await visibleDraft();
  console.log('Duplicate formula ownership, cancel, scripts and authored mathord');

  // Escape cancels the current field draft. The preceding insertion is
  // a document transaction and Ctrl+Z undoes it independently.
  await hit('here');await page.evaluate(()=>{window.mathFrames=[];});
  await press('$');await type('b');await press('Escape');
  await visibleDraft();
  assert.equal(await current(),authored.replace('here',()=>'$ $here'));
  await page.waitForFunction(()=>mathFrames.includes('Converged'),null,{timeout:30000});
  await frames();await visibleDraft();
  await hit('$ $');await frames();
  assert.equal(await field.count(),1,'The empty input must still be editable after TeX emits zero ink');
  assert.equal(await value(),'');
  await press('Escape');await press('Control+z');await ready();
  assert.equal(await current(),authored);
  assert.deepEqual(errors,[]);
  console.log('No inactive boxes, Escape and insertion undo');

  await page.evaluate(s=>folio.open({name:'Fractions.tex',source:s,assets:new Map()}),fractions);
  await ready();
  for(const [target,name] of [['\\[','f(t)'],['$g(t)','g(t)']]){
    const expression=name+'=\\frac{1}{2}';
    await hit(target);await press('End');await type('+3');await press('Control+Shift+j');
    assert.equal(await current(),fractions.replace(expression,expression+'+3'));
    await ready();
    await press('Control+z');await ready();assert.equal(await current(),fractions);
  }
  console.log('Append after a display or inline fraction without editing the denominator');

  await page.evaluate(source=>folio.open({name:'Navigation.tex',source,assets:new Map()}),navigation);
  await ready();
  await hit('\\[a');
  const step=async(key,expected)=>{
    await press(key);
    assert.equal(await page.evaluate(()=>document.querySelector('math-field[data-lineae-editing]')?.value),expected);
  };
  await step('ArrowUp',undefined);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),navigation.indexOf('\\[a'));
  await hit('\\[a');
  await step('ArrowDown','b');
  await step('ArrowDown',undefined);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),navigation.indexOf('here.')+5);
  await step('ArrowDown',undefined);
  await step('ArrowDown','\\frac{p}{q}');
  await field.evaluate(f=>f.position=2);
  await step('ArrowDown','\\frac{p}{q}');
  assert.equal(await field.evaluate(f=>f.position),4);
  await step('ArrowDown','c');
  await step('ArrowDown',undefined);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),navigation.indexOf('\\[c\\]')+5);
  await hit('$u$');await step('ArrowDown','v');await step('ArrowUp','u');
  await step('ArrowUp','b');await step('ArrowUp','a');
  assert.equal(await current(),navigation);
  // Commit changes the following object's source offsets. Navigate by the
  // current layout, then undo on the paper without moving the other formula.
  await press('End');await type('+2');await step('ArrowDown','b');
  await step('ArrowDown',undefined);
  assert.equal(await current(),navigation.replace('\\[a\\]','\\[a+2\\]'));
  await press('Control+z');await ready();assert.equal(await current(),navigation);
  assert.deepEqual(errors,[]);
  console.log('Vertical navigation through native formulas, rows, slots and paper boundaries');

  // Identical TeX is not evidence that the writer created a manual break.
  const openLines=async s=>{
    await page.evaluate(source=>folio.open({name:'Rows.tex',source,assets:new Map()}),s);
    await ready();
  };
  const backspace=async(last=false)=>{
    await hit('\\[',last);
    await field.evaluate(f=>{
      const m=f._mathfield.model;
      f.position=m.offsetOf(m.root.body[1].getCell(1,0)[0]);
    });
    await press('Backspace');await press('Control+Shift+j');await ready();
  };
  await openLines(lines);
  await hit('\\[');await field.evaluate(f=>f.position=1);
  await press('Shift+Enter');await press('Control+Shift+j');await ready();
  assert.equal(await current(),split);
  await hit('here');await type('abc');await ready();
  const shifted=split.replace('here','abchere'),joined=lines.replace('here','abchere');
  await backspace(true);assert.equal(await current(),shifted);
  await backspace();assert.equal(await current(),joined);
  await press('Control+z');await ready();assert.equal(await current(),shifted);
  await press('Control+y');await ready();assert.equal(await current(),joined);
  await press('Control+z');await ready();await backspace();assert.equal(await current(),joined);
  await openLines(split);await backspace();assert.equal(await current(),split);
  console.log('Manual breaks survive re-entry and history without adopting authored or reopened rows');

  await openLines(daily);
  await hit('\\[');await press('Home');await press('ArrowRight');await press('ArrowRight');
  await press('Enter');await type('x');await press('Tab');await type('y');
  await press('Control+Shift+j');await ready();
  const withRow=daily.replace('c&d','x&y\\\\c&d');
  assert.equal(await current(),withRow);
  await press('Control+z');await ready();assert.equal(await current(),daily);
  await press('Control+y');await ready();assert.equal(await current(),withRow);
  // Do not wait for a native frame between the next three fields.
  await hit('$x$');await press('End');
  for(const part of ['+a% first\n+b','+c% second\n+d']){
    await field.evaluate((f,text)=>{
      const data=new DataTransfer();data.setData('text/plain','$'+text+'$');
      f.shadowRoot.querySelector('[part~="keyboard-sink"]').dispatchEvent(
        new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true}));
    },part);
  }
  await type('+e');await hit('$y$');await press('End');await type('+f');
  await hit('$z$');await press('End');await type('+u');await press('Enter');await type('END');
  const expected=withRow.replace('$x$','$x+a% first\n+b+c% second\n+d+e$')
    .replace('$y$','$y+f$').replace('$z$','$z+u$END');
  assert.equal(await current(),expected);
  await ready();assert.equal(await current(),expected);
  console.log('Matrix row spacing, rapid annotated paste, field changes and adjacent prose');

  // TeX may omit empty math entirely. The live field still owns the
  // exact object, and undo must select that object, not a hidden body.
  for(const [keys,body] of [['Control+m','$ $'],['Control+Shift+m','\\[\\]']]){
    await openLines(blank);
    const pos=blank.indexOf('\\strut{}');
    await page.evaluate(at=>folio.select({anchor:at,head:at}),pos);
    await press(keys);await type('x');await press('Backspace');
    assert.equal(await value(),'');
    await press('Backspace');assert.equal(await current(),blank);
    await type('a');assert.equal(await current(),blank.replace('\\strut{}','a'));
    await press('Control+z');await ready();assert.equal(await current(),blank);
    await press('Control+z');
    assert.equal(await current(),blank.replace('\\strut{}',()=>body));
    assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:pos,head:pos+body.length});
    await press('Delete');assert.equal(await current(),blank);
    await ready();
  }
  console.log('Empty inline and display deletion, continued typing, whole-object undo and deletion');
}finally{await close();}
