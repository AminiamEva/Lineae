const {openXeReference}=require('./xe-reference-page.cjs');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!path.startsWith(root+sep))return res.writeHead(403).end();
 try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.otf':'font/otf','.woff2':'font/woff2'}[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}
});
const Bk=String.fromCharCode(92);
// Same paragraphs compiled by tests/tex-reference/paragraph-context.py.
const STYLED="Please examine how bold "+Bk+"textbf{words stay aligned} and italic "+Bk+"textit{shapes keep their width} plus monospaced "+Bk+"texttt{inline code samples} remain faithful to the class line width. A second sentence adds enough ordinary text to force a third and a fourth line, so the current paragraph is measured without any horizontal indentation at its start.";
const INDENTED="The following paragraph keeps the class parindent at its opening line and adds enough ordinary text to wrap onto two more lines. Its baseline grid continues the same rhythm established above, and the closing sentence leaves a short final line for comparison.";
const FOLLOWING="A short third paragraph closes the sample.";
// Baseline is measured with the font ascent, not the glyph top: mono and roman
// faces have different ascents but must share one class baseline.
const measure=()=>{
 const canvas=document.createElement('canvas').getContext('2d'),ascents=new Map();
 const baselineOf=element=>{
  const cs=getComputedStyle(element),font=[cs.fontStyle,cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
  if(!ascents.has(font)){canvas.font=font;ascents.set(font,canvas.measureText('x').fontBoundingBoxAscent||0);}
  return ascents.get(font);
 };
 const measureNode=node=>{
  const lines=[];let current=null;const lineHeight=parseFloat(getComputedStyle(node).lineHeight)||16;
  const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){
   const text=walk.currentNode;if(text.parentElement.closest('.math-drag-handle,[data-drag-handle]'))continue;
   for(let index=0;index<text.length;index++){
    if(/\s/.test(text.data[index])){if(current)current.text+=text.data[index];continue;}
    const range=document.createRange();range.setStart(text,index);range.setEnd(text,index+1);const r=range.getBoundingClientRect();if(!r.width&&!r.height)continue;
    const baseline=r.top+baselineOf(text.parentElement);
    if(!current||Math.abs(baseline-current.firstBaseline)>lineHeight*.45){current={text:'',x:r.left,right:r.right,top:r.top,firstBaseline:baseline,baselines:[]};lines.push(current);}
    current.text+=text.data[index];current.x=Math.min(current.x,r.left);current.right=Math.max(current.right,r.right);current.baselines.push(baseline);
   }
  }
  for(const hyphen of node.querySelectorAll('.tex-discretionary-hyphen')){const r=hyphen.getBoundingClientRect();const match=lines.reduce((best,line)=>Math.abs(line.top-r.top)<Math.abs(best.top-r.top)?line:best,lines[0]);match.text+='-';match.right=Math.max(match.right,r.right);}
  const rect=node.getBoundingClientRect();
  return {left:rect.left,top:rect.top,height:rect.height,width:node.clientWidth,lines:lines.map(line=>({text:line.text.trim().replace(/\s+/g,' '),x:line.x,right:line.right,baseline:line.baselines.sort((a,b)=>a-b)[Math.floor(line.baselines.length/2)]}))};
 };
 return [...document.querySelectorAll('.ProseMirror > p')].map(measureNode);
};
function assertStable(before,after,label){
 assert.deepEqual(after.lines.map(line=>line.text),before.lines.map(line=>line.text),label+' keeps line endings');
 for(let i=0;i<before.lines.length;i++)assert.ok(Math.abs((after.lines[i].right-after.lines[i].x)-(before.lines[i].right-before.lines[i].x))<.5,label+' keeps line '+i+' width');
 for(let i=1;i<before.lines.length;i++)assert.ok(Math.abs((after.lines[i].baseline-after.lines[0].baseline)-(before.lines[i].baseline-before.lines[0].baseline))<.5,label+' keeps line '+i+' baseline');
 assert.ok(Math.abs(after.height-before.height)<.5,label+' keeps paragraph height');
}
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const executablePath=process.env.LINEAE_CHROMIUM_EXECUTABLE;
 const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await openXeReference(page,'http://127.0.0.1:'+server.address().port);
  const fixture=JSON.parse(await readFile('tests/fixtures/paragraph-context/xelatex.json','utf8'));
  for(const [key,entry] of Object.entries(fixture.cases)){
   const source=Bk+'documentclass'+(entry.options?'['+entry.options+']':'')+'{'+entry.class+'}\n'+Bk+'begin{document}\n'+Bk+'noindent '+STYLED+'\n\n'+INDENTED+'\n\n'+FOLLOWING+'\n'+Bk+'end{document}\n';
   await page.locator('[data-source-mode=source]').click();
   const code=page.locator('.cm-content');await code.click();await page.keyboard.press('Control+a');await page.keyboard.insertText(source);
   await page.locator('[data-source-mode=body]').click();
   await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
   const evidence=await page.evaluate(measure);
   // Only 10pt/12pt Latin Modern webfonts ship; 8pt classes scale the 10pt
   // faces, so their glyph advances and breaks differ from cmr8. The class
   // line grid (baselines, indent, height) is still asserted for them.
   const advances=/8pt/.test(key)?false:true;
   const globalLeft=Math.min(...entry.paragraphs.flatMap(paragraph=>paragraph.rows.map(row=>row.left)));
   assert.equal(evidence.length,entry.paragraphs.length,key+' paragraph count');
   for(let p=0;p<entry.paragraphs.length;p++){
    const got=evidence[p],rows=entry.paragraphs[p].rows;
    if(advances)assert.equal(got.lines.length,rows.length,key+' p'+p+' line count');
    else assert.ok(Math.abs(got.lines.length-rows.length)<=1,key+' p'+p+' line count differs by font scaling');
    if(advances)for(let i=0;i<rows.length;i++){
     assert.equal(got.lines[i].text,rows[i].text.trim().replace(/\s+/g,' '),key+' p'+p+' line '+i+' text');
     // PDF text bboxes and DOM glyph boxes both exclude side bearings.
     assert.ok(Math.abs(got.lines[i].right-got.lines[i].x-(rows[i].right-rows[i].left)*4/3)<2,key+' p'+p+' line '+i+' width');
    }
    for(let i=1;i<rows.length&&i<got.lines.length;i++)assert.ok(Math.abs(got.lines[i].baseline-got.lines[i-1].baseline-(rows[i].baseline-rows[i-1].baseline)*4/3)<1,key+' p'+p+' baseline '+i);
    const indent=got.lines[0].x-got.left,expectedIndent=(rows[0].left-globalLeft)*4/3;
    assert.ok(Math.abs(indent-expectedIndent)<1.5,key+' p'+p+' first-line indent '+indent+' vs '+expectedIndent);
    const expectedHeight=rows.length*entry.params.baselineskip*4/3;
    assert.ok(Math.abs(got.height-expectedHeight)<1,key+' p'+p+' height '+got.height+' vs '+expectedHeight);
   }
   const gap=evidence[1].top-evidence[0].top,engineGap=entry.paragraphs[0].rows.length*entry.params.baselineskip*4/3;
   assert.ok(Math.abs(gap-engineGap)<1,key+' next paragraph gap '+gap+' vs '+engineGap);
   const first=page.locator('.ProseMirror > p').first(),box=await first.boundingBox();
   await first.click({position:{x:Math.min(220,box.width*.4),y:10}});await page.waitForTimeout(250);
   assertStable(evidence[0],(await page.evaluate(measure))[0],key+' caret move');
   await first.dblclick({position:{x:Math.min(320,box.width*.6),y:10}});await page.waitForTimeout(250);
   assertStable(evidence[0],(await page.evaluate(measure))[0],key+' selection');
   console.log('PASS paragraph context '+key);
  }
  const opaque=points=>Bk+'begin{appendices}\r\n'+Bk+'vspace*{'+points+'pt}\r\nInside.\r\n'+Bk+'end{appendices}';
  const source=Bk+'documentclass{article}\r\n'+Bk+'usepackage{appendix}\r\n'+Bk+'begin{document}\r\nBefore-small.\r\n\r\n'+opaque(10)+'\r\n\r\nAfter-small.\r\n\r\n'+Bk+'bigskip\r\nBefore-large.\r\n\r\n'+opaque(150)+'\r\n\r\nAfter-large.\r\n'+Bk+'end{document}\r\n';
  const openOpaque=text=>page.locator('input#file').setInputFiles({name:'opaque-spacing.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
  await openOpaque(source);
  const scope=page.locator('.ProseMirror > blockquote[data-latex-environment="appendices"]');
  const positioned=()=>page.waitForFunction(()=>{
    const blocks=document.querySelectorAll('.ProseMirror > blockquote[data-latex-environment="appendices"]');
    return blocks.length===2 && [...blocks].every(element=>parseFloat(getComputedStyle(element).paddingTop)>0);
  });
  await positioned();
  assert.deepEqual(await scope.locator('p').allInnerTexts(),['Inside.','Inside.']);
  assert.equal(JSON.parse(await scope.last().getAttribute('data-environment-source')).source,opaque(150));
  const geometry=await page.evaluate(()=>{
    const zoom=parseFloat(getComputedStyle(document.querySelector('.document-page')).zoom)||1;
    return [...document.querySelectorAll('.ProseMirror > p')].map(p=>p.getBoundingClientRect().top/zoom);
  });
  // XeLaTeX 2025 PDF word origins in bp, measured with pdftotext -bbox.
  const reference=[126.735144,160.608144,184.518144,357.868144];
  for(let index=1;index<reference.length;index++){
    assert.ok(Math.abs((geometry[index]-geometry[0])-(reference[index]-reference[0])*4/3)<.12,
      'XeLaTeX neighboring paragraph y at '+index+' '+JSON.stringify(geometry));
  }
  await page.locator('[data-source-mode=source]').click();
  const sourceText=(await page.locator('.cm-line').allTextContents()).join('\n');
  assert.equal(sourceText,source.replaceAll('\r\n','\n'));
  await page.locator('.cm-line').filter({hasText:'150pt'}).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText(Bk+'vspace*{30pt}');
  await page.locator('[data-source-mode=body]').click();
  await positioned();
  const editedHeight=await scope.last().evaluate(node=>node.offsetHeight)-await scope.first().evaluate(node=>node.offsetHeight);
  assert.ok(Math.abs(editedHeight-20*96/72.27)<1);

  // The provider imports a verified appendix as an editable scope. An
  // oversized skip cannot use the single-page spacing calculation.
  const overflow=source.replace('{150pt}','{900pt}');
  await openOpaque(overflow);
  await page.waitForFunction(expected=>{
    const node=document.querySelectorAll('.ProseMirror > blockquote[data-latex-environment="appendices"]')[1];
    return node && JSON.parse(node.dataset.environmentSource).source===expected;
  },opaque(900));
  assert.deepEqual(await scope.evaluateAll(nodes=>nodes.map(node=>
    [node.isContentEditable,parseFloat(getComputedStyle(node).paddingTop)])),[[true,0],[true,0]]);
  assert.equal(await page.locator('[data-opaque-positioned]').count(),0);

  // Without the provider these same bytes must stay available as Raw.
  await openOpaque(overflow.replace(Bk+'usepackage{appendix}',''));
  const raw=page.locator('.ProseMirror pre[data-raw]').filter({hasText:'appendices'});
  await raw.last().locator('[data-opaque-status]').waitFor();
  assert.deepEqual(await raw.locator('[data-opaque-status]').evaluateAll(nodes=>
    nodes.map(node=>node.firstChild.textContent)),['Not rendered','Not rendered']);
  assert.equal(await raw.first().locator('[data-opaque-source]').isVisible(),false);
  assert.deepEqual(await raw.evaluateAll(nodes=>nodes.map(node=>JSON.parse(node.dataset.rawSource))),
    [opaque(10),opaque(900)]);
  await raw.last().locator('[data-opaque-unavailable]').waitFor();
  assert.equal(await raw.last().innerText(),'Not rendered · XeLaTeX layout unavailable');
  assert.equal(await page.locator('[data-opaque-positioned]').count(),0);
  console.log('PASS opaque appendix spacing, Source preservation, and page overflow fallback');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
