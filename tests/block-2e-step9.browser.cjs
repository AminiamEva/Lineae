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

const sentence='The quick brown fox jumps over the lazy dog while the typesetter balances the short lines beside the float. ';
const longParagraph=sentence.repeat(30);
const zeroWidthSource=String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{wrapfig}
\usepackage{graphicx}
\begin{document}
\begin{wrapfigure}[12]{O}[10pt]{0pt}
\includegraphics[width=3cm]{unit.png}
\caption{OUTSIDEZERO}\label{fig:outsidezero}
\end{wrapfigure}
${longParagraph}
\end{document}
`;
const adjacentSource=String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{wrapfig}
\usepackage{graphicx}
\begin{document}
\begin{wrapfigure}[4]{l}{0.22\textwidth}
\rule{2cm}{2cm}
\end{wrapfigure}
\begin{wrapfigure}[4]{r}{0.22\textwidth}
\rule{2cm}{2cm}
\end{wrapfigure}
Short first paragraph. Alpha alpha alpha alpha alpha alpha alpha alpha.

Second paragraph continues beside the same floats. Beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta.

Third paragraph after the bands. Gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma.

\begin{itemize}
\item A list paragraph beside the float. Delta delta delta delta delta delta delta delta.
\item Another item. Epsilon epsilon epsilon epsilon epsilon epsilon epsilon.
\end{itemize}
\end{document}
`;

async function load(page,name,body,token){
  await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(body)});
  await page.waitForFunction(token=>document.querySelector('.ProseMirror')?.textContent.includes(token),token,{timeout:30000});
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex'||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile==='xelatex',null,{timeout:30000});
  await page.waitForFunction(token=>document.querySelector('.ProseMirror')?.textContent.includes(token),token,{timeout:30000});
}
async function insertImages(page,png,count){
  for(let index=0;index<count;index++){
    const figure=page.locator('figure.document-image[data-wrap="true"]').nth(index);
    await figure.waitFor();
    const chooser=page.waitForEvent('filechooser');
    await figure.getByRole('button',{name:/unit\.png/}).click();
    await (await chooser).setFiles({name:'unit.png',mimeType:'image/png',buffer:png});
    await figure.locator('img').waitFor({state:'visible'});
  }
  await page.waitForFunction(()=>document.querySelectorAll('.document-image[data-wrap="true"] img').length>0);
  await page.waitForTimeout(900);
}
function paragraphLines(page,selector){
  return page.evaluate(selector=>{
    const paragraph=document.querySelector(selector);
    const lines=new Map();
    const walk=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
    while(walk.nextNode()){
      const text=walk.currentNode;
      if(text.parentElement.closest('.ProseMirror-widget'))continue;
      for(let index=0;index<text.length;index++){
        const range=document.createRange();
        range.setStart(text,index);range.setEnd(text,index+1);
        const rect=range.getBoundingClientRect();
        if(/\s/.test(text.data[index])||(!rect.width&&!rect.height))continue;
        const key=Math.round(rect.top*10)/10;
        if(!lines.has(key))lines.set(key,{x:rect.left,right:rect.right,y:rect.top});
        lines.get(key).right=Math.max(lines.get(key).right,rect.right);
      }
    }
    return [...lines.values()];
  },selector);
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
    await chooseEngine(page,'xelatex');
    const png=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
      const context=canvas.getContext('2d');context.fillStyle='#336699';context.fillRect(0,0,96,96);
      return canvas.toDataURL().split(',')[1];
    }),'base64');

    await load(page,'zero-width.tex',zeroWidthSource,'OUTSIDEZERO');
    await insertImages(page,png,1);
    const metadata=await page.evaluate(()=>{
      const figure=document.querySelector('.document-image[data-wrap="true"]');
      const paragraph=document.querySelector('.ProseMirror p[data-tex-paragraph]');
      const image=figure.querySelector('img');
      const style=getComputedStyle(figure);
      return {
        kind:figure.dataset.wrapKind,side:figure.dataset.wrapSide,logical:figure.dataset.wrapLogicalSide,
        resolved:figure.dataset.wrapResolvedSide,movable:figure.dataset.wrapMovable,
        width:figure.dataset.wrapWidth,overhang:figure.dataset.wrapOverhang,
        lineCount:Number(figure.dataset.wrapLineCount),
        correction:Number(figure.dataset.wrapVerticalCorrection),
        marginTop:parseFloat(style.marginBlockStart)||0,
        figureWidth:figure.getBoundingClientRect().width,imageWidth:image.getBoundingClientRect().width,
        columnsep:parseFloat(getComputedStyle(figure).marginInlineStart)||0,
        figureLeft:figure.getBoundingClientRect().left,
        overhangPx:10*4/3,
        paragraphWrapped:paragraph?.hasAttribute('data-tex-paragraph'),
      };
    });
    assert.equal(metadata.kind,'wrapfigure');
    assert.equal(metadata.side,'O');
    assert.equal(metadata.logical,'outside');
    assert.equal(metadata.resolved,'right');
    assert.equal(metadata.movable,'true');
    assert.equal(metadata.width,'0pt');
    assert.equal(metadata.overhang,'10pt');
    assert.equal(metadata.lineCount,12);
    assert.ok(metadata.correction>0);
    assert.ok(Math.abs(metadata.correction-metadata.marginTop)<.6,'recorded vertical correction matches the rendered top gap');
    assert.ok(metadata.imageWidth>=100,'a 0pt wrap width keeps the natural 3cm image width');
    const lines=await paragraphLines(page,'.ProseMirror p[data-tex-paragraph]');
    const target=metadata.figureLeft-metadata.columnsep+metadata.overhangPx;
    const narrowed=lines.filter(line=>line.right<=target+1.5).length;
    assert.ok(narrowed>=12,`twelve explicit wrap lines narrow the paragraph: ${narrowed} of ${lines.length}`);

    await page.reload({waitUntil:'networkidle'});
    await page.waitForTimeout(600);
    await chooseEngine(page,'xelatex');
    await load(page,'adjacent.tex',adjacentSource,'Second paragraph');
    await page.waitForFunction(()=>document.querySelectorAll('.document-image[data-wrap="true"]').length===2);
    await page.waitForTimeout(900);
    const adjacent=await page.evaluate(()=>{
      const figures=[...document.querySelectorAll('.document-image[data-wrap="true"]')];
      return {count:figures.length,side:figures.map(figure=>figure.dataset.wrapResolvedSide),
        lineCount:figures.map(figure=>Number(figure.dataset.wrapLineCount)),
        listParagraphs:[...document.querySelectorAll('li p')].map(p=>p.hasAttribute('data-tex-paragraph'))};
    });
    assert.equal(adjacent.count,2);
    assert.deepEqual(adjacent.side,['left','right']);
    assert.deepEqual(adjacent.lineCount,[4,4]);
    assert.ok(adjacent.listParagraphs.length>=2,'list paragraphs remain editable');
    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 9 wrap metadata, zero width, explicit line band, vertical correction and adjacent/list paragraphs');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
