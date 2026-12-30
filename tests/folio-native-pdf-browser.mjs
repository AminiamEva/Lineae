// npm run build && npm run build:folio && node tests/folio-native-pdf-browser.mjs
// Run only the checked-in TeX fixture. Replay its real captures through the
// embedded desktop bridge, including delayed and incomplete deliveries.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFile,realpath} from 'node:fs/promises';
import {relative,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

const source=(await readFile('tests/native-math/fixtures/degraded-page.tex','utf8'))
  .replace('\\draw (0,0)','\\draw[red,line width=2pt] (0,0)')
  .replace('\\begin{document}','\\begin{document}\nHello world.\n\n\\begin{tabular}{ll}A & \\\\B & C\\end{tabular}\n\n')
  .replace('\\end{document}','\\newpage\n\nAnother page.\n\\end{document}');
const edited=source.replace('Hello','XHello');
const host=await startRtex({source});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  async function snapshot(text){
    const {events,spans,revision}=await host.update(text);
    const layouts=events.filter(e=>e.event==='LayoutUpdate');
    const last=layouts.at(-1),version=last.versions.layout_version;
    assert.equal(last.pages_total,2);
    const path=await realpath(last.pdf_fallback);
    const parts=relative(await realpath(tmpdir()),path).split(sep);
    assert.match(parts[0],/^folio-rtex-[a-zA-Z0-9]+$/);
    assert.deepEqual(parts.slice(1),['build','bg','layout-'+version+'.pdf']);
    const bytes=await readFile(path);
    assert.deepEqual(await host.layoutPdf(revision,version),bytes);
    await assert.rejects(host.layoutPdf(revision,version+1),{code:'pdf_missing'});
    await assert.rejects(host.layoutPdf(revision+1,version),{code:'pdf_missing'});
    for(const entry of layouts){
      delete entry.pdf_fallback;
      entry.pdf_fallback_registered=true;
    }
    return {layouts,spans,revision,version,bytes:[...bytes]};
  }
  const first=await snapshot(source);
  const clean=[...await host.exportPdf(first.revision)];
  const second=await snapshot(edited);
  const later=source.replace("Another","XAnother");
  const third=await snapshot(later);
  await host.close();
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1100,height:850}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  async function open(mode,lastPage=false){
    await page.evaluate(async({source,edited,mode,first,second,clean})=>{
      await window.client?.close();
      const el=document.createElement('iframe');
      el.style='display:block;border:0;width:100%;height:840px';
      let revision=0,events=[],current;
      window.calls=[];
      window.saved=source;
      window.delayed=null;
      async function invoke(cmd,args){
        calls.push(cmd);
        if(cmd==='native_tex_open'||cmd==='native_tex_update'){
          if(args.source!==source&&args.source!==edited)throw Error('Unexpected source');
          current=args.source===edited?second:first;
          ++revision;
          events=structuredClone(current.layouts);
          for(const entry of events){
            entry.versions.source_revision=revision;
            if(mode==='intermediate'&&current===first)entry.convergence={state:'Converging'};
            if(mode==='missing')entry.pages_changed=entry.pages_changed.filter(p=>p.page===1);
            if(mode==='mismatch'||mode==='lost'&&current===second)
              for(const p of entry.pages_changed)p.dl.page_width+=65536;
            if(mode==='transform'){
              const line=entry.pages_changed.find(p=>p.page===1)?.dl.lines[0];
              if(line){
                line.items.unshift(['M','save',line.x,line.y],['M','set',line.x,line.y,'2 0 0 2']);
                line.items.push(['M','restore',line.x,line.y]);
              }
            }
            if(mode==='resource'||mode==='inexact'){
              entry.pdf_fallback_registered=false;
              for(const p of entry.pages_changed){
                p.exact=mode==='resource';
                if(p.exact)p.dl.other.push(['unsupported']);
              }
            }
          }
          return {sessionId:'folio',sourceRevision:revision,sourceSpans:{[args.mainFile??'main.tex']:current.spans}};
        }
        if(cmd==='native_tex_poll')return events.splice(0);
        if(cmd==='native_tex_close')return;
        if(args.sessionId!=='folio'||args.sourceRevision!==revision)throw Error('Unexpected revision');
        if(cmd==='native_tex_render_pdf')return clean;
        if(cmd!=='native_tex_pdf'||args.layoutVersion!==current.version)throw Error('Unexpected request '+cmd);
        const result=current.bytes;
        if(mode==='registered'&&current===second)await new Promise(resolve=>{window.delayed=resolve;});
        return result;
      }
      el.folioHost={
        data:{name:'main.tex',language:'en',embedded:true,view:'paper',zoom:100,source,assets:new Map()},
        runtime:{invoke,windowOwner:'test'},ready(c){window.client=c;},
        sync(text){window.saved=text;return true;}
      };
      el.src='/folio/index.html?inspect';
      document.body.replaceChildren(el);
    },{mode,source,edited:lastPage?later:edited,first,second:lastPage?third:second,clean});
    await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.folio);
    const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
    await frame.waitForFunction(()=>folio.layout.pdfBacked||/error|empty object/i.test(document.getElementById('typesetter').textContent));
    await frame.waitForFunction(()=>folio.layout.views?.every(v=>v.ready));
    const result=await frame.evaluate(()=>{
      const {layout}=folio;
      const ink=layout.views?.map(view=>{
        const c=document.createElement('canvas');
        c.width=Math.ceil(view.width);c.height=Math.ceil(view.height);
        const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
        view.draw(ctx,1);
        const rgba=ctx.getImageData(0,0,c.width,c.height).data;
        let dark=0,red=0;
        for(let i=0;i<rgba.length;i+=4){
          if(rgba[i]<180)dark++;
          if(rgba[i]>220&&rgba[i+1]<80&&rgba[i+2]<80)red++;
        }
        return {dark,red};
      });
      return {ink,phase:layout.phase,lines:layout.lines.length,targets:layout.targets?.length,
        objects:layout.objects.length,areas:layout.areas.length,reason:document.getElementById('typesetter').title};
    });
    assert.equal(result.phase,mode==='intermediate'?'intermediate':'converged',result.reason);
    assert.equal(result.ink.length,2);
    assert.ok(result.ink.every(page=>page.dark>0),JSON.stringify(result));
    assert.ok(result.ink[0].red>0&&result.ink[1].red===0,JSON.stringify(result));
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>saved),source);
    console.log(mode,result.ink,result.lines,'editable lines');
    return {frame,result};
  }
  const {frame,result}=await open('registered');
  assert.ok(result.lines>0);
  const offset=source.indexOf('Hello');
  const point=await frame.evaluate(pos=>{
    const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    const view=folio.layout.views[0],canvas=document.querySelector('#sheets canvas');
    const ctx=canvas.getContext('2d'),scale=canvas.width/view.width;
    const {data}=ctx.getImageData((cell.x-view.left)*scale,cell.y*scale,cell.width*scale,cell.height*scale);
    if(!data.some((v,i)=>i%4===0&&v<128))throw Error('The editable cell misses its printed glyph');
    const rect=document.getElementById('stack').getBoundingClientRect();
    return [rect.x+(cell.x+cell.width*.2)*folio.scale,rect.y+(cell.y+cell.height*.5)*folio.scale];
  },offset);
  await page.mouse.click(...point);
  assert.equal(await frame.evaluate(()=>folio.model.selection.head),offset);
  await page.keyboard.insertText('X');
  await page.waitForFunction(()=>window.delayed);
  // Evict the raster underneath the live paragraph. Simulate returning
  // from another page with PDF.js still painting the backing page.
  await frame.evaluate(()=>{
    const view=folio.layout.views[0],load=view.load;
    view.release();
    view.load=()=>new Promise(resolve=>{window.refill=()=>{view.load=load;resolve(load());};});
    const canvas=document.querySelector('#sheets canvas');
    canvas.state=null;canvas.native=null;
    document.querySelector('#paper').dispatchEvent(new Event('scroll'));
  });
  assert.equal(await frame.locator('.loading-sheet').count(),0);
  assert.ok(await frame.evaluate(()=>document.querySelector('#sheets canvas').native.cold));
  await frame.evaluate(()=>refill());
  await frame.waitForFunction(()=>document.querySelector('#sheets canvas').native?.cold===false);
  // Holding the PDF beyond both deadlines must leave the draft live.
  await page.waitForTimeout(3200);
  assert.ok(await frame.evaluate(()=>folio.layout.paragraph&&!document.querySelector('#input').readOnly&&
    !document.querySelector('.rendering-sheet')));
  assert.equal(await page.evaluate(()=>saved),edited);
  await page.keyboard.press('Control+z');
  await frame.waitForFunction(()=>folio.layout.pdfBacked&&folio.layout.revision===2);
  assert.equal(await page.evaluate(()=>saved),source);
  assert.equal(await frame.locator('.rendering-sheet').count(),0);
  await page.evaluate(()=>delayed());
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await frame.evaluate(()=>folio.layout.revision),2);
  assert.equal(await frame.evaluate(()=>folio.layout.source),source);
  const {frame:early}=await open('intermediate');
  assert.equal(await early.locator('#pdf').isDisabled(),true);
  await page.mouse.click(...point);
  await page.keyboard.insertText('X');
  await early.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===1);
  assert.equal(await page.evaluate(()=>saved),edited);
  const {frame:multi}=await open('registered',true);
  const other=await multi.evaluate(pos=>{
    const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    document.querySelector('#paper').scrollTop=cell.y*folio.scale-240;
    const rect=document.querySelector('#stack').getBoundingClientRect();
    return [rect.x+(cell.x+1)*folio.scale,rect.y+(cell.y+cell.height/2)*folio.scale];
  },source.indexOf('Another'));
  await page.mouse.click(...other);
  await page.keyboard.insertText('X');
  await page.waitForFunction(()=>window.delayed);
  assert.ok(await multi.evaluate(()=>folio.layout.paragraph&&!folio.layout.lockedFrom));
  assert.equal(await page.evaluate(()=>saved),later);
  await multi.evaluate(()=>{document.querySelector('#paper').scrollTop=0;});
  await page.mouse.click(...point);
  assert.equal(await multi.evaluate(()=>folio.model.selection.head),offset);
  assert.equal(await multi.locator('#input').evaluate(input=>input.readOnly),false);
  await page.evaluate(()=>delayed());
  await multi.waitForFunction(()=>folio.layout.pdfBacked&&folio.layout.revision===1);
  const {frame:lost}=await open('lost');
  await page.mouse.click(...point);
  await page.keyboard.insertText('X');
  // The final PDF has deliberately unusable geometry. It may not steal
  // an active paper caret, even after the quiet interval has elapsed.
  await lost.waitForFunction(()=>folio.layout.veil&&folio.layout.revision===1);
  await lost.waitForTimeout(3200);
  assert.deepEqual(await lost.evaluate(()=>[folio.layout.veil?.kind,document.activeElement.id,
    folio.model.selection.head]),['paragraph','input',offset+1]);
  await page.evaluate(()=>client.command('mode','source'));
  await lost.waitForFunction(()=>folio.layout.pdfBacked&&folio.layout.revision===1);
  await page.evaluate(()=>client.command('mode','paper'));
  assert.equal(await lost.evaluate(()=>folio.layout.lines.length),0);
  await page.evaluate(()=>client.command('focus'));
  await page.keyboard.insertText('Y');
  await page.evaluate(()=>client.command('formula','\\alpha'));
  assert.equal(await page.evaluate(()=>saved),edited);
  await page.evaluate(()=>client.command('mode','source'));
  await page.keyboard.press('Backspace');
  await lost.waitForFunction(()=>folio.layout.pdfBacked&&folio.layout.revision===2);
  assert.equal(await page.evaluate(()=>saved),source);
  await page.evaluate(()=>client.command('mode','paper'));
  await page.mouse.click(...point);
  assert.deepEqual(await lost.evaluate(()=>[document.activeElement.id,folio.model.selection.head]),['input',offset]);
  const transformed=await open('transform');
  assert.deepEqual(await transformed.frame.evaluate(pos=>{
    const {lines,targets}=folio.layout;
    return [lines.some(l=>l.from<=pos&&l.to>pos),targets.some(t=>t.from<=pos&&t.to>pos),
      lines.some(l=>l.page===2)];
  },offset),[false,false,true]);
  for(const mode of ['mismatch','missing','resource','inexact']){
    const {result:r}=await open(mode);
    assert.deepEqual([r.lines,r.objects,r.areas,r.targets],[0,0,0,0]);
    const clean=mode==='resource'||mode==='inexact';
    assert.ok(await page.evaluate(name=>calls.includes(name),clean?'native_tex_render_pdf':'native_tex_pdf'));
  }
  assert.deepEqual(errors,[]);
  console.log('Folio native PDF capture, rollback, stale delivery and read-only fallback passed.');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
