const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');

const root=resolve('apps/web');
const server=createServer(async(request,response)=>{
  const path=resolve(root,'.'+new URL(request.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return response.writeHead(403).end();
  try{
    response.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript',
      '.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png'}[extname(path)]??'application/octet-stream');
    response.end(await readFile(path));
  }catch{response.writeHead(404).end();}
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X5sAAAAASUVORK5CYII=','base64');
const geometry='\\usepackage[margin=2.5cm,marginparwidth=3cm,marginparsep=10pt,includemp]{geometry}\n';

async function loadDocument(page,source){
  await chooseEngine(page,'xelatex');
  await page.waitForTimeout(300);
  await page.locator('#file').setInputFiles({name:'floatrow.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.waitForTimeout(500);
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex',null,{timeout:30000});
  await page.waitForTimeout(800);
}

async function importMissingImages(page){
  const count=await page.locator('.document-image').count();
  const names=['a.png','b.png','a.png','b.png'];
  for(let index=0;index<count;index++){
    const button=page.locator('.document-image').nth(index).locator('button').first();
    if(!await button.count())continue;
    const chooserPromise=page.waitForEvent('filechooser',{timeout:8000}).catch(()=>null);
    await button.click({force:true}).catch(()=>{});
    const chooser=await chooserPromise;
    if(chooser)await chooser.setFiles({name:names[index]??'a.png',mimeType:'image/png',buffer:png});
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(600);
}

const floatrowSource=`\\documentclass[twoside]{article}
${geometry}\\usepackage{graphicx}
\\usepackage[font=small,captionskip=5pt,footskip=.5\\skip\\footins,footnoterule=fullsize,floatrowsep=qquad,capbesidesep=quad,capbesideposition=inside,facing=yes,floatHaslist=yes,doublefloataswide=yes]{floatrow}
\\begin{document}
Before.
\\begin{figure}[h]
\\begin{floatrow}[2]
\\ffigbox[0.45\\textwidth]{\\caption{Left 中文 English}\\label{fr:a}}{\\includegraphics[width=3cm]{a.png}}
\\ffigbox[0.45\\textwidth]{\\caption{Right English}\\label{fr:b}}{\\includegraphics[width=3cm]{b.png}}
\\end{floatrow}
\\end{figure}
\\end{document}
`;

const subfloatSource=`\\documentclass[twoside]{article}
${geometry}\\usepackage{graphicx}
\\usepackage{subfig}
\\usepackage[capbesideposition=inside,facing=yes]{floatrow}
\\begin{document}
\\begin{figure}[h]
\\begin{subfloatrow}[2]
\\subfloat[One 中文]{\\includegraphics[width=2cm]{a.png}\\label{fr:a}}
\\subfloat[Two English]{\\includegraphics[width=2cm]{b.png}\\label{fr:b}}
\\end{subfloatrow}
\\caption{Group 中文 English}\\label{fr:group}
\\end{figure}
\\end{document}
`;

const besideSource=`\\documentclass[twoside]{article}
${geometry}\\usepackage{graphicx}
\\usepackage[capbesideposition=inside,facing=yes,capbesidesep=quad,capbesideframe=yes]{floatrow}
\\begin{document}
\\begin{figure}[h]
\\begin{captionbeside}[Short]{Side odd 中文 English caption that wraps across the side box\\label{fr:a}}[l]
\\centering
\\includegraphics[width=3cm]{a.png}
\\end{captionbeside}
\\end{figure}
\\clearpage
\\begin{figure}[h]
\\begin{captionbeside}[Short]{Side even English caption that wraps across the side box\\label{fr:b}}[l]
\\centering
\\includegraphics[width=3cm]{b.png}
\\end{captionbeside}
\\end{figure}
\\end{document}
`;

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1600,height:1100},locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await page.waitForTimeout(600);

    await loadDocument(page,floatrowSource);
    await importMissingImages(page);
    await page.waitForFunction(()=>{
      const row=document.querySelector('.document-subfigures[data-float-row="true"]');
      return row&&row.querySelectorAll('.document-image').length===2;
    },null,{timeout:20000}).catch(()=>{});
    const row=await page.evaluate(()=>{
      const host=document.querySelector('.document-subfigures[data-float-row="true"]');
      const row=host?.querySelector('.subfigures-row');
      if(!host||!row)return null;
      const images=[...host.querySelectorAll('.document-image')];
      return {
        environment:host.dataset.floatRowEnvironment,
        columns:host.dataset.floatRowColumns,
        independent:host.dataset.floatRowIndependent,
        gap:Number.parseFloat(getComputedStyle(row).columnGap)||0,
        captions:images.map(image=>image.querySelector('figcaption')?.textContent?.trim()??''),
        imageCount:images.length,
        childIndependent:images.map(image=>image.dataset.floatRowIndependent),
        childSubfigure:images.map(image=>image.dataset.subfigure),
      };
    });
    assert.ok(row,`floatrow host renders: ${errors.join('; ')}`);
    assert.equal(row.imageCount,2,'floatrow row has two objects');
    assert.equal(row.environment,'floatrow');
    assert.equal(row.columns,'2');
    assert.equal(row.independent,'true');
    assert.equal(row.childIndependent[0],'true');
    assert.equal(row.childSubfigure[0],'false','independent rows do not become subfigures');
    assert.ok(row.gap>=10,`qquad row separator is visible (${row.gap}px)`);
    assert.match(row.captions.join(' '),/Left 中文 English/);
    assert.match(row.captions.join(' '),/Right English/);

    await loadDocument(page,subfloatSource);
    await importMissingImages(page);
    await page.waitForFunction(()=>{
      const row=document.querySelector('.document-subfigures[data-subfloat-row="true"]');
      return row&&row.querySelectorAll('.document-image').length===2;
    },null,{timeout:20000}).catch(()=>{});
    const sub=await page.evaluate(()=>{
      const host=document.querySelector('.document-subfigures[data-subfloat-row="true"]');
      if(!host)return null;
      const images=[...host.querySelectorAll('.document-image')];
      return {
        environment:host.dataset.floatRowEnvironment,
        independent:host.dataset.floatRowIndependent,
        children:images.map(image=>({subfigure:image.dataset.subfigure,
          number:image.dataset.subfigureNumber??null})),
      };
    });
    assert.ok(sub,'subfloatrow host renders');
    assert.equal(sub.environment,'subfloatrow');
    assert.equal(sub.independent,'false');
    assert.deepEqual(sub.children.map(child=>child.subfigure),['true','true']);
    assert.deepEqual(sub.children.map(child=>child.number),['a','b']);

    await loadDocument(page,besideSource);
    await importMissingImages(page);
    await page.waitForFunction(()=>{
      const images=[...document.querySelectorAll('.document-image[data-sidecap-provider="floatrow"]')];
      return images.length===2&&images.every(image=>
        getComputedStyle(image).getPropertyValue('--sidecap-page-parity').trim()&&
        image.dataset.sidecapCaptionWidth);
    },null,{timeout:20000}).catch(()=>{});
    await page.waitForTimeout(500);
    const beside=await page.evaluate(()=>[...document.querySelectorAll('.document-image[data-sidecap-provider="floatrow"]')].map(image=>({
      provider:image.dataset.sidecapProvider,
      side:image.dataset.sidecapSide,
      frame:image.dataset.sidecapFrame,
      width:Number(image.dataset.sidecapCaptionWidth??0),
      parity:getComputedStyle(image).getPropertyValue('--sidecap-page-parity').trim(),
      caption:image.querySelector('figcaption')?.textContent??'',
    })));
    assert.equal(beside.length,2,`captionbeside figures render: ${errors.join('; ')}`);
    assert.equal(beside[0].provider,'floatrow');
    for(const image of beside)
      assert.equal(image.side,image.parity==='odd'?'left':'right',
        `inside caption follows the ${image.parity} page`);
    assert.notEqual(beside[0].parity,beside[1].parity,'the two floats land on opposite parities');
    assert.equal(beside[0].frame,'true','capbesideframe is published');
    assert.ok(beside[0].width>0&&beside[1].width>0,'side captions have a modelled width');

    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 12 floatrow rows, subfloatrow refs and beside captions');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
