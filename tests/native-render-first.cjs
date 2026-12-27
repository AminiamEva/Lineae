// Invoke through native-hybrid-baseline-browser.cjs --app --render-first --lines-and-cells.
// Render the authored project in an independent (no rtex capture) build directory.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {expect}=require('playwright/test');

exports.compare=async function compare(page,source){
  const root=await fs.mkdtemp(join(tmpdir(),'lineae-reference-'));
  try{
    await fs.writeFile(join(root,'main.tex'),source);
    const engine=join(process.env.RTEX_TEXLIVE_BIN,process.platform==='win32'?'lualatex.exe':'lualatex');
    for(let pass=0;pass<2;pass++)execFileSync(engine,
      ['-no-shell-escape','-halt-on-error','-interaction=batchmode','main.tex'],
      {cwd:root,windowsHide:true,timeout:60000});
    const bytes=await fs.readFile(join(root,'main.pdf'));
    const sheets=page.locator('#native-tex-preview [data-pdf-page]');
    const marks=page.locator('.rb-marks');
    if(await page.locator('body').getAttribute('data-show-formatting-marks')!==null){
      console.log('Disabling nonprinting formatting marks');
      await marks.click();
      await expect(page.locator('body')).not.toHaveAttribute('data-show-formatting-marks',/.*/);
    }
    const count=await sheets.count();
    assert.ok(count>0);
    await page.evaluate(async bytes=>{
      const {pdfjs}=await import('/src/typesetting/rtex/pdf.mjs');
      const {api,base}=await pdfjs();
      window.referenceTask=api.getDocument({data:new Uint8Array(bytes),cMapUrl:new URL('cmaps/',base).href,
        cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,
        useSystemFonts:false,isEvalSupported:false,enableXfa:false});
    },[...bytes]);
    try{
      assert.equal(await page.evaluate(async()=>(await window.referenceTask.promise).numPages),count);
      for(let i=0;i<count;i++){
        const sheet=sheets.nth(i);
        await sheet.scrollIntoViewIfNeeded();
        await expect(sheet).toHaveAttribute('data-paint-revision',/^\d+$/);
        // Compare the composited page as well when it fits fully below the ribbon.
        await sheet.evaluate(el=>new Promise(resolve=>{
          el.scrollIntoView({block:'center'});
          requestAnimationFrame(()=>requestAnimationFrame(resolve));
        }));
        const rect=await sheet.locator('canvas').first().boundingBox();
        const shot=await page.screenshot({clip:rect,scale:'device'});
        const diff=await sheet.evaluate(async(el,{index,shot})=>{
          const actual=el.querySelector('canvas');
          const pdf=await window.referenceTask.promise;
          const reference=await pdf.getPage(index+1);
          const unit=reference.getViewport({scale:96/72});
          // The sheet retains fractional CSS dimensions even when the backing pixels are rounded.
          const scale=Math.round(parseFloat(el.style.width)/unit.width*100)/100;
          const viewport=reference.getViewport({scale:scale*96/72});
          const ratio=devicePixelRatio;
          const ref=document.createElement('canvas');
          ref.width=Math.round(viewport.width*ratio);
          ref.height=Math.round(viewport.height*ratio);
          if(ref.width!==actual.width||ref.height!==actual.height)throw Error('Wrong page dimensions');
          const ctx=ref.getContext('2d');
          await reference.render({canvasContext:ctx,viewport,annotationMode:0,
            transform:ratio===1?null:[ratio,0,0,ratio,0,0]}).promise;
          const a=ctx.getImageData(0,0,ref.width,ref.height).data;
          const b=actual.getContext('2d').getImageData(0,0,ref.width,ref.height).data;
          let pixels=0,ink=0;
          for(let j=0;j<a.length;j+=4){
            if(a[j]<255)ink++;
            if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2]||a[j+3]!==b[j+3])pixels++;
          }
          const bitmap=await createImageBitmap(new Blob([new Uint8Array(shot)],{type:'image/png'}));
          if(bitmap.width!==ref.width||bitmap.height!==ref.height)throw Error('Page clipped by WebView');
          ctx.drawImage(bitmap,0,0);
          bitmap.close();
          const screen=ctx.getImageData(0,0,ref.width,ref.height).data;
          let composited=0;
          const sample=[];
          for(let j=0;j<a.length;j+=4)
            if(a[j]!==screen[j]||a[j+1]!==screen[j+1]||a[j+2]!==screen[j+2]||a[j+3]!==screen[j+3]){
              if(sample.length<3)sample.push([j/4%ref.width,Math.floor(j/4/ref.width),screen[j],screen[j+1],screen[j+2]]);
              composited++;
            }
          return {pixels,composited,ink,scale,ratio,sample};
        },{index:i,shot:[...shot]});
        console.log('Document raster vs independent LuaLaTeX',i+1,diff);
        assert.ok(diff.ink>0);
        assert.equal(diff.pixels,0);
        assert.equal(diff.composited,0);
      }
      await sheets.first().evaluate(el=>el.scrollIntoView({block:'start'}));
    }finally{
      await page.evaluate(async()=>{await window.referenceTask.destroy();delete window.referenceTask;});
    }
  }finally{await fs.rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:100});}
};
