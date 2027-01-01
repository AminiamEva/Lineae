import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';

const url=new URL(process.argv[2]||pathToFileURL('apps/web/folio/index.html'));
url.searchParams.set('inspect','');
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const key=name=>page.keyboard.press(name);
const grid='\\begin{tabular}{|l|r|}\r\n\\hline\r\nA & B \\\\\r\nC & D \\\\\r\n\\hline\r\n\\end{tabular}';
const open=async (source=grid,row=0,column=0)=>page.evaluate(([source,row,column])=>{
  folio.open({source,name:'Table.tex',assets:new Map()});
  const pos=folio.model.doc.blocks.find(b=>b.type==='table').rows[row][column].bodyFrom;
  folio.select({anchor:pos,head:pos});
},[source,row,column]);
const state=()=>page.evaluate(()=>{
  const {doc,selection:{anchor,head},source}=folio.model;
  const table=doc.blocks.find(b=>b.type==='table');
  return {source,anchor,head,selected:source.slice(anchor,head),columns:table?.columns,
    rows:table?.rows.map(row=>row.map(cell=>source.slice(cell.bodyFrom,cell.bodyTo)))};
});
const paste=(text,html)=>page.evaluate(([text,html])=>{
  const clipboardData=new DataTransfer();
  if(text!=null)clipboardData.setData('text/plain',text);
  if(html)clipboardData.setData('text/html',html);
  document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
},[text,html]);
try{
  await page.goto(url.href);
  await page.waitForFunction(()=>window.folio?.layout);

  const replay=async before=>{
    const after=await state();
    await key('Control+z');assert.deepEqual(await state(),before);
    await key('Control+Shift+z');assert.deepEqual(await state(),after);
  };
  await open();
  await key('Tab');assert.equal((await state()).selected,'B');
  await key('Shift+Tab');assert.equal((await state()).selected,'A');
  await key('Shift+Tab');assert.equal((await state()).selected,'A');
  await key('Tab');await key('Tab');assert.equal((await state()).selected,'C');
  await key('Shift+Tab');assert.equal((await state()).selected,'B');
  await open(grid,1,1);
  const last=await state();
  await key('Tab');
  const grown=await state();
  assert.deepEqual(grown.rows[2],['','']);
  await replay(last);
  await key('X');assert.deepEqual((await state()).rows[2],['X','']);
  await replay(grown);
  console.log('Tab, Shift+Tab, row extension, typing and history passed');

  for(const [action,rows,cols,index] of [
    ['row',3,2,4],['rowAbove',3,2,2],['column',2,3,5],['columnLeft',2,3,4],
    ['removeRow',1,2,1],['removeColumn',2,1,1],
  ]){
    await open(grid,1,1);
    const before=await state();
    await page.evaluate(name=>folio.action(name),action);
    const result=await state();
    assert.deepEqual(result.rows.map(r=>r.length),Array(rows).fill(cols),action);
    await replay(before);
    await key('X');
    assert.ok((await state()).rows.flat()[index].includes('X'),action);
    await replay(result);
  }
  console.log('Row and column actions, caret and history passed');

  await open();
  const initial=await state();
  await paste('e\tf\r\ng\th\r\n');
  assert.deepEqual((await state()).rows,[['e','f'],['g','h']]);
  await replay(initial);
  await key('X');assert.equal((await state()).rows[1][1],'hX');
  await open(grid,1,1);
  await paste('1&2\t50%\n3\t4');
  const expanded=await state();
  assert.deepEqual(expanded.rows,[['A','B',''],['C','1\\&2','50\\%'],['','3','4']]);
  assert.equal(expanded.columns,'|l|r|c|');
  assert.doesNotMatch(expanded.source,/(?<!\r)\n/);
  await replay(last);
  await open(expanded.source,2,2);
  assert.deepEqual((await state()).rows,expanded.rows);
  console.log('TSV, escaping, growth, undo, redo and reopen passed');

  await open();
  await paste(null,'<meta charset="utf-8"><div><!--StartFragment-->'+
    '<table><thead><tr><th>A &amp; B</th><th>50%</th></tr></thead>'+
    '<tbody><tr><td><b>X</b><br>Y</td><td>\\input{x}</td></tr></tbody></table><!--EndFragment--></div>');
  const imported=await state();
  assert.deepEqual(imported.rows,[['A \\& B','50\\%'],['X\\\\\\strut{}Y','\\textbackslash{}input\\{x\\}']]);
  assert.ok(imported.source.includes('\\shortstack{\\strut{}X\\\\\\strut{}Y}'));
  await replay(initial);
  await open(grid,0,1);
  await paste('First\nSecond','<table><tr><td>First</td></tr><tr><td>Second</td></tr></table>');
  assert.deepEqual((await state()).rows,[['A','First'],['C','Second']]);
  await open();
  const requests=[];
  await page.route('https://clipboard.invalid/**',route=>{requests.push(route.request().url());return route.abort();});
  for(const invalid of [
    '<tr><td colspan="2">Wide</td></tr><tr><td>C</td><td>D</td></tr>',
    '<tr><td>A</td></tr><tr><td>C</td><td>D</td></tr>',
    '<tr><td><table><tr><td>Nested</td></tr></table></td></tr>',
    '<tr><td><img src="https://clipboard.invalid/image"><iframe src="https://clipboard.invalid/frame"></iframe></td></tr>',
  ]){
    await paste('overwrite\there','<table>'+invalid+'</table>');
    assert.deepEqual(await state(),initial);
  }
  assert.deepEqual(requests,[]);
  console.log('External HTML grids, literal TeX, hard breaks, single columns and rejected spans passed');

  for(const tail of ['','\r\n\r\nTail']){
    await open(grid+tail,1,1);
    await key('Control+j');
    const exited=await state();
    await key('X');
    assert.equal((await state()).source,grid+'\r\n\r\nX'+(tail?'Tail':''));
    await replay(exited);
  }
  console.log('Exit to new and existing paragraphs passed');
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
