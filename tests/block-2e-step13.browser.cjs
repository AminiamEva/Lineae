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

const source=`\\documentclass{article}
\\usepackage{float}
\\newfloat{tablehere}{H}{lof}
\\usepackage{adjustbox}
\\newenvironment{maxwidth}{\\begin{center}\\begin{adjustbox}{max width=\\textwidth}}{\\end{adjustbox}\\end{center}}
\\newenvironment{efig}{\\begin{center}\\begin{minipage}{0.8\\textwidth}}{\\end{minipage}\\end{center}}
\\begin{document}
Before.
\\begin{tablehere}
\\centering
\\begin{tabular}{ll}
A & B \\\\
中文 & English \\\\
\\end{tabular}
\\caption{THCAP 中文 English}\\label{tab:th}
\\end{tablehere}
\\begin{maxwidth}
\\begin{tableau}{}
MWMARK 中文 English
\\end{tableau}
\\end{maxwidth}
\\begin{efig}
% custom body comment
RAWEFIG 中文 English
\\end{efig}
After.
\\end{document}
`;

async function loadDocument(page,text){
  await chooseEngine(page,'xelatex');
  await page.waitForTimeout(300);
  await page.locator('#file').setInputFiles({name:'custom-environments.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
  await page.waitForTimeout(500);
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex',null,{timeout:30000});
  await page.waitForTimeout(1000);
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1600,height:1100},locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await page.waitForTimeout(600);

    await loadDocument(page,source);
    await page.waitForFunction(()=>document.querySelector('table[data-float-type="tablehere"]'),null,{timeout:20000}).catch(()=>{});

    const state=await page.evaluate(()=>{
      const table=document.querySelector('table[data-float-type="tablehere"]');
      const maxwidth=document.querySelector('[data-latex-environment="maxwidth"]');
      const raws=[...document.querySelectorAll('pre[data-raw]')].map(element=>{
        try{return JSON.parse(element.dataset.rawSource??'""');}catch{return element.textContent??'';}
      });
      return {
        table:table?{
          floatType:table.dataset.floatType,
          floatEnvironment:table.dataset.floatEnvironment,
          caption:table.closest('.tableWrapper')?.parentElement?.querySelector('.table-caption-widget')?.textContent??'',
          text:table.textContent??'',
        }:null,
        maxwidth:maxwidth?{
          environment:maxwidth.dataset.latexEnvironment,
          text:maxwidth.textContent??'',
          hasRawInner:Boolean(maxwidth.querySelector('pre[data-raw]')),
        }:null,
        efig:raws.filter(raw=>raw.includes('\\begin{efig}')),
      };
    });

    assert.ok(state.table,`tablehere renders: ${errors.join('; ')}`);
    assert.equal(state.table.floatType,'tablehere');
    assert.equal(state.table.floatEnvironment,'tablehere');
    assert.match(state.table.text,/中文/);
    assert.match(state.table.caption,/THCAP 中文 English/);

    assert.ok(state.maxwidth,'maxwidth keeps its recognizable outer scope');
    assert.equal(state.maxwidth.environment,'maxwidth');
    assert.match(state.maxwidth.text,/MWMARK 中文 English/);
    assert.equal(state.maxwidth.hasRawInner,true,'the maxwidth body stays opaque');

    assert.equal(state.efig.length,1,'efig stays one complete Raw block');
    assert.match(state.efig[0],/\\begin\{efig\}/);
    assert.match(state.efig[0],/% custom body comment/);
    assert.match(state.efig[0],/RAWEFIG 中文 English/);
    assert.match(state.efig[0],/\\end\{efig\}/);

    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 13 tablehere, maxwidth and Raw custom environments');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
