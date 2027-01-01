import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=[
  '\\documentclass{article}','\\begin{document}','Before.','','\\begin{tabular}{|l|l|l|l|}',
  '\\hline','aa & ab & ac & ad \\\\ % first','ba & bb & bc & bd \\\\','ca & cb & cc & cd \\\\',
  '\\hline','\\end{tabular}','','After.','\\end{document}',
].join('\r\n');
const formulas=source.replace('aa & ab & ac & ad','$x^2$ & $y^2$ & $z^2$ & $t^3$');
const fractions=source.replace('ba & bb & bc & bd',Array(4).fill('$\\frac{1}{2}$').join(' & '));
const native=process.argv.includes('--native');
async function launch(){
  if(native)return launchFolio({headless:true,inspect:true,trust:({source:s})=>[sample,source,formulas,fractions].includes(s)});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
  return {page,close:()=>browser.close()};
}
const {page,close}=await launch();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const key=name=>page.keyboard.press(name);
async function ready(){
  if(native){
    await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
      null,{timeout:45000});
    assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  }
}
const read=()=>page.evaluate(()=>folio.model.source);
const point=(i,j)=>page.evaluate(([i,j])=>{
  const {layout,model,scale}=folio;
  const part=model.doc.blocks.find(b=>b.type==='table').rows[i][j];
  const line=layout.lines.find(l=>l.part===part);
  if(!line)throw Error('Missing mapped cell '+i+','+j);
  const r=document.querySelector('#stack').getBoundingClientRect();
  return [r.x+(line.stops[0].x+2)*scale,r.y+(line.y+line.height/2)*scale];
},[i,j]);
const menu=async(i,j,name)=>{
  await page.mouse.click(...await point(i,j),{button:'right'});
  await page.locator('#folio-context [data-action="'+name+'"]').click({timeout:3000});
};
const drag=async(i,j,k,l)=>{
  await page.mouse.move(...await point(i,j));
  await page.mouse.down();
  await page.mouse.move(...await point(k,l),{steps:6});
  await page.mouse.up();
};
const clipboard=(type,data)=>page.evaluate(([type,data])=>{
  const clipboardData=new DataTransfer();
  if(data)for(const [key,value] of Object.entries(data))clipboardData.setData(key,value);
  document.querySelector('#input').dispatchEvent(new ClipboardEvent(type,{clipboardData,bubbles:true,cancelable:true}));
  return Object.fromEntries(clipboardData.types.map(key=>[key,clipboardData.getData(key)]));
},[type,data]);
const copied=async()=> (await clipboard('copy'))['text/plain'];
const mask=()=>page.evaluate(()=>{
  const {layout,model}=folio;
  const rows=model.doc.blocks.find(b=>b.type==='table').rows;
  const canvas=document.querySelector('#sheets canvas'),rect=canvas.getBoundingClientRect();
  const stack=document.querySelector('#stack').getBoundingClientRect();
  const ctx=canvas.getContext('2d');
  return rows.map(row=>row.map(part=>{
    const l=layout.lines.find(line=>line.part===part);
    const x=Math.round((stack.x+folio.scale*l.stops[0].x-rect.x)*canvas.width/rect.width);
    const y=Math.round((stack.y+folio.scale*l.y-rect.y)*canvas.height/rect.height);
    const rgba=ctx.getImageData(x,y,8,8).data;
    for(let p=0;p<rgba.length;p+=4)if(rgba[p+1]-rgba[p]>8&&rgba[p+1]-rgba[p+2]>12)return 1;
    return 0;
  }).join(''));
});
try{
  await page.waitForFunction(()=>window.folio?.model);
  await ready();
  await page.evaluate(source=>folio.open({source,name:'grid.tex',assets:new Map()}),source);
  await ready();
  await drag(1,1,0,2);
  assert.equal(await copied(),'ab\tac\nbb\tbc');
  assert.deepEqual(await mask(),['0110','0110','0000']);
  await menu(0,1,'centerCell');await ready();
  assert.equal(await read(),source.replace('{|l|l|l|l|}','{|l|c|c|l|}'));
  assert.equal(await copied(),'ab\tac\nbb\tbc');
  await key('Control+z');await ready();
  assert.equal(await read(),source);
  await key('Control+b');
  assert.equal(await read(),source.replace(/\b[ab][bc]\b/g,'\\textbf{$&}'));
  await ready();
  await key('Control+z');await ready();
  assert.equal(await read(),source);
  assert.equal(await copied(),'ab\tac\nbb\tbc');
  const cut=await clipboard('cut');
  assert.equal(cut['text/plain'],'ab\tac\nbb\tbc');
  assert.equal(await read(),source.replace('ab & ac',' & ').replace('bb & bc',' & '));
  await ready();
  await clipboard('paste',cut);await ready();
  assert.equal(await read(),source);
  await menu(1,1,'selectColumn');
  assert.equal(await copied(),'ab\nbb\ncb');
  assert.deepEqual(await mask(),['0100','0100','0100']);
  await clipboard('paste',{'text/plain':'A\r\nB\r\nC'});
  assert.equal(await read(),source.replace('ab &','A &').replace('bb &','B &').replace('cb &','C &'));
  await key('Control+z');await ready();
  await menu(1,0,'selectRow');
  assert.equal(await copied(),'ba\tbb\tbc\tbd');
  // These shortcuts must stay in the grid; Shift+C has another meaning
  // in prose. Undo also restores the rectangle's own clipboard contents.
  for(const [second,shape] of [['Shift+r',[4,4]],['Shift+c',[3,5]],['x',[2,4]],['y',[3,3]]]){
    await key('Control+e');await key(second);
    assert.deepEqual(await page.evaluate(()=>{
      const {rows}=folio.model.doc.blocks.find(b=>b.type==='table');
      return [rows.length,rows[0].length];
    }),shape,second);
    await key('Control+z');await ready();
    assert.equal(await read(),source);
    assert.equal(await copied(),'ba\tbb\tbc\tbd');
  }
  await drag(0,1,0,2);
  await menu(0,1,'merge');
  assert.match(await read(),/\\multicolumn\{2\}\{l\|\}\{ab ac\}/);
  await ready();
  await page.keyboard.type('!');
  assert.match(await read(),/\\multicolumn\{2\}\{l\|\}\{ab ac!\}/);
  await ready();
  await menu(0,1,'split');
  await ready();
  await page.mouse.click(...await point(0,1));
  await clipboard('paste',{'text/plain':'One\tTwo'});
  assert.match(await read(),/\\multicolumn\{1\}\{l\|\}\{One\}\s*&\s*Two/);
  await ready();
  const restored=await read();
  await page.mouse.click(...await point(2,3));
  await key('Tab');
  await page.keyboard.type('Z');
  assert.match(await read(),/cd \\\\\r\nZ &  &  &/);
  await ready();
  await menu(3,0,'removeRow');await ready();
  assert.equal(await read(),restored);
  for(const [action,value,tex] of [
    ['tableCaption','Table 100%','\\caption{Table 100\\%}'],
    ['tableLabel','tab:tested','\\label{tab:tested}'],
  ]){
    await menu(0,0,action);
    const field=page.locator('dialog[data-kind="'+action+'"] input');
    await field.fill(value,{timeout:3000});
    await field.press('Enter');
    await ready();
    assert.ok((await read()).includes(tex));
  }
  await key('Control+z');await key('Control+z');await ready();
  assert.equal(await read(),restored);
  await page.mouse.click(...await point(0,0));
  await key('End');
  await key('Enter');await ready();
  const tail=await page.evaluate(()=>{
    const {layout,model}=folio;
    const cell=model.doc.blocks.find(b=>b.type==='table').rows[0][0];
    return {count:layout.lines.filter(l=>l.part===cell).length,at:model.selection.head===cell.bodyTo,
      focused:document.activeElement.id==='input',stack:cell.stacked};
  });
  assert.deepEqual(tail,{count:2,at:true,focused:true,stack:true});
  await page.keyboard.type('Second');await ready();
  assert.ok((await read()).includes('\\shortstack{\\strut{}aa\\\\\\strut{}Second}'));
  await key('Home');await key('Backspace');await ready();
  assert.equal(await read(),restored.replace('aa &','aaSecond &'));
  await key('Control+z');await ready();
  assert.ok((await read()).includes('\\shortstack{\\strut{}aa\\\\\\strut{}Second}'));
  const stacked=await read();
  await page.mouse.click(...await point(2,3));
  await key('Tab');await ready();
  await page.keyboard.type('Row');await ready();
  assert.match(await read(),/cd \\\\\r\nRow &  &  &/);
  await key('Control+z');await key('Control+z');await ready();
  assert.equal(await read(),stacked);
  await page.evaluate(source=>folio.open({source,name:'math-grid.tex',assets:new Map()}),formulas);
  await ready();
  await page.mouse.click(...await point(0,0));
  await page.locator('math-field[data-lineae-editing]').waitFor({timeout:5000});
  await key('End');await key('+');await key('1');
  await key('Control+Shift+j');await ready();
  assert.match(await read(),/\$x\^(?:2|\{2\})\+1\$ & \$y\^2\$/);
  const updated=await read();
  await page.mouse.click(...await point(1,1));
  await clipboard('paste',{'text/html':'<table><tr><td>1 &amp; 2</td></tr><tr><td>50%</td></tr></table>'});
  await ready();
  assert.equal(await read(),updated.replace('bb &','1 \\& 2 &').replace('cb &','50\\% &'));
  await key('Control+z');await ready();
  assert.equal(await read(),updated);
  if(native){
    await page.evaluate(source=>folio.open({source,name:'fractions.tex',assets:new Map()}),fractions);
    await ready();
    await page.mouse.click(...await point(0,3));
    await key('Tab');assert.equal(await copied(),'ca');
    await key('Shift+Tab');assert.equal(await copied(),'ad');
    await key('Tab');await page.keyboard.type('Next');await ready();
    assert.equal(await read(),fractions.replace('ca &','Next &'));
    await key('Control+z');await ready();
    assert.equal(await read(),fractions);
  }
  assert.deepEqual(errors,[]);
  console.log((native?'LuaLaTeX':'Draft')+' table selection, ink, clipboard, history, formatting and edits after merge/split passed');
}finally{await close();}
