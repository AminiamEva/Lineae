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
    await page.locator('.ProseMirror[data-paragraph-profile]').first().waitFor({state:'attached'});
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
    async function pickPortrait(){
      await revealToolbar(page);await page.locator('[data-group=insert]').click();
      const chooser=page.waitForEvent('filechooser');
      await page.locator('button[data-source-action=figure]').click();
      await (await chooser).setFiles({name:'portrait.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    }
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
        await pickPortrait();
      }else{
        await page.evaluate(({method,png})=>{
          const el=document.querySelector('.ProseMirror'),data=new DataTransfer();
          data.items.add(new File([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],`${method}.png`,{type:'image/png'}));
          el.dispatchEvent(method==='paste'?new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}):
            new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data,clientX:-100,clientY:-100}));
        },{method,png});
      }
      await page.locator('.document-image[data-resource-state=ready]').waitFor();
      assert.equal(await editor.evaluate(el=>{
        const {empty,$from}=el.editor.state.selection;
        return empty && $from.parent.type.name==='paragraph' && !$from.parentOffset &&
          $from.node(-1).maybeChild($from.index(-1)-1)?.type.name==='documentImage';
      }),true,method+' leaves the cursor after the image');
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
      assert.equal(geometry.pages,'1',method+' fits the portrait below the existing list');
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
    // Do not reselect the image or click the paper before the next keystroke.
    for(const action of ['blank','middle','inline','display','code','bottom']){
      const body=action==='blank'?'':action==='middle'?'LeftRight':
        action==='bottom'?'Line.\n\n'.repeat(34)+'End.':'One.\n\nTwo.\n\nThree.';
      const text=['\\documentclass{article}','% keep','\\begin{document}',body,'\\end{document}% end',''].join('\n');
      await page.locator('input#file').setInputFiles({name:'after.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
      await page.waitForFunction(body=>document.querySelector('.ProseMirror').editor.state.doc.textContent===body,
        body.replaceAll('\n',''));
      await editor.evaluate((el,pos)=>el.editor.commands.focus(pos),action==='middle'?5:'end');
      await pickPortrait();
      await page.locator('.document-image[data-resource-state=ready]').waitFor();
      await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
      if(action==='inline'||action==='display'){
        if(action==='inline'){
          await page.keyboard.insertText('正文');
          await page.keyboard.press('Enter');
        }
        await page.keyboard.press(action==='inline'?'ControlOrMeta+Shift+f':'ControlOrMeta+f');
        await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
        await page.keyboard.type('x');
        await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('x'));
        if(action==='inline')await page.keyboard.type('$');
        else await page.keyboard.press('ArrowRight');
        await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
        await page.keyboard.type('tail');
      }else if(action==='code'){
        await page.locator('[data-group=insert]').click();
        await page.getByRole('button',{name:'Code block',exact:true}).click();
        await page.locator('.editor-dialog input').fill('Python');
        await page.locator('.editor-dialog button[type=submit]').click();
        await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
        await page.keyboard.type('pass');
        assert.equal(await editor.locator('pre code').textContent(),'pass');
      }else{
        await page.keyboard.insertText('续写');
        if(action==='blank'){
          await page.keyboard.press('ControlOrMeta+z');
          assert.equal(await editor.locator('.document-image').count(),1,'typing undoes separately from insertion');
          assert.equal(await editor.locator('p').textContent(),'');
          await page.keyboard.press('ControlOrMeta+Shift+z');
        }
      }
      assert.equal(await editor.locator('.document-image').count(),1,action+' preserves the image');
      const geometry=await editor.evaluate(el=>{
        const frame=el.querySelector('.document-image-frame').getBoundingClientRect();
        const sheet=el.closest('.document-page').querySelector('.document-sheet').getBoundingClientRect();
        return {first:frame.top>=sheet.top&&frame.bottom<=sheet.bottom,height:frame.height};
      });
      assert.equal(geometry.first,action!=='bottom',action+' image placement');
      if(action==='bottom')assert.ok(geometry.height>600,'avoid a thumbnail at the foot of the sheet');
      await page.locator('[data-source-mode=source]').click();
      const source=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      assert.equal(source.match(/\\usepackage\{graphicx\}/g)?.length,1);
      assert.ok(source.includes('% keep')&&source.includes('\\end{document}% end'));
      assert.equal(source.match(/\\includegraphics/g)?.length,1);
      const [prefix,suffix]=source.split('{portrait.png}');
      assert.ok(suffix,action+' stores the original asset path');
      if(action==='middle')assert.ok(prefix.includes('Left')&&suffix.includes('续写Right'));
      else if(action==='display')assert.match(suffix,/\\\[\s*x\s*\\\]\s+tail/);
      else if(action==='inline')assert.match(suffix,/正文[^]*\$[^$]*x\$tail/);
      else if(action==='code')assert.match(suffix,/\\begin\{lstlisting\}\[language=Python\]\s+pass\s+\\end\{lstlisting\}/);
      else assert.ok(suffix.includes('续写'));
      if(action==='display'||action==='code')await writeFile('test-results/image-import/'+action+'.tex',source);
      // Reset history and asset names between independent imports.
      await page.reload({waitUntil:'networkidle'});
    }
    console.log('PASS editing text, inline/display math and code immediately after insertion');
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
