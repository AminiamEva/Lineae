import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {H,W,PITCH} from '../apps/web/folio/layout.mjs';

const source=[
  '\\documentclass{article}','\\begin{document}','\\begin{tabular}{|l|r|}',
  '\\hline Name & Count \\\\ \\hline',
  ...Array.from({length:96},(_,i)=>'Longer row name '+i+' & '+i+' \\\\'),
  '\\hline','\\end{tabular}','\\end{document}',
].join('\r\n');
const url=pathToFileURL('apps/web/folio/index.html');
url.searchParams.set('inspect','');
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({viewport:{width:1380,height:980}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url.href);await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(async source=>{
    await document.fonts.ready;
    folio.open({source,name:'continued.tex',assets:new Map()});
    const at=source.indexOf('Name');
    folio.select({anchor:at,head:at},true,false);
  },source);
  const scroll=async index=>{
    await page.evaluate(([index,pitch])=>{
      document.querySelector('#paper').scrollTop=index*pitch*folio.scale;
    },[index,PITCH]);
    await page.waitForFunction(i=>document.querySelector('#sheets').children[i]?.width>0,index);
  };
  const sample=async index=>page.evaluate(([index,w,h,pitch])=>{
    const l=folio.layout,c=document.querySelector('#sheets').children[index];
    const copy=l.tableHeads.get(1),sx=c.width/w,sy=c.height/h;
    const at=(index?copy.top:copy.origin)-index*pitch;
    const x=Math.round((copy.left+5)*sx),y=Math.round((at+2)*sy);
    const width=Math.floor((copy.right-copy.left-10)*sx),height=Math.floor((copy.height-4)*sy);
    const pixels=c.getContext('2d').getImageData(x,y,width,height).data;
    let hash=0,ink=0,selected=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]&&pixels[i]<60)ink++;
      if(pixels[i]===214&&pixels[i+1]===230&&pixels[i+2]===207)selected++;
      for(let j=i;j<i+4;j++)hash=(Math.imul(hash,31)+pixels[j])|0;
    }
    return {hash,ink,selected};
  },[index,W,H,PITCH]);
  const original=await sample(0);
  assert.ok(original.ink>40);
  await scroll(1);
  const repeat=await sample(1);
  assert.deepEqual(repeat,original);
  const at=source.indexOf('Name');
  const point=await page.evaluate(()=>{
    const head=folio.layout.tableHeads.get(1),rect=document.querySelector('#stack').getBoundingClientRect();
    return [rect.x+(head.left+12)*folio.scale,rect.y+(head.top+8)*folio.scale];
  });
  await page.mouse.click(...point);
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:at,head:at});
  const copied=await page.evaluate(()=>{
    const rows=folio.model.doc.blocks[0].rows;
    folio.select({anchor:rows[0][0].bodyFrom,head:rows.at(-1).at(-1).bodyTo},true,false);
    const data=new DataTransfer();
    document.getElementById('input').dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,cancelable:true}));
    return data.getData('text/plain');
  });
  assert.equal(copied.match(/Name/g)?.length,1);
  assert.equal(copied.match(/Count/g)?.length,1);
  assert.ok(copied.includes('Longer row name 95'));
  assert.deepEqual(await sample(1),original,'cross-page selection skips the duplicate header');
  await page.evaluate(at=>folio.select({anchor:at,head:at+4},true,false),at);
  assert.deepEqual(await sample(1),original,'selection on the first sheet does not paint in a copy');
  await page.keyboard.type('Item');
  assert.equal(await page.evaluate(()=>folio.model.source),source.replace('Name','Item'));
  await scroll(1);
  const edited=await sample(1);
  assert.notEqual(edited.hash,original.hash);
  assert.equal(edited.selected,0);
  await page.keyboard.press('Control+z');await scroll(1);
  assert.equal(await page.evaluate(()=>folio.model.source),source);
  assert.deepEqual(await sample(1),original);
  assert.deepEqual(errors,[]);
  console.log('Repeated draft header pixels, pointer isolation, selection, editing and undo passed');
}finally{await browser.close();}
