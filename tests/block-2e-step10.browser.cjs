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

const source=String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{rotating}
\usepackage{pdflscape}
\begin{document}
Before the rotated material.
\begin{sideways}\fbox{ROTATEDCHECK}\end{sideways}
\begin{sidewaystable}[tbp]
\centering
\begin{tabular}{ll}A&B\\C&D\\\end{tabular}
\caption{SIDEWAYSTABLECHECK}\label{tab:sideways}
\end{sidewaystable}
\begin{landscape}
Landscape content LANDSCAPECHECK.
\end{landscape}
After the rotated material.
\end{document}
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
    await chooseEngine(page,'xelatex');
    await page.locator('#file').setInputFiles({name:'rotation.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('LANDSCAPECHECK'),null,{timeout:30000});
    await chooseEngine(page,'xelatex');
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex',null,{timeout:30000});
    await page.waitForTimeout(1200);
    const state=await page.evaluate(()=>{
      const rotation=document.querySelector('.ProseMirror blockquote[data-latex-environment="sideways"]');
      const landscape=document.querySelector('.ProseMirror blockquote[data-latex-environment="landscape"]');
      const table=document.querySelector('.ProseMirror table[data-float-environment="sidewaystable"]');
      const sheets=[...document.querySelectorAll('.document-sheet')];
      return {
        rotation:rotation&&{enabled:rotation.dataset.boxRotation,angle:rotation.dataset.rotationAngle,
          origin:rotation.dataset.rotationOrigin??null,noSpace:rotation.dataset.rotationNoSpace??null},
        landscape:landscape&&{enabled:landscape.dataset.landscape,provider:landscape.dataset.landscapeProvider,
          angle:landscape.dataset.landscapeAngle,pageRotate:landscape.dataset.landscapePageRotate},
        table:table&&{environment:table.dataset.floatEnvironment,sideways:table.dataset.sideways,
          counter:table.dataset.floatType??null},
        pageCount:Number(document.querySelector('.document-page')?.dataset.pageCount??0),
        orientations:sheets.map(sheet=>[sheet.dataset.pageOrientation,sheet.dataset.pageRotate??null]),
        figureSource:rotation?.getAttribute('data-environment-source')??null,
      };
    });
    assert.deepEqual(state.rotation,{enabled:'true',angle:'90',origin:null,noSpace:null});
    assert.deepEqual(state.landscape,{enabled:'true',provider:'pdflscape',angle:'90',pageRotate:'90'});
    assert.equal(state.table.environment,'sidewaystable');
    assert.equal(state.table.sideways,'true');
    assert.equal(state.table.counter,null);
    assert.ok(state.pageCount>=2,'the landscape page range adds sheets');
    assert.ok(state.orientations.some(([orientation,rotate])=>orientation==='landscape'&&rotate==='90'),
      'pdflscape marks the pagination sheet with /Rotate 90');
    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 10 box rotation, sideways table, landscape provider and page rotation');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
