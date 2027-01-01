// Exercise desktop routing with a stub child. With --native, reopen the
// real child with XeLaTeX and verify the source across each paper edit.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeBlank,xeProbe} from '../apps/web/folio/xe-source.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(()=>{
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='fixture';
    window.__TAURI__={core:{invoke:async()=>null}};
  });
  await page.route(url+'folio/index.html',route=>route.fulfill({contentType:'text/html',body:
    '<script>window.folioLoaded=true;const host=frameElement.folioHost;'+
    'host.ready({finish:()=>true,close(){},command(key){window.lastCommand=key;}});</script>'}));
  await page.goto(url);
  const button=page.locator('#folio-toggle'),selector=page.locator('#native-tex-toggle');
  assert.equal(await selector.getAttribute('data-engine'),'xe');
  await button.click();
  const frame=page.locator('#folio-workspace');
  await page.waitForFunction(()=>document.querySelector('#folio-workspace')?.contentWindow.folioLoaded);
  const snapshot=await frame.evaluate(async frame=>{
    const {engine,attachedSnapshot}=frame.folioHost.data;
    const files=['local.sty','diagram.pdf','diagram.png','other.tex'].map(path=>[path,new Blob(['sample'])]);
    const tex='\\documentclass{article}\\usepackage{local}\\begin{document}\\includegraphics{diagram}\\end{document}';
    const result=await attachedSnapshot(tex,new Map(files));
    return [engine,result.files.map(file=>file.path)];
  });
  assert.deepEqual(snapshot,['xe',['diagram.pdf','local.sty']]);
  const control=page.locator('#folio-typeset');
  const state=(phase,status,native=true)=>frame.evaluate((frame,values)=>
    frame.folioHost.state({...values,view:'paper',page:1,pages:1}),{phase,status,native});
  await state('pending','Typesetting…');
  assert.ok(await control.isDisabled());
  await state('converged','XeLaTeX');
  assert.ok(await control.isHidden(),'the engine selector already identifies XeLaTeX');
  for(const native of [true,false]){
    await state('error','XeLaTeX unavailable',native);
    assert.equal(await control.textContent(),'Retry XeLaTeX');
    assert.equal(await control.getAttribute('aria-pressed'),null);
    await control.click();
    assert.equal(await frame.evaluate(el=>el.contentWindow.lastCommand),'typesetter');
    await frame.evaluate(el=>{el.contentWindow.lastCommand=null;});
  }
  await button.click();
  await frame.waitFor({state:'detached'});
  assert.equal(await selector.getAttribute('data-engine'),'xe');
  if(process.argv.includes('--native')){
    const blank=readFileSync(new URL('../apps/desktop/src-tauri/src/default-writing-paper.tex',import.meta.url),'utf8')
      .replaceAll('\r\n','\n').replace('\\thispagestyle{empty}\\null','');
    const written=blank.replace('\\end{document}','汉A\n\\end{document}');
    const colored=written.replace('\\begin{document}', '\\usepackage{xcolor}\n\\begin{document}');
    const spaced=colored.replace('汉A','{\\linespread{1.5}\\selectfont 汉A\\par}');
    const bold=colored.replace('汉A','\\textbf{汉A}');
    const sans=colored.replace('汉A','\\textsf{汉A}');
    const drawing='\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}';
    const drawn=colored.replace('\\begin{document}','\\usepackage{tikz}\n\\begin{document}').replace('汉A','汉A\n\n'+drawing);
    const changed=spaced.replace('汉A','汉AX');
    const png=readFileSync('apps/web/assets/brand/lineae-logo.png');
    const picture=colored.replace('\\begin{document}','\\usepackage{graphicx}\n\\begin{document}')
      .replace('汉A','汉A\n\n\\includegraphics[width=0.6\\linewidth]{stamp.png}');
    const narrower=picture.replace('0.6\\linewidth','0.45\\linewidth');
    const allowed=new Set([blank,written,colored,spaced,sans,bold,changed,drawn,picture,narrower].flatMap(text=>[xeBlank(text),xeProbe(text)]));
    const host=createXeHost({trust:job=>job.source===xeBlank(blank)});
    try{
      await page.unroute(url+'folio/index.html');
      await page.exposeFunction('nativeXe',async(cmd,args)=>{
        if(cmd==='native_tex_open'||cmd==='native_tex_update'){
          assert.ok(allowed.has(args.source));
          if(args.files.length){
            assert.deepEqual(args.files.map(f=>f.path),['stamp.png']);
            assert.ok(png.equals(Buffer.from(args.files[0].bytes)));
          }
        }
        if(cmd==='native_tex_xe_page')return null; // Exercise the full PDF path.
        const answer=await host.invoke(cmd,args);
        return answer instanceof Uint8Array?[...answer]:answer;
      });
      await page.evaluate(()=>{window.__TAURI__.core.invoke=window.nativeXe;});
      await button.click();
      const surface=page.frameLocator('#folio-workspace');
      async function settled(source){
        await page.waitForFunction(()=>document.querySelector('#folio-workspace')?.contentDocument
          ?.querySelector('#typesetter')?.textContent==='XeLaTeX',null,{timeout:90000});
        assert.equal(await surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString()),source);
        assert.ok(await surface.locator('#sheets canvas').count());
      }
      await settled(blank);
      await surface.locator('#input').focus();
      await page.keyboard.insertText('汉A');await settled(written);
      await page.keyboard.press('Control+z');await settled(blank);
      await page.keyboard.press('Control+y');await settled(written);
      // Preamble edits must enter the foreground history and reach Xe;
      // editing the parent Source mirror would leave this frame stale.
      await page.keyboard.press('Alt+f');
      await page.locator('[data-ribbon-page=files]').waitFor();
      await page.locator('[data-group=modules]').click();
      await page.locator('[aria-controls=package-manager]').click();
      const packages=page.locator('dialog[open]').first();
      await packages.getByText('Load package',{exact:true}).click();
      await packages.locator('input[placeholder=geometry]').fill('xcolor');
      await packages.getByRole('button',{name:'Load selected package'}).click();
      await page.keyboard.press('Escape');
      await settled(colored);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(written);
      await page.keyboard.press('Control+y');await settled(colored);
      await page.locator('[data-group=home]').click();
      const spacing=page.getByRole('button',{name:'Line spacing',exact:true});
      await spacing.click();
      await settled(spaced);
      await surface.locator('#input').focus();
      await page.keyboard.press('End');
      await page.keyboard.insertText('X');await settled(changed);
      await page.keyboard.press('Control+z');await settled(spaced);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(colored);
      await surface.locator('#input').focus();
      await page.keyboard.press('End');await page.keyboard.press('Shift+Home');
      const floating=page.locator('.text-float-toolbar[data-xe]');
      const inputBox=await surface.locator('#input').boundingBox();
      const hoverText=()=>page.mouse.move(inputBox.x+4,inputBox.y+inputBox.height/2);
      await hoverText();
      await floating.waitFor({timeout:3000});
      await page.keyboard.press('Escape');
      await floating.waitFor({state:'hidden',timeout:2000});
      await page.mouse.move(inputBox.x+6,inputBox.y+inputBox.height/2);
      await floating.locator('.tft-bold').click({timeout:3000});
      await settled(bold);
      await page.keyboard.press('Control+z');await settled(colored);
      await page.keyboard.press('End');await page.keyboard.press('Shift+Home');
      await hoverText();
      await floating.locator('select[data-format-attribute=fontFamily]').selectOption('Arial',{timeout:3000});
      await settled(sans);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(colored);
      await page.keyboard.press('End');await page.keyboard.press('Shift+Home');
      await page.locator('select[data-format-attribute=fontFamily]:not(.text-float-toolbar *)').first().selectOption('Arial',{timeout:4000});
      await settled(sans);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(colored);
      await page.keyboard.press('End');
      await page.keyboard.press('Control+Shift+t');
      await page.locator('.tikz-studio-libraries').fill('');
      await page.locator('.tikz-studio-code').fill(drawing);
      await page.locator('.tikz-studio-insert').click();
      await settled(drawn);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(colored);
      await page.keyboard.press('End');
      await page.locator('[data-group=insert]').click();
      const choose=page.waitForEvent('filechooser');
      await page.locator('[data-source-action=figure]').first().click();
      await (await choose).setFiles({name:'stamp.png',mimeType:'image/png',buffer:png});
      await settled(picture);
      const imageTab=page.locator('[data-group=image]');
      await imageTab.waitFor();
      assert.equal(await imageTab.getAttribute('aria-pressed'),'true');
      const width=page.locator('.image-tools input[aria-label=Width]');
      await width.fill('0.45');
      await width.press('Tab');
      await settled(narrower);
      await surface.locator('#input').focus();
      await page.keyboard.press('Control+z');await settled(picture);
      await page.keyboard.press('Control+z');await settled(colored);
      await imageTab.waitFor({state:'hidden'});
      await button.click();await frame.waitFor({state:'detached'});
      assert.equal(await selector.getAttribute('data-engine'),'xe');
    }finally{await host.close();}
  }
  assert.deepEqual(errors,[]);
  console.log('Xe Beta uses Xe resources and keeps recovery separate from Draft.');
}finally{
  await browser?.close();
  server.kill();
}
