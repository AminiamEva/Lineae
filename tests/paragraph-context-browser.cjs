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
  assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
