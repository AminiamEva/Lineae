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

const cases=[
  {name:'P252 default outercaption',options:'',figureSide:['right','left'],align:['right','left'],wide:false,margin:false},
  {name:'P1002 innercaption ragged',options:'[innercaption,ragged]',figureSide:['left','right'],ragged:['right','left'],wide:false,margin:false},
  {name:'P1003 margincaption ragged centerbody',options:'[margincaption,ragged,centerbody]',figureSide:['right','left'],ragged:['left','right'],wide:true,margin:true},
  {name:'P1004 outercaption raggedright',options:'[outercaption,raggedright]',figureSide:['right','left'],ragged:['left','left'],wide:false,margin:false},
  {name:'P1005 outercaption wide raggedright',options:'[outercaption,wide,raggedright]',figureSide:['right','left'],ragged:['left','left'],wide:true,margin:false},
];

async function loadDocument(page,source){
  await chooseEngine(page,'xelatex');
  await page.waitForTimeout(300);
  await page.locator('#file').setInputFiles({name:'sidecap.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.waitForTimeout(500);
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex',null,{timeout:30000});
  await page.waitForTimeout(800);
}

async function importFigure(page){
  const button=page.locator('.document-image button').first();
  if(!await button.count())return;
  const chooserPromise=page.waitForEvent('filechooser',{timeout:8000}).catch(()=>null);
  await button.click({force:true}).catch(()=>{});
  const chooser=await chooserPromise;
  if(chooser)await chooser.setFiles({name:'a.png',mimeType:'image/png',buffer:png});
  await page.waitForTimeout(400);
}

const figureSource=(options,star=false)=>`\\documentclass[twoside]{article}
${geometry}\\usepackage{graphicx}
\\usepackage${options}{sidecap}
\\begin{document}
Before.
\\begin{SCfigure${star?'*':''}}[1.2][h]
\\includegraphics[width=3cm]{a.png}
\\caption{侧标题 Fig 中文 English caption that wraps over several words.}\\label{fig:odd}
\\end{SCfigure}
\\clearpage
\\begin{SCfigure${star?'*':''}}[1.2][h]
\\includegraphics[width=3cm]{a.png}
\\caption{Even page 侧标题 caption 中文 English.}\\label{fig:even}
\\end{SCfigure}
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
    for(const entry of cases){
      await loadDocument(page,figureSource(entry.options));
      const count=await page.locator('.document-image').count();
      for(let index=0;index<count;index++)await importFigure(page);
      await page.waitForFunction(()=>{
        const figures=[...document.querySelectorAll('.document-image')];
        return figures.length===2 && figures.every(element=>
          getComputedStyle(element).getPropertyValue('--sidecap-page-parity').trim() &&
          element.dataset.sidecapCaptionWidth);
      },null,{timeout:20000}).catch(()=>{});
      await page.waitForTimeout(500);
      const state=await page.evaluate(()=>[...document.querySelectorAll('.document-image')].map(element=>{
        const caption=element.querySelector('figcaption');
        const style=getComputedStyle(element);
        return {
          side:element.dataset.sidecapSide??null,
          margin:element.dataset.sidecapMargin??null,
          captionWidth:Number(element.dataset.sidecapCaptionWidth??0),
          bodyWidth:Number(element.dataset.sidecapBodyWidth??0),
          display:style.display,
          gap:style.columnGap,
          justify:caption?getComputedStyle(caption).textAlign:null,
          page:element.closest('.document-page')?.dataset.pageCount??null,
          parity:getComputedStyle(element).getPropertyValue('--sidecap-page-parity').trim(),
        };
      }));
      assert.equal(state.length,2,`${entry.name}: two sidecap figures`);
      assert.equal(state[0].side,entry.figureSide[0],`${entry.name}: odd page side`);
      assert.equal(state[1].side,entry.figureSide[1],`${entry.name}: even page side`);
      assert.equal(state[0].margin,String(entry.margin),`${entry.name}: margin flag`);
      assert.equal(state[0].display,'flex',`${entry.name}: one float box`);
      assert.ok(state[0].captionWidth>0,`${entry.name}: caption has width`);
      assert.ok(state[0].bodyWidth>0,`${entry.name}: body has width`);
      if(entry.ragged){
        assert.equal(state[0].justify,entry.ragged[0],`${entry.name}: odd caption justification`);
        assert.equal(state[1].justify,entry.ragged[1],`${entry.name}: even caption justification`);
      }
    }

    // E351 SCtable: caption and table share one float box and keep the table counter.
    const tableSource=`\\documentclass[twoside]{article}
${geometry}\\usepackage{sidecap}
\\begin{document}
\\listoftables
\\begin{SCtable}[1.2][h]
\\centering
\\begin{tabular}{ll}一&二\\\\三&四\\\\\\end{tabular}
\\caption{侧标题 Table 中文 English caption that wraps.}\\label{tab:sc}
\\end{SCtable}
\\end{document}
`;
    await loadDocument(page,tableSource);
    await page.waitForTimeout(900);
    const table=await page.evaluate(()=>{
      const widget=document.querySelector('.table-caption-widget');
      const table=document.querySelector('table[data-float-environment="SCtable"]');
      const wrapper=table?.closest('.tableWrapper');
      const page=document.querySelector('.document-page');
      return {
        widget:widget&&{sidecap:widget.dataset.sidecap,side:widget.dataset.sidecapSide,
          width:Number(widget.dataset.sidecapCaptionWidth??0),float:getComputedStyle(widget).float,
          justify:getComputedStyle(widget).textAlign},
        table:table&&{environment:table.dataset.floatEnvironment,sidecap:table.dataset.sidecap},
        wrapper:wrapper&&{display:getComputedStyle(wrapper).display,width:getComputedStyle(wrapper).width},
        list:Boolean(page?.querySelector('.toc-block[data-toc-list="lot"]')),
      };
    });
    assert.ok(table.widget?.sidecap==='true','SCtable caption is a side caption');
    assert.ok(['left','right'].includes(table.widget.side),'SCtable caption has a side');
    assert.ok(table.widget.width>0,'SCtable caption width is modelled');
    assert.equal(table.table.environment,'SCtable');
    assert.equal(table.table.sidecap,'true');
    assert.equal(table.wrapper.display,'inline-block','table body shares the float line');
    assert.equal(table.list,true,'SCtable keeps the LOT');
    // E785 SCfigure*: the spanning float recomputes its inner/outer side from the
    // final physical page parity published by pagination.
    const starSource=String.raw`\documentclass[twocolumn,twoside]{article}
\usepackage[margin=2.5cm,marginparwidth=3cm]{geometry}
\usepackage{graphicx}
\usepackage{sidecap}
\begin{document}
\clearpage
\begin{SCfigure*}[1.2][t]
\includegraphics[width=3cm]{a.png}
\caption{跨栏 SCfigure* 中文 English caption.}\label{fig:star}
\end{SCfigure*}
\end{document}
`;
    await loadDocument(page,starSource);
    await importFigure(page);
    await page.waitForFunction(()=>{
      const figure=document.querySelector('.document-image[data-float-environment="SCfigure*"]');
      return figure&&getComputedStyle(figure).getPropertyValue('--sidecap-page-parity').trim();
    },null,{timeout:20000}).catch(()=>{});
    await page.waitForTimeout(400);
    const star=await page.evaluate(()=>{
      const figure=document.querySelector('.document-image[data-float-environment="SCfigure*"]');
      if(!figure)return null;
      return {environment:figure.dataset.floatEnvironment,
        parity:getComputedStyle(figure).getPropertyValue('--sidecap-page-parity').trim(),
        side:figure.dataset.sidecapSide,
        captionWidth:Number(figure.dataset.sidecapCaptionWidth??0)};
    });
    assert.equal(star?.environment,'SCfigure*','SCfigure* keeps the spanning environment');
    assert.equal(star.parity,'even','SCfigure* uses the final even page parity');
    assert.equal(star.side,'left','SCfigure* outercaption is left on the even page');
    assert.ok(star.captionWidth>0,'SCfigure* caption width is modelled');

    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 11 sidecap figure/table, odd/even, ragged and margin defaults');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
