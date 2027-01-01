import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {relative,sep} from 'node:path';
import {tmpdir} from 'node:os';

// Exercise the desktop's registered fallback, never the clean export. Only
// the current, test-owned layout PDF may supply coordinates for later edits.
export function drawingHost(invoke){
  let captured;
  return async(cmd,args)=>{
    if(cmd==='native_tex_pdf'){
      assert.equal(args.sessionId,'local');
      assert.equal(args.sourceRevision,captured.revision);
      assert.equal(args.layoutVersion,captured.version);
      return captured.bytes;
    }
    const response=await invoke(cmd,args);
    if(cmd==='native_tex_poll')for(const event of response){
      if(event.event!=='LayoutUpdate'||!event.pdf_fallback)continue;
      const {source_revision:revision,layout_version:version}=event.versions;
      const path=await realpath(event.pdf_fallback);
      const [folder,...rest]=relative(await realpath(tmpdir()),path).split(sep);
      assert.match(folder,/^folio-rtex-[a-zA-Z0-9]+$/);
      assert.deepEqual(rest,['build','bg','layout-'+version+'.pdf']);
      captured={version,revision,bytes:await readFile(path)};
      delete event.pdf_fallback;
      event.pdf_fallback_registered=true;
    }
    return response;
  };
}

export async function drawingFlow(page,surface,native){
  const k=page.keyboard;
  const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const frame=page.frame({url:/\/folio\/index\.html/});
  const settled=async(typing=true)=>{
    if(!native)return;
    await frame.waitForFunction(()=>/^(LuaLaTeX|.*error)$/.test(document.querySelector('#typesetter').textContent),
      null,{timeout:60000});
    const status=surface.locator('#typesetter');
    assert.equal(await status.textContent(),'LuaLaTeX',await status.getAttribute('title'));
    assert.equal(await surface.locator('#input').isEnabled(),typing);
  };
  await k.type('BeforeAfter');
  await settled();
  for(let i=0;i<5;i++)await k.press('ArrowLeft');
  const original=await read();
  await page.locator('.ribbon-tabs [data-group=insert]').click();
  const button=name=>page.locator('header [data-source-action="'+name+'"]:visible');
  await k.press('Shift+ArrowRight');
  assert.ok(await button('TikZ').isDisabled());
  await k.press('ArrowLeft');
  await button('TikZ').click();
  const code=String.raw`\begin{tikzpicture}
\draw[red,very thick] (0,0)--(1,1);
\end{tikzpicture}`;
  await page.locator('.tikz-studio-libraries').fill('\\usetikzlibrary{arrows.meta}');
  await page.locator('.tikz-studio-code').fill(code);
  await page.locator('.tikz-studio-insert').click();
  const drawing=original.replace('\\begin{document}','\\usepackage{tikz}\n\\usetikzlibrary{arrows.meta}\n\\begin{document}')
    .replace('BeforeAfter','Before\n\n'+code+'\n\nAfter');
  assert.equal(await read(),drawing);
  await settled();
  await k.type('X');
  assert.equal(await read(),drawing.replace('After','XAfter'));
  await k.press('Control+z');assert.equal(await read(),drawing);
  if(native){
    await settled();
    const sheet=surface.locator('#sheets canvas').first();
    const red=await sheet.evaluate(c=>{
      const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);
      const hits=[];
      for(let i=0;i<data.length;i+=4)
        if(data[i]>180&&data[i+1]<90&&data[i+2]<90&&data[i+3])hits.push(i/4);
      const pixel=hits[Math.floor(hits.length/2)];
      return hits.length&&{x:pixel%c.width/c.width,y:Math.floor(pixel/c.width)/c.height};
    });
    assert.ok(red,'red vector must be painted on the Lua page');
    const bounds=await sheet.boundingBox();
    await page.mouse.dblclick(bounds.x+red.x*bounds.width,bounds.y+red.y*bounds.height);
    const studio=page.locator('.tikz-studio-code');
    await studio.waitFor({timeout:3000});
    assert.equal(await studio.inputValue(),code);
    await studio.fill(code.replace('(1,1)','(2,1)'));
    await page.locator('.tikz-studio-insert').click();
    assert.equal(await read(),drawing.replace('(1,1)','(2,1)'));
    await settled(false);
    await k.press('Control+z');assert.equal(await read(),drawing);
  }
  await k.press('Control+z');assert.equal(await read(),original);
  await k.press('Control+Shift+z');assert.equal(await read(),drawing);
  await k.press('Control+z');await settled();

  await page.locator('.ribbon-tabs [data-group=insert]').click();
  await button('CircuiTikZ').click();
  const group=page.locator('.tikz-tree details').filter({hasText:'Resistive bipoles'});
  if(!await group.evaluate(el=>el.open))await group.locator('summary').click();
  await group.getByRole('button',{name:'Resistor (american)',exact:true}).click();
  await page.locator('.tikz-canvas').click();
  await page.locator('.tikz-layer-items > [data-uid]').first().waitFor();
  await page.locator('.tikz-finish').click();
  const circuit=await read();
  assert.match(circuit,/\\usepackage\{circuitikz\}/);
  assert.match(circuit,/Before\s+[^]*\\begin\{tikzpicture\}[^]*\\draw[^]*\\end\{tikzpicture\}\s+After/);
  await settled();
  if(native){
    const sheet=surface.locator('#sheets canvas').first();
    const point=await sheet.evaluate(c=>{
      const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);
      const bands=[];
      for(let y=0;y<c.height*.5;y++)for(let x=0;x<c.width;x++){
        const at=(y*c.width+x)*4;
        if(data[at+3]&&data[at]<175){
          if(!bands.length||bands.at(-1).bottom+1<y)bands.push({top:y,left:x,right:x});
          const row=bands.at(-1);
          row.bottom=y;row.left=Math.min(row.left,x);row.right=Math.max(row.right,x);
        }
      }
      const row=bands[1];
      return {rows:bands.length,x:(row.left+row.right)/2/c.width,y:(row.top+row.bottom)/2/c.height};
    });
    assert.equal(point.rows,3,circuit);
    const bounds=await sheet.boundingBox();
    await page.mouse.dblclick(bounds.x+point.x*bounds.width,bounds.y+point.y*bounds.height);
    const part=page.locator('.tikz-layer-items > [data-uid]').first();
    await part.waitFor({timeout:5000});
    await page.locator('button[data-tool=select]').click();
    const box=await part.boundingBox();
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    const scale=page.locator('.tikz-property-panel label').filter({hasText:/^Scale$/}).locator('input');
    await scale.fill('1.1');await scale.press('Tab');
    await page.locator('.tikz-finish').click();
    const scaled=await read();
    assert.equal(scaled.replace(', /tikz/circuitikz/bipoles/length=1.54cm',''),circuit);
    assert.notEqual(scaled,circuit);
    await settled(false);
    await page.mouse.dblclick(bounds.x+point.x*bounds.width,bounds.y+point.y*bounds.height);
    await part.waitFor({timeout:5000});
    await page.locator('.tikz-finish').click();
    assert.equal(await read(),scaled);
    await k.press('Control+z');assert.equal(await read(),circuit);
  }
  await k.press('Control+z');assert.equal(await read(),original);
  await k.press('Control+Shift+z');assert.equal(await read(),circuit);
  await k.press('Control+s');
  await page.waitForFunction(text=>window.saved===text,circuit);
  await settled();
  console.log('TikZ and CircuiTikZ, single-step history and save passed',native?'LuaLaTeX':'draft');
}
