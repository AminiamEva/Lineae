const {openXeReference}=require('./xe-reference-page.cjs');
const {revealToolbar,setIndentOnSave,createTreeEntry}=require('./workspace-ui-helpers.cjs');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!path.startsWith(root+sep))return res.writeHead(403).end();
 try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.otf':'font/otf'}[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}
});


async function checkInlineMathEditing(page){
 const source=['\\documentclass[12pt,fontset=fandol]{ctexart}','\\usepackage[textwidth=142pt]{geometry}',
  '\\setlength{\\parindent}{0pt}','\\begin{document}',
  '这是中文正文的排版位置$\\frac{x}{y}$，后续中文文字和排版测试。长段落仍须保持公式周围的标点与文本稳定。',
  '', '下一段。','\\end{document}'].join('\n');
 await page.locator('[data-source-mode=source]').click();
 await page.locator('.cm-content').click();
 await page.keyboard.press('ControlOrMeta+a');
 await page.keyboard.insertText(source);
 await page.locator('[data-source-mode=body]').click();
 const paragraph=page.locator('.ProseMirror p[data-tex-paragraph]').filter({has:page.locator('.math-inline')});
 const formula=paragraph.locator('.math-inline'),field=formula.locator('math-field');
 const handle=formula.locator('.math-drag-handle');
 await paragraph.waitFor();
 await page.waitForFunction(()=>document.querySelector('.math-inline math-field')?._mathfield?.model);
 await page.evaluate(()=>document.fonts.ready);
 await paragraph.evaluate(node=>{
  const editor=node.closest('.ProseMirror').editor,inline=node.querySelector('.math-inline');
  const end=editor.state.doc.resolve(inline.getMathPosition()).end();
  editor.commands.setTextSelection(end);
  editor.view.focus();
  const geometry=()=>{
   const top=node.getBoundingClientRect().top;
   return [node.querySelector('.math-inline').getBoundingClientRect().top-top,node.nextElementSibling.getBoundingClientRect().top-top];
  };
  const probe=window.inlineMathFrames={initial:geometry(),frames:[],recording:true};
  const frame=()=>{
   if(!probe.recording)return;
   probe.frames.push(geometry());
   requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
 });
 await page.keyboard.insertText('文');
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent.includes('稳定。文'));
 const {initial,frames}=await page.evaluate(async()=>{
  for(let index=0;index<5;index++)await new Promise(requestAnimationFrame);
  const probe=window.inlineMathFrames;
  probe.recording=false;
  delete window.inlineMathFrames;
  return probe;
 });
 assert.ok(frames.every(frame=>frame.every((offset,index)=>Math.abs(offset-initial[index])<=2)),
  'Typing at the end must not move the earlier formula or the following paragraph: '+JSON.stringify({initial,frames}));
 assert.equal(await formula.getAttribute('data-latex'),'\\frac{x}{y}');

 const visibility=()=>handle.evaluate(node=>getComputedStyle(node).visibility);
 assert.equal(await visibility(),'hidden','An unselected formula handle is hidden');
 await field.hover();
 assert.equal(await visibility(),'hidden','Hovering does not select the formula');
 await field.click();
 assert.equal(await visibility(),'visible','Focus inside the formula reveals its handle');
 await formula.evaluate(node=>{
  const editor=node.closest('.ProseMirror').editor;
  editor.view.focus();
  editor.commands.setNodeSelection(node.getMathPosition());
 });
 assert.equal(await visibility(),'visible','Selecting a formula node reveals its handle');
 await formula.evaluate(node=>{
  const editor=node.closest('.ProseMirror').editor,pos=node.getMathPosition();
  editor.commands.setTextSelection(pos+editor.state.doc.nodeAt(pos).nodeSize);
 });
 assert.equal(await visibility(),'hidden','Moving the text caret out hides the handle while the pointer is still over it');
}

(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await openXeReference(page,'http://127.0.0.1:'+server.address().port);
 const reference=JSON.parse(await readFile('tests/fixtures/paragraph-layout/xecjk-reference.json','utf8'));
 for(const fixture of reference.cases){
 await page.locator('[data-source-mode=source]').click();const code=page.locator('.cm-content');await code.click();await page.keyboard.press('ControlOrMeta+a');await page.keyboard.insertText(fixture.source);await page.locator('[data-source-mode=body]').click();
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
 const evidence=await page.locator('.ProseMirror p').first().evaluate(node=>{
  const lines=new Map();let previousLine=null;const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){
   const text=walk.currentNode;if(text.parentElement.closest('.ProseMirror-widget'))continue;
   for(let index=0;index<text.length;index++){const range=document.createRange();range.setStart(text,index);range.setEnd(text,index+1);const r=range.getBoundingClientRect();if(/\s/.test(text.data[index])){if(previousLine!==null)lines.get(previousLine).text+=text.data[index];continue;}if(!r.width&&!r.height)continue;const key=[...lines.keys()].find(y=>Math.abs(y-r.top)<6)??Math.round(r.top*10)/10;if(key===null)continue;previousLine=key;if(!lines.has(key))lines.set(key,{text:'',x:r.left,right:r.right,y:r.top});const line=lines.get(key);line.text+=text.data[index];line.y=Math.min(line.y,r.top);line.right=Math.max(line.right,r.right);}
  }
  for(const hyphen of node.querySelectorAll('.tex-discretionary-hyphen')){const r=hyphen.getBoundingClientRect();const match=[...lines.keys()].sort((a,b)=>Math.abs(a-r.top)-Math.abs(b-r.top))[0];if(match!==undefined){lines.get(match).text+='-';lines.get(match).right=Math.max(lines.get(match).right,r.right);}}
  return {width:node.clientWidth,style:getComputedStyle(node).font,optimized:node.hasAttribute('data-tex-paragraph'),lines:[...lines.values()].filter(line=>line.text.trim()).map(line=>({...line,text:line.text.trim().normalize('NFC')}))};
 });
 console.log('PARAGRAPH '+JSON.stringify({margin:fixture.margin,expected:fixture.lines,evidence}));
 assert.equal(await page.locator('.ProseMirror p').first().getAttribute('data-tex-engine'),'xelatex');assert.equal(evidence.optimized,true);assert.deepEqual(evidence.lines.map(line=>line.text),fixture.lines.map(line=>line.text),'Line endings must match the XeLaTeX reference at margin '+fixture.margin);
 for(let i=0;i<fixture.lines.length;i++){
 const line=evidence.lines[i],expected=fixture.lines[i].bbox;
 assert.ok(Math.abs((line.right-line.x)-(expected[2]-expected[0])*4/3)<1,'Line width differs from XeLaTeX: '+JSON.stringify({margin:fixture.margin,line:i,actual:line.right-line.x,expected:(expected[2]-expected[0])*4/3}));
 if(i)assert.ok(Math.abs((line.y-evidence.lines[0].y)-(expected[1]-fixture.lines[0].bbox[1])*4/3)<.5,'Baseline spacing differs from XeLaTeX');
 }
 const sourceText=fixture.source;await page.evaluate(()=>{const editor=document.querySelector('.ProseMirror').editor;editor.view.focus();editor.commands.setTextSelection(editor.state.doc.content.size-1);});await page.keyboard.insertText(' sample');await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent.endsWith(' sample'),null,{timeout:4000}).catch(async()=>assert.fail(JSON.stringify(await page.evaluate(()=>{const p=document.querySelector('.ProseMirror'),s=getSelection();return {text:p.editor.state.doc.textContent.slice(-100),dom:p.textContent.slice(-100),active:document.activeElement?.className,editable:p.editor.isEditable,head:p.editor.state.selection.head,focus:s.focusNode?.parentElement?.outerHTML.slice(-300),errors:[]};}))));await page.keyboard.press('ControlOrMeta+z');
 await page.locator('[data-source-mode=source]').click();assert.equal((await code.innerText()).trimEnd(),sourceText.trimEnd(),'View layout and undo preserve source text');await page.locator('[data-source-mode=body]').click();
 }
 const imeSource=reference.cases[0].source.replace(/中文排版[\s\S]*?(?=\n\\end\{document\})/,'中文$x$正文'+('中文输入应当保持光标位置稳定并允许连续编辑'.repeat(5)));
 await page.locator('[data-source-mode=source]').click();const imeCode=page.locator('.cm-content');await imeCode.click();await page.keyboard.press('ControlOrMeta+a');await page.keyboard.insertText(imeSource);await page.locator('[data-source-mode=body]').click();await page.evaluate(()=>document.fonts.ready);
 await page.locator('.math-inline').waitFor();await page.waitForFunction(()=>document.querySelector('.math-inline math-field')?._mathfield?.model);await page.evaluate(()=>{const editor=document.querySelector('.ProseMirror').editor;let after;editor.state.doc.descendants((node,pos)=>{if(node.type.name==='math')after=pos+node.nodeSize;});editor.commands.focus();editor.commands.setTextSelection(after);});
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.view.hasFocus());
 const originalText=await page.evaluate(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent),cdp=await page.context().newCDPSession(page);
 await page.bringToFront();await cdp.send('Input.imeSetComposition',{text:'z',selectionStart:1,selectionEnd:1});
 await page.waitForFunction(()=>{const p=document.querySelector('.ProseMirror p'),walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT,{acceptNode:node=>node.parentElement.closest('[data-math-view],.ProseMirror-widget')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});let text='';while(walker.nextNode())text+=walker.currentNode.data;return text.includes('中文z正文');},null,{timeout:4000});
 await page.waitForFunction(()=>{const s=getSelection(),r=s.getRangeAt(0).getBoundingClientRect();return r.height>0||document.querySelector('.preedit-caret')?.getAttribute('visibility')==='visible';});
 const imeCaret=await page.evaluate(()=>{const selection=window.getSelection(),range=selection.getRangeAt(0).cloneRange();range.collapse(false);const native=range.getBoundingClientRect(),proxy=document.querySelector('.preedit-caret'),caret=native.height?native:proxy.getBoundingClientRect(),formula=document.querySelector('.math-inline').getBoundingClientRect();return {caret:{left:caret.left,top:caret.top},formula:{right:formula.right,top:formula.top},text:document.querySelector('.ProseMirror').editor.state.doc.textContent,nativeText:document.querySelector('.ProseMirror p').textContent,focusNode:selection.focusNode?.nodeName,focusOffset:selection.focusOffset};});
 assert.ok(imeCaret.caret.left>=imeCaret.formula.right-2&&Math.abs(imeCaret.caret.top-imeCaret.formula.top)<25,JSON.stringify(imeCaret));
 await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});await cdp.send('Input.insertText',{text:'中'});
 assert.equal(await page.evaluate(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent),originalText.replace('中文正文','中文中正文'));
 assert.equal(await page.locator('.math-inline').getAttribute('data-latex'),'x');
 await page.keyboard.press('ControlOrMeta+z');assert.equal(await page.evaluate(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent),originalText);
 await cdp.detach();
 await checkInlineMathEditing(page);
 assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
