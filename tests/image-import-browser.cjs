const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const {mkdir,writeFile}=require('node:fs/promises');
const server=createXeReferenceServer();

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1100},locale:'en-US'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await page.locator('input[type=file]').setInputFiles({name:'import.tex',mimeType:'text/plain',buffer:Buffer.from(String.raw`\documentclass{article}
\begin{document}
\begin{enumerate}
\item 23
\item 3
\item 4
\item 5
\end{enumerate}

\end{document}`)});
    await page.locator('.ProseMirror li').first().waitFor();
    const png=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=1170;canvas.height=2532;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#5676a0';ctx.fillRect(0,0,1170,2532);
      ctx.fillStyle='#d7a76b';ctx.fillRect(100,100,970,2332);
      return canvas.toDataURL().split(',')[1];
    });
    const editor=page.locator('.ProseMirror');
    for(const method of ['picker','paste','drop']){
      await editor.evaluate(el=>el.editor.commands.focus('end'));
      await page.evaluate(()=>{
        window.imageHeights=[];
        const sample=()=>{
          const frame=document.querySelector('.document-image[data-resource-state=ready] .document-image-frame');
          if(frame)imageHeights.push(frame.getBoundingClientRect().height);
          window.imageSampleFrame=requestAnimationFrame(sample);
        };sample();
      });
      if(method==='picker'){
        await revealToolbar(page);await page.locator('[data-group=insert]').click();
        const chooser=page.waitForEvent('filechooser');
        await page.locator('button[data-source-action=figure]').click();
        await (await chooser).setFiles({name:'portrait.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
      }else{
        await page.evaluate(({method,png})=>{
          const el=document.querySelector('.ProseMirror'),data=new DataTransfer();
          data.items.add(new File([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],`${method}.png`,{type:'image/png'}));
          el.dispatchEvent(method==='paste'?new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}):
            new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data,clientX:-100,clientY:-100}));
        },{method,png});
      }
      await page.locator('.document-image[data-resource-state=ready]').waitFor();
      await editor.evaluate(el=>{el.editor.state.doc.descendants((node,pos)=>{if(node.type.name==='documentImage')el.editor.commands.setNodeSelection(pos);});});
      await page.waitForTimeout(350);
      const geometry=await page.locator('.document-image').evaluate(el=>{
        const frame=el.querySelector('.document-image-frame'),img=el.querySelector('img');
        const paper=el.closest('.document-page'),sheet=paper.querySelector('.document-sheet');
        const style=getComputedStyle(paper),rect=frame.getBoundingClientRect();
        return {height:rect.height,width:rect.width,imageWidth:img.getBoundingClientRect().width,
          bodyHeight:sheet.getBoundingClientRect().height-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom),
          fitsOneSheet:[...paper.querySelectorAll('.document-sheet')].some(sheet=>{
            const bounds=sheet.getBoundingClientRect();
            return rect.top>=bounds.top+parseFloat(style.paddingTop)-1&&rect.bottom<=bounds.bottom-parseFloat(style.paddingBottom)+1;
          }),
          outerOutline:getComputedStyle(el).outlineStyle,frameOutline:getComputedStyle(frame).outlineStyle,
          pages:paper.dataset.pageCount,attrs:el.closest('.ProseMirror').editor.state.selection.node.attrs};
      });
      console.log(method,JSON.stringify({...geometry,attrs:{width:geometry.attrs.width}}));
      assert.ok(geometry.height<geometry.bodyHeight,'new portrait fits within one page body');
      assert.ok(geometry.fitsOneSheet,'whole image stays inside a single sheet, outside the page gap');
      const visibleHeights=await page.evaluate(()=>{cancelAnimationFrame(window.imageSampleFrame);return imageHeights;});
      assert.ok(visibleHeights.length>0&&visibleHeights.every(height=>height<geometry.bodyHeight),'first visible frames never show the full-size portrait');
      assert.ok(Math.abs(geometry.width-geometry.imageWidth)<1,'frame matches image pixels');
      assert.equal(geometry.outerOutline,'none','selection does not outline the full text column');
      assert.equal(geometry.frameOutline,'solid','selection outlines the image frame');
      const selectionWidths=await page.locator('.document-selection [data-selection-object]').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
      assert.ok(selectionWidths.length>0&&selectionWidths.every(width=>Math.abs(width-geometry.width)<1),'selection fill matches the image, not the text column');
      assert.ok(geometry.attrs.width,'fitted width is part of the document source');
      const attrs=geometry.attrs;
      const {serializeImage,parseImageBlock}=await import('../apps/web/latex/images.mjs');
      const source=serializeImage(attrs);
      assert.equal(parseImageBlock(source).attrs.width,attrs.width,'fitted size survives TeX round-trip');
      if(method==='picker'){
        await mkdir('test-results/image-import',{recursive:true});
        await writeFile('test-results/image-import/portrait.png',Buffer.from(png,'base64'));
        await writeFile('test-results/image-import/fitted.tex',String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\setbox0=\hbox{`+source.trim()+String.raw`}
\typeout{FITTED-WIDTH=\the\wd0}
\typeout{FITTED-HEIGHT=\the\ht0}
\box0
\end{document}`);
        await page.locator('.document-image').scrollIntoViewIfNeeded();
        await page.screenshot({path:'test-results/image-import/portrait-selected.png'});
      }
      assert.equal(await editor.evaluate(el=>el.editor.commands.undo()),true);
      await page.locator('.document-image').waitFor({state:'detached'});
      assert.equal(await editor.evaluate(el=>el.editor.commands.redo()),true);
      await page.locator('.document-image[data-resource-state=ready]').waitFor();
      assert.deepEqual(await editor.evaluate(el=>{let attrs;el.editor.state.doc.descendants(node=>{if(node.type.name==='documentImage')attrs=node.attrs;});return attrs;}),attrs);
      if(method==='drop'){
        await editor.evaluate(el=>{
          el.editor.state.doc.descendants((node,pos)=>{if(node.type.name==='documentImage')el.editor.commands.setNodeSelection(pos);});
          el.editor.commands.updateAttributes('documentImage',{width:'0.23\\textwidth'});
        });
        await page.waitForFunction(()=>document.querySelector('.document-image-frame').getBoundingClientRect().width<150);
        assert.equal(await page.locator('.document-image').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
        assert.equal(await page.locator('.document-image-frame').evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
        await page.locator('.document-status input[type=range]').evaluate(el=>{el.value=123;el.dispatchEvent(new Event('input',{bubbles:true}));});
        await page.waitForFunction(()=>{
          const frame=document.querySelector('.document-image-frame').getBoundingClientRect();
          const selected=document.querySelector('.document-selection [data-selection-object]')?.getBoundingClientRect();
          return selected&&Math.abs(frame.width-selected.width)<1;
        });
        await page.locator('.document-image').scrollIntoViewIfNeeded();
        await page.screenshot({path:'test-results/image-import/resized-123-percent.png'});
      }
      await editor.evaluate(el=>el.editor.commands.undo());
    }
    // The native source-editing path must serialize the same fit before it
    // sends the new source/assets to the TeX bridge (geometry is tested above).
    const native=await browser.newPage({viewport:{width:1440,height:1100},locale:'en-US'});
    native.on('pageerror',error=>errors.push(error.message));
    await native.addInitScript(require('./native-math/mock-bridge.cjs'));
    await native.goto(`http://127.0.0.1:${server.address().port}/?native-only-acceptance=1`,{waitUntil:'networkidle'});
    const original='\\documentclass{article}\n\\begin{document}\nNative document.\n\\end{document}\n';
    await native.locator('input#file').setInputFiles({name:'native.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    await native.locator('#native-tex-toggle').click();
    const panel=native.locator('#native-tex-preview');
    const canvas=panel.locator('[data-native-page="1"] canvas');
    await canvas.waitFor();
    await native.locator('#native-tex-target').click();
    await panel.getByText('Click text on the native page',{exact:false}).waitFor();
    await native.locator('#native-tex-edit').click();
    const scale=Number(await native.locator('#native-tex-zoom').inputValue())/100*(96/72)/65781.76;
    await canvas.click({position:{x:6550000*scale,y:9250000*scale}});
    await revealToolbar(native);await native.locator('[data-group=insert]').click();
    const nativeChooser=native.waitForEvent('filechooser');
    await native.locator('button[data-source-action=figure]').click();
    await (await nativeChooser).setFiles({name:'native-portrait.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await native.waitForFunction(()=>/\\includegraphics\[width=[\d.]+cm\]\{native-portrait.png\}/.test(nativeProbe.source));
    const nativeSource=await native.evaluate(()=>nativeProbe.source);
    assert.ok(nativeSource.includes('Native document.'),'native insertion retains surrounding source');
    const modifier=process.platform==='darwin'?'Meta':'Control';
    await native.keyboard.press(modifier+'+z');
    await native.waitForFunction(original=>nativeProbe.source===original,original);
    await native.keyboard.press(modifier+'+Shift+z');
    await native.waitForFunction(source=>nativeProbe.source===source,nativeSource);
    console.log('PASS native image import source and undo/redo');
    assert.deepEqual(errors,[]);
    console.log('PASS fitted image import, selection frame, undo/redo for picker, paste and drop');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
