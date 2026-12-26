const {openXeReference}=require('./xe-reference-page.cjs');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');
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

async function checkTheoremIndent(page,engine) {
 const widths=await page.locator('.ProseMirror').first().evaluate(async editor=>{
   await document.fonts.ready;
   // Model the two measurements on either side of a decoration update,
   // without modifying the editor's document or requesting another layout.
   const sample=editor.cloneNode(false);
   sample.style.cssText='position:absolute;visibility:hidden;width:25em';
   const section=document.createElement('section'),p=document.createElement('p');
   section.dataset.theorem='theorem';
   section.dataset.theoremHeading='Theorem 1 (A short title).';
   p.textContent='Some ordinary words with a longer continuation on another line.';
   section.append(p);
   sample.append(section);
   editor.after(sample);
   try{
     const indent=()=>p.getClientRects()[0].left-section.getBoundingClientRect().left;
     const before=indent();
     p.dataset.texParagraph='true';
     p.dataset.texEngine=editor.dataset.paragraphProfile;
     return [before,indent()];
   }finally{sample.remove();}
 });
 assert.ok(widths[0]>0&&Math.abs(widths[0]-widths[1])<.05,
   engine+' run-in heading width must not depend on line decorations: '+widths);
}

async function checkDisplayIndent(page,engine) {
 const source='\\documentclass{article}\n\\begin{document}\n\\noindent Anchor.\n'+
   '\\[x=y\\]\nContinued.\n\\[x=y\\]\n\nSeparated.\n\\[x=y\\]\n\\indent Explicit.\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'display-indent.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const rows=page.locator('.ProseMirror > p');
 await rows.filter({hasText:'Explicit.'}).waitFor();
 const offsets=await rows.evaluateAll(async paragraphs=>{
   await document.fonts.ready;
   return paragraphs.map(p=>{
     const text=document.createTreeWalker(p,NodeFilter.SHOW_TEXT).nextNode();
     const range=document.createRange();
     range.selectNodeContents(text);
     return range.getBoundingClientRect().left-p.getBoundingClientRect().left;
   });
 });
 assert.equal(offsets.length,4);
 // XeLaTeX and LuaLaTeX keep a continuation flush left. A new paragraph
 // and an explicit indent both use the 10pt article's 15pt paragraph indent.
 const indent=15*96/72.27;
 for(const [i,x] of [0,0,indent,indent].entries())
   assert.ok(Math.abs(offsets[i]-x)<1/64,engine+' paragraph '+i+' has indent '+offsets[i]);
}

async function checkMixedTyping(page,engine) {
 assert.equal(await page.locator('.ProseMirror').first().getAttribute('data-paragraph-profile'),engine);
 const source=String.raw`\documentclass{ctexart}
\begin{document}
中文ABC公式$x$结果
\end{document}`;
 await page.locator('#file').setInputFiles({name:'mixed.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const paragraph=page.locator('.ProseMirror p').filter({hasText:'中文ABC'});
 await paragraph.locator('.tex-interchar-glue').first().waitFor({state:'attached',timeout:4000});
 await page.evaluate(()=>document.fonts.ready);
 await paragraph.evaluate(p=>{
  const editor=p.closest('.ProseMirror').editor;
  editor.commands.setTextSelection(editor.state.doc.content.size-1);
  editor.view.focus();
 });
 const positions=()=>paragraph.evaluate(p=>new Promise(resolve=>requestAnimationFrame(()=>{
  const range=document.createRange(),walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
   const text=walker.currentNode,index=text.data.indexOf('结');
   if(index<0)continue;
   range.setStart(text,index);range.setEnd(text,index+1);
   const field=p.querySelector('math-field').getBoundingClientRect(),glyph=range.getBoundingClientRect();
   resolve([field.left,field.top,glyph.left,glyph.top]);
   return;
  }
  resolve([]);
 })));
 const before=await positions();
 assert.equal(before.length,4);
 await page.keyboard.type('A');
 const live=await positions();
 await page.waitForFunction(()=>document.querySelector('.ProseMirror p[data-tex-paragraph]'));
 const settled=await positions();
 assert.deepEqual(live,before);
 assert.deepEqual(settled,before);
 const ime=await page.context().newCDPSession(page);
 await ime.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
 assert.deepEqual(await positions(),before);
 await ime.send('Input.insertText',{text:'中'});
 await ime.detach();
 assert.deepEqual(await positions(),before);
 await page.waitForFunction(()=>document.querySelector('.ProseMirror p').textContent.endsWith('A中'));
 const tail=()=>paragraph.evaluate(p=>{
  const range=document.createRange(),text=p.lastChild;
  range.setStart(text,text.length-1);range.setEnd(text,text.length);
  return range.getBoundingClientRect().left;
 });
 const committed=await tail();
 await page.waitForFunction(()=>document.querySelector('.ProseMirror p[data-tex-paragraph]'));
 assert.equal(await tail(),committed);
 const switched=await paragraph.evaluate(async p=>{
  const root=p.closest('.ProseMirror');
  const frames=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  await frames();
  let layouts=0;
  const count=()=>layouts++;
  window.addEventListener('lineae-before-layout',count);
  const prior=getComputedStyle(p).whiteSpace;
  root.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  const during=getComputedStyle(p).whiteSpace;
  root.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  await frames();
  window.removeEventListener('lineae-before-layout',count);
  return {same:prior===during,layouts};
 });
 assert.deepEqual(switched,{same:true,layouts:0});
}


async function checkLipsumFirstLine(page,engine) {
 const source=body=>[
  '\\documentclass{article}','\\usepackage[margin=0.5in]{geometry}','\\usepackage{lipsum}',
  '\\begin{document}',body,'','Follow-on sentence.','\\end{document}',
 ].join('\n');
 const load=async(name,text,selector)=>{
  await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
  await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name,name);
  await page.evaluate(()=>document.fonts.ready);
  return page.locator(selector).first().evaluate(node=>{
   const text=document.createTreeWalker(node,NodeFilter.SHOW_TEXT).nextNode();
   const range=document.createRange();range.setStart(text,0);range.setEnd(text,1);
   const ink=range.getBoundingClientRect(),sheet=document.querySelector('.document-sheet').getBoundingClientRect();
   return [ink.left-sheet.left,ink.top-sheet.top];
  });
 };
 for(const indentation of ['\\noindent','\\indent']){
  const plain=await load('lipsum-reference.tex',source(indentation+' Lorem ipsum.'),
   '.document-page .ProseMirror p');
  const tex=source(indentation+'\\lipsum[1]');
  const generated=await load('lipsum-proof.tex',tex,'.document-page .ProseMirror .lipsum-paragraph');
  assert.ok(generated.every((value,axis)=>Math.abs(value-plain[axis])<0.5),
   engine+' places the first generated glyph on the same line as ordinary prose');
  const following=page.locator('.document-page .ProseMirror p').filter({hasText:'Follow-on sentence.'});
  await following.evaluate(node=>{
   const editor=node.closest('.ProseMirror').editor;
   editor.commands.setTextSelection(editor.state.doc.content.size-1);
   editor.view.focus();
  });
  await page.keyboard.insertText(' Tail');
  assert.equal(await following.textContent(),'Follow-on sentence. Tail');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await following.textContent(),'Follow-on sentence.');
  await page.locator('[data-source-mode=source]').click();
  assert.equal(await page.locator('.tex-code .cm-content').evaluate(node=>node.cmView.view.state.doc.toString()),tex);
  await page.locator('[data-source-mode=body]').click();
 }
}

async function checkOrdinarySpaces(page) {
 const source='\\documentclass{ctexart}\n\\begin{document}\n发\n\n发\n\n  \n\nAB 左~右\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'ordinary-spaces.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const paragraphs=()=>page.evaluate(()=>document.querySelector('.ProseMirror').editor.state.doc.content.content.map(node=>node.textContent));
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent==='发发AB 左\u00a0右');
 const place=(index,offset)=>page.evaluate(([index,offset])=>{
  const editor=document.querySelector('.ProseMirror').editor;
  const position=editor.state.doc.content.content.slice(0,index).reduce((from,node)=>from+node.nodeSize,1);
  editor.commands.setTextSelection(position+offset);
  editor.view.focus();
 },[index,offset]);
 const press=async(...keys)=>{for(const key of keys)await page.keyboard.press(key);};

 await place(1,0);
 await press('Space','A','Backspace');
 assert.deepEqual(await paragraphs(),['发',' 发','AB 左\u00a0右'],'Backspace removes the character beside the leading space');
 await press('ArrowRight','Space','Space','Space');
 assert.equal((await paragraphs())[1],' 发   ','The Space key keeps ordinary space bytes at both edges');
 await place(2,1);
 await press('Space');
 assert.equal((await paragraphs())[2],'A B 左\u00a0右');
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForFunction(()=>{
  const measure=(paragraph,character)=>{
   const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    const index=node.data.indexOf(character);
    if(index<0)continue;
    const range=document.createRange();
    range.setStart(node,index);range.setEnd(node,index+1);
    const rect=range.getBoundingClientRect();
    if(rect.width>0)return rect;
   }
   return null;
  };
  const [first,second,third]=document.querySelectorAll('.ProseMirror p');
  const a=measure(first,'发'),b=measure(second,'发');
  const circles=[...document.querySelectorAll('.space-overlay circle')];
  const centered=(character,hollow)=>{
   const space=measure(third,character);
   return space && circles.some(circle=>{
    const dot=circle.getBoundingClientRect();
    return (circle.getAttribute('fill')==='none')===hollow &&
      Math.abs(dot.left+dot.width/2-space.left-space.width/2)<1 &&
      Math.abs(dot.top+dot.height/2-space.top-space.height/2)<1;
   });
  };
  return a && b && b.left>a.left+1 && centered(' ',false) && centered('\u00a0',true) &&
    circles.filter(circle=>circle.getAttribute('fill')==='none').length===1;
 },null,{timeout:5000});

 await place(1,5);
 await press('Enter','Space','Space');
 assert.equal((await paragraphs())[2],'  ','A space-only paragraph retains both spaces');
 await press('ControlOrMeta+z','ControlOrMeta+Shift+z');
 assert.equal((await paragraphs())[2],'  ','Redo restores the space-only paragraph and its source position');
 await press('D');
 const edited=await paragraphs();
 assert.deepEqual(edited,['发',' 发   ','  D','A B 左\u00a0右']);
 await press('ControlOrMeta+z');
 assert.notDeepEqual(await paragraphs(),edited);
 await press('ControlOrMeta+Shift+z');
 assert.deepEqual(await paragraphs(),edited);
 await page.locator('[data-source-mode=source]').click();
 const draft=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n').trimEnd();
 const explicit='\\space{}';
 const expected=source.replace('发\n\n  \n\nAB',explicit+'发'+explicit.repeat(3)+'\\par\n\n  \n\n'+explicit.repeat(2)+'D\n\nA B').trimEnd();
 assert.equal(draft.replace(/\n{2,} {2}\n{2,}/,'\n\n  \n\n'),expected);
 await page.locator('[data-source-mode=body]').click();
}

async function checkCjkJoinSpaces(page) {
 const source='\\documentclass{ctexart}\n\\begin{document}\n哈\n哈\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'issue-259.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const paper=page.locator('.ProseMirror');
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent==='哈哈');
 const place=()=>paper.evaluate(el=>{el.editor.commands.setTextSelection(2);el.editor.view.focus();});
 const check=async count=>{
  assert.deepEqual(await paper.evaluate(el=>[el.editor.state.doc.textContent,el.editor.state.selection.from]),
   ['哈'+' '.repeat(count)+'哈',2+count]);
  assert.equal(await page.locator('#status').isVisible(),false);
 };
 const sourceText=async()=>{
  await page.locator('[data-source-mode=source]').click();
  const text=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
  await page.locator('[data-source-mode=body]').click();
  return text;
 };
 await place();
 for(const count of [1,2]){await page.keyboard.press('Space');await check(count);}
 await page.keyboard.press('ControlOrMeta+z');
 await check(0);
 await page.keyboard.press('ControlOrMeta+Shift+z');
 await check(2);
 for(const count of [1,0]){await page.keyboard.press('Backspace');await check(count);}
 assert.equal(await sourceText(),source);
 await place();
 for(const count of [1,2,3]){await page.keyboard.press('Space');await check(count);}
 const edited=await sourceText();
 assert.equal(edited,source.replace('哈\n哈','哈%\n'+'\\ '.repeat(3)+'哈'));
 await page.locator('#file').setInputFiles({name:'reopened.tex',mimeType:'text/plain',buffer:Buffer.from(edited)});
 await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='reopened.tex');
 assert.equal(await paper.evaluate(el=>el.editor.state.doc.textContent),'哈   哈');
}

async function checkWrappedSourceTyping(page) {
 const source='\\documentclass{article}\n\\begin{document}\nfirst % keep this note\nnext\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'wrapped-typing.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent==='first next');
 const paper=page.locator('.ProseMirror');
 const value=()=>paper.evaluate(el=>el.editor.state.doc.textContent);
 const select=(from,to=from)=>paper.evaluate((el,{from,to})=>{
  el.editor.commands.setTextSelection({from:from+1,to:to+1});
  el.editor.view.focus();
 },{from,to});
 const status=page.locator('#status');
 await select(2);
 await page.keyboard.type(' ab cd');
 const edited='fi ab cdrst next';
 assert.equal(await value(),edited);
 assert.equal(await status.isVisible(),false);

 // A verified edit may cross a comment while keeping its source bytes.
 await select(edited.indexOf('rst'),edited.indexOf('next')+1);
 await page.keyboard.press('Backspace');
 assert.equal(await value(),'fi ab cdext');
 assert.equal(await status.isVisible(),false);
 await select('fi ab cdext'.length);
 await page.keyboard.type('xy');
 assert.equal(await value(),'fi ab cdextxy');
 assert.equal(await status.isVisible(),false);
 await page.locator('[data-source-mode=source]').click();
 assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n'),
  source.replace('first ','fi ab cd').replace('\nnext\n','\nextxy\n'));
 await page.locator('[data-source-mode=body]').click();
}

async function checkTexQuoteLigatures(page) {
 const body="Because printing is different from typewriting, there are a number of things that you have to do differently when preparing an input file than if you were just typing the document directly. Quotation marks like ``this'' have to be handled specially, as do quotes within quotes: ``\\,`this' is what I just wrote, not `that'\\,''.";
 const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'quotes.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const paragraph=page.locator('.ProseMirror p').filter({hasText:'Because printing'});
 await paragraph.locator('.tex-quote-ligature').first().waitFor({state:'attached'});
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await paragraph.locator('.tex-paragraph-break').count(),3,'TeX quote widths restore the four-line reference plan');
 assert.ok(await paragraph.evaluate(p=>Math.abs(p.offsetHeight-4*parseFloat(getComputedStyle(p).lineHeight))<1),
  'Quote replacements must not add leading to the four reference lines');
 const quotes=await paragraph.locator('.tex-quote-ligature').evaluateAll(elements=>elements.map(element=>{
  const glyph=element.dataset.texLigature,probe=document.createElement('span');
  probe.style.cssText='position:fixed;visibility:hidden;white-space:pre;font:'+getComputedStyle(element).getPropertyValue('--tex-ligature-font');
  probe.textContent=glyph;document.body.append(probe);
  const result={source:element.textContent,glyph,content:getComputedStyle(element,'::after').content,
   fontSize:getComputedStyle(element,'::after').fontSize,
   actual:element.getBoundingClientRect().width,expected:probe.getBoundingClientRect().width};
  probe.remove();return result;
 }));
 assert.deepEqual(quotes.map(quote=>quote.glyph),['“','”','“','‘','’','‘','’','”']);
 for(const quote of quotes){
  assert.notEqual(quote.content,'none','The source range has a visible replacement glyph');
  assert.ok(parseFloat(quote.fontSize)>0,'Relayout must not inherit the hidden source font size');
  assert.ok(Math.abs(quote.actual-quote.expected)<0.05,'The visible glyph has the measured TeX advance: '+JSON.stringify(quote));
 }
 await page.locator('[data-source-mode=source]').click();
 assert.equal((await page.locator('.cm-content').innerText()).trimEnd(),source.trimEnd());
 await page.locator('[data-source-mode=body]').click();
}

async function checkTexLogoLineBreaks(page) {
 const body="It is sometimes necessary to prevent \\LaTeX\\ from breaking a line where it might otherwise do so. This may be at a space, as between the ``Mr.''\\ and ``Jones'' in ``Mr.~Jones'', or within a word---especially when the word is a symbol like \\mbox{\\emph{itemnum}} that makes little sense when hyphenated across lines.";
 const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'logo-lines.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const paragraph=page.locator('.ProseMirror p').filter({hasText:'It is sometimes necessary'});
 await paragraph.locator('[data-text-command="LaTeX"]').waitFor({state:'attached'});
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForFunction(()=>document.querySelector('.ProseMirror p[data-tex-paragraph] .tex-paragraph-break'));
 const lines=await paragraph.evaluate(node=>{
  const lines=[''],walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  for(let current=walker.nextNode();current;current=walker.nextNode()){
   if(current.nodeType===Node.ELEMENT_NODE){
    if(current.classList.contains('tex-paragraph-break')||current.tagName==='BR')lines.push('');
    continue;
   }
   if(current.parentElement.closest('.ProseMirror-widget'))continue;
   lines[lines.length-1]+=current.data;
  }
  return lines.map(line=>line.replace(/\s+/g,' ').trim());
 });
 assert.equal(lines.length,4,'The reference paragraph has four lines: '+JSON.stringify(lines));
 for(const [index,ending] of ['where it','and','symbol','lines.'].entries())
  assert.ok(lines[index].endsWith(ending),'XeLaTeX logo advance determines every line ending: '+JSON.stringify(lines));
 await page.locator('[data-source-mode=source]').click();
 assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n').trimEnd(),source.trimEnd());
 await page.locator('[data-source-mode=body]').click();
}

async function checkTexMathAndHyphenLineBreaks(page) {
 const math="\\LaTeX\\ is good at typesetting mathematical formulas like \\( x-3y + z = 7 \\) or \\( a_{1} > x^{2n} + y^{2n} > x' \\) or \\( \\ip{A}{B} = \\sum_{i} a_{i} b_{i} \\). The spaces you type in a formula are ignored. Remember that a letter like $x$ is a formula when it denotes a mathematical symbol, and it should be typed as one.";
 const displayed='Mathematical formulas may also be displayed. A displayed formula is one-line long; multiline formulas require special formatting instructions.';
 const verse="For instead of making\\\\\nThem do \\emph{all} line breaking, \\\\\nIt allows them to put too many words on a line when they'd rather be\nforced to be terse.";
 const source='\\documentclass{article}\n\\newcommand{\\ip}[2]{(#1, #2)}\n\\begin{document}\n'+math+'\n\n'+displayed+'\n\n\\begin{verse}\n'+verse+'\n\\end{verse}\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'math-and-hyphen-lines.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForFunction(()=>{
  const paragraphs=[...document.querySelectorAll('.ProseMirror p[data-tex-paragraph]')];
  return paragraphs.length===3&&paragraphs.every(paragraph=>paragraph.querySelector('.tex-paragraph-break'));
 });
 const paragraphs=page.locator('.ProseMirror p');
 const readLines=paragraph=>paragraph.evaluate(node=>{
  const lines=[''],walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  for(let current=walker.nextNode();current;current=walker.nextNode()){
   if(current.nodeType===Node.ELEMENT_NODE){
    if(current.classList.contains('tex-paragraph-break')||current.tagName==='BR')lines.push('');
    continue;
   }
   if(current.parentElement.closest('.ProseMirror-widget'))continue;
   lines[lines.length-1]+=current.data;
  }
  return lines.map(line=>line.replace(/\s+/g,' ').trim());
 });
 const mathLines=await readLines(paragraphs.nth(0));
 const displayedLines=await readLines(paragraphs.nth(1));
 assert.ok(displayedLines[0].endsWith('one-'),'An explicit hyphen is a first-pass TeX breakpoint: '+JSON.stringify(displayedLines));
 assert.equal(await paragraphs.nth(1).locator('.tex-discretionary-hyphen').count(),0,'The existing explicit hyphen is not drawn twice');
 const verseLines=await readLines(paragraphs.nth(2));
 assert.ok(verseLines[0].endsWith('making'),'Verse preserves its preceding hard lines: '+JSON.stringify(verseLines));
 assert.ok(verseLines[1].endsWith('breaking,'),'Verse hard lines remain separate: '+JSON.stringify(verseLines));
 assert.ok(verseLines[2].endsWith('rather'),'Article verse uses the actual list margins and negative parindent: '+JSON.stringify(verseLines));
 assert.ok(verseLines[3].startsWith('be forced'),'A verse \\\\ starts a new paragraph with its negative parindent: '+JSON.stringify(verseLines));
 assert.equal(mathLines.length,4,'XeLaTeX math glue restores the four-line reference plan: '+JSON.stringify(mathLines));
 assert.ok(mathLines[1].endsWith('The spaces you type in a formula'),'Math boxes have their XeLaTeX advances: '+JSON.stringify(mathLines));
 await page.locator('[data-source-mode=source]').click();
 assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n').trimEnd(),source.trimEnd());
 await page.locator('[data-source-mode=body]').click();
}

async function checkPunctuationEndMarks(page) {
 const body=['短段中文','逗号，后面还有文字','长段中文'.repeat(22)+'末尾，','下一段'];
 const source=['\\documentclass{ctexart}','\\begin{document}',body.join('\n\n'),'\\end{document}',''].join('\n');
 await page.locator('#file').setInputFiles({name:'punctuation.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const first=page.locator('.ProseMirror p').first();
 await first.filter({hasText:body[0]}).click();
 await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
 await page.keyboard.insertText('，');
 await first.locator('.tex-cjk-punctuation').waitFor();
 await page.waitForFunction(()=>{
  const caret=document.querySelector('.document-caret');
  const end=[...document.querySelectorAll('.space-overlay text')].find(mark=>mark.textContent==='¶');
  return caret && !caret.hidden && end && end.getBoundingClientRect().left-caret.getBoundingClientRect().right>=2;
 });
 assert.equal(await first.textContent(),body[0]+'，');
 await page.evaluate(()=>document.fonts.ready);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const marks=await page.evaluate(()=>{
  const paper=document.querySelector('.document-page');
  const zoom=paper.getBoundingClientRect().width/paper.offsetWidth;
  const ends=[...paper.querySelectorAll('.space-overlay text')].filter(mark=>mark.textContent==='¶');
  const probe=document.createElement('i');
  probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
  return [...paper.querySelectorAll('.ProseMirror p')].map((paragraph,index)=>{
   const mark=ends[index];
   const anchor=new DOMPoint(Number(mark.getAttribute('x')),Number(mark.getAttribute('y'))).matrixTransform(mark.getScreenCTM());
   // Measure where the browser puts an inline box after the final letter or
   // punctuator. This includes its effective advance and final line baseline.
   const glyph=document.createRange();
   glyph.selectNodeContents(paragraph);
   const lastGlyph=[...glyph.getClientRects()].filter(r=>r.width>0).at(-1);
   paragraph.append(probe);
   const boundary=probe.getBoundingClientRect();
   probe.remove();
   return {text:paragraph.textContent.slice(-12),gap:(anchor.x-Math.max(lastGlyph.right,boundary.left))/zoom,zoom,
    rise:(boundary.top-anchor.y)/zoom,wrapped:!!paragraph.querySelector('.tex-paragraph-break')};
  });
 });
 assert.equal(marks.length,body.length);
 assert.ok(marks[2].wrapped,'The long paragraph exercises a wrapped final line');
 for(const mark of marks){
  assert.ok(Math.abs(mark.gap-Math.max(3,5/mark.zoom))<1,'The mark clears the last glyph and inline advance: '+JSON.stringify(mark));
  assert.ok(Math.abs(mark.rise-marks[3].rise)<1,'The mark follows the last line baseline: '+JSON.stringify(mark));
 }
 await page.keyboard.press('ControlOrMeta+z');
 assert.equal(await first.textContent(),body[0]);
 await page.locator('[data-source-mode=source]').click();
 const draft=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
 assert.equal(draft.trimEnd(),source.trimEnd());
 await page.locator('[data-source-mode=body]').click();
}

(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1600,height:1100},locale:'en-US'}),errors=[];page.on('pageerror',error=>errors.push(error.stack));page.on('console',message=>{if(message.type()==='error'||message.type()==='warning')console.log('BROWSER-'+message.type().toUpperCase()+' '+message.text());});
 await openXeReference(page,'http://127.0.0.1:'+server.address().port);
 const reference=JSON.parse(await readFile('tests/fixtures/paragraph-layout/xelatex-reference.json','utf8'));
 for(const fixture of reference.cases){
 await page.locator('[data-source-mode=source]').click();const code=page.locator('.cm-content');await code.click();await page.keyboard.press('ControlOrMeta+a');await page.keyboard.insertText(fixture.source);await page.locator('[data-source-mode=body]').click();
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
 const evidence=await page.locator('.ProseMirror p').first().evaluate(node=>{
  const lines=new Map();let previousLine=null;const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){
   const text=walk.currentNode;if(text.parentElement.closest('.ProseMirror-widget'))continue;
   for(let index=0;index<text.length;index++){const range=document.createRange();range.setStart(text,index);range.setEnd(text,index+1);const r=range.getBoundingClientRect();if(/\s/.test(text.data[index])){if(previousLine!==null)lines.get(previousLine).text+=text.data[index];continue;}if(!r.width&&!r.height)continue;const key=Math.round(r.top*10)/10;if(key===null)continue;previousLine=key;if(!lines.has(key))lines.set(key,{text:'',x:r.left,right:r.right,y:r.top});const line=lines.get(key);line.text+=text.data[index];line.right=Math.max(line.right,r.right);}
  }
  for(const hyphen of node.querySelectorAll('.tex-discretionary-hyphen')){const r=hyphen.getBoundingClientRect();const match=[...lines.keys()].sort((a,b)=>Math.abs(a-r.top)-Math.abs(b-r.top))[0];if(match!==undefined){lines.get(match).text+='-';lines.get(match).right=Math.max(lines.get(match).right,r.right);}}
  return {width:node.clientWidth,style:getComputedStyle(node).font,optimized:node.hasAttribute('data-tex-paragraph'),lines:[...lines.values()].filter(line=>line.text.trim()).map(line=>({...line,text:line.text.trim().normalize('NFKC')}))};
 });
 console.log('PARAGRAPH '+JSON.stringify({margin:fixture.margin,expected:fixture.lines,evidence}));
 assert.equal(await page.locator('.ProseMirror p').first().getAttribute('data-tex-engine'),'xelatex');assert.equal(evidence.optimized,true);assert.deepEqual(evidence.lines.map(line=>line.text),fixture.lines.map(line=>line.text),'Line endings must match the XeLaTeX reference at margin '+fixture.margin);
 for(let i=0;i<fixture.lines.length;i++){
 const line=evidence.lines[i],expected=fixture.lines[i].bbox;
 assert.ok(Math.abs((line.right-line.x)-(expected[2]-expected[0])*4/3)<1,'Line width differs from XeLaTeX: '+JSON.stringify({margin:fixture.margin,line:i,actual:line.right-line.x,expected:(expected[2]-expected[0])*4/3}));
 if(i)assert.ok(Math.abs((line.y-evidence.lines[0].y)-(expected[1]-fixture.lines[0].bbox[1])*4/3)<.5,'Baseline spacing differs from XeLaTeX');
 }
 const sourceText=fixture.source;await page.evaluate(()=>{const editor=document.querySelector('.ProseMirror').editor;editor.view.focus();editor.commands.setTextSelection(editor.state.doc.content.size-1);});await page.keyboard.insertText(' sample');await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent.endsWith(' sample'),null,{timeout:4000});await page.keyboard.press('ControlOrMeta+z');
 await page.locator('[data-source-mode=source]').click();assert.equal((await code.innerText()).trimEnd(),sourceText.trimEnd(),'View layout and undo preserve source text');await page.locator('[data-source-mode=body]').click();
 }
 await checkLipsumFirstLine(page,'xelatex');
 await checkTheoremIndent(page,'xelatex');
 await checkDisplayIndent(page,'xelatex');
 await checkMixedTyping(page,'xelatex');
 await checkOrdinarySpaces(page);
 await checkCjkJoinSpaces(page);
 const entered='\\documentclass{ctexart}\n\\begin{document}\n\\section{测试}\n\nABC\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'enter.tex',mimeType:'text/plain',buffer:Buffer.from(entered)});
 await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent==='测试ABC');
 const rootEditor=page.locator('.ProseMirror');
 await rootEditor.evaluate(el=>{el.editor.commands.setTextSelection(3);el.editor.view.focus();});
 const inputSession=await page.context().newCDPSession(page);
 await inputSession.send('Input.imeSetComposition',{text:'jia',selectionStart:3,selectionEnd:3});
 await inputSession.send('Input.insertText',{text:'甲'});
 await page.keyboard.insertText('乙');
 assert.equal(await rootEditor.evaluate(el=>el.editor.state.doc.firstChild.textContent),'测试甲乙');
 await rootEditor.evaluate(el=>el.editor.commands.setTextSelection(el.editor.state.doc.content.size-1));
 for(const key of ['Enter','Enter','Enter','b','Space','Space','c'])await page.keyboard.press(key);
 assert.deepEqual(await rootEditor.evaluate(el=>el.editor.state.doc.content.content.map(n=>n.textContent)),['测试甲乙','ABC','','','b  c']);
 await page.locator('[data-source-mode=source]').click();
 const enteredSource=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
 assert.match(enteredSource,/ABC\\par\s+\\strut\{\}\\par\s+\\strut\{\}\\par\s+b\\space\{\}\\space\{\}c/);
 await page.locator('[data-source-mode=body]').click();
 await checkWrappedSourceTyping(page);
 await checkPunctuationEndMarks(page);
 await checkTexQuoteLigatures(page);
 await checkTexLogoLineBreaks(page);
 await checkTexMathAndHyphenLineBreaks(page);
 // xeCJK's default inter-script glue is breakable even beside inline math.
 const boundary='\\documentclass[12pt]{article}\n\\usepackage{ctex}\n\\usepackage[textwidth=96pt]{geometry}\n'+
  '\\begin{document}\n\\noindent 甲乙丙丁甲乙丙和$0.05\\,\\mu\\mathrm{F}$结束。\n\\end{document}\n';
 await page.locator('#file').setInputFiles({name:'cjk-math-break.tex',mimeType:'text/plain',buffer:Buffer.from(boundary)});
 const mixed=page.locator('.ProseMirror p').filter({hasText:'甲乙丙和'});
 await mixed.locator('.tex-paragraph-break').first().waitFor({state:'attached'});
 assert.equal(await mixed.evaluate(p=>{
  const range=document.createRange();
  range.setStart(p,0);
  range.setEndBefore(p.querySelector('.tex-paragraph-break'));
  return range.toString().trim();
 }),'甲乙丙丁甲乙丙和');
 await chooseEngine(page,'lualatex');
 const lua=await browser.newPage();
 await lua.addInitScript(()=>{
  const pin=()=>{document.documentElement.dataset.typesettingEngine='lualatex';};
  if(document.documentElement)pin();
  else document.addEventListener('readystatechange',pin,{once:true});
 });
 await lua.goto(page.url());
 await checkLipsumFirstLine(lua,'lualatex');
 await checkTheoremIndent(lua,'lualatex');
 await checkDisplayIndent(lua,'lualatex');
 await checkMixedTyping(lua,'lualatex');
 const digits='0123456789'.repeat(32);
 const longNumber='\\documentclass{article}\n\\begin{document}\n'+
   'Words before an identifier. '.repeat(6)+digits+'\n\n\\newpage\n\nTail\n\\end{document}';
 await lua.locator('#file').setInputFiles({name:'digits.tex',mimeType:'text/plain',buffer:Buffer.from(longNumber)});
 await lua.locator('.ProseMirror .page-break').waitFor({state:'attached'});
 await lua.waitForFunction(()=>document.querySelector('.document-page').dataset.pageCount==='2');
 const first=lua.locator('.ProseMirror p').first();
 assert.ok(await first.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'long numbers stay reachable');
 await first.evaluate(el=>{
   el.parentElement.editor.commands.focus(el.textContent.length+1);
   window.breakMarks=[];
   window.addEventListener('lineae-layout',()=>{
     const edge=el.parentElement.querySelector('.page-break').getBoundingClientRect().top;
     const marks=[...document.querySelectorAll('.space-overlay text')].filter(m=>m.textContent==='¶');
     window.breakMarks.push(marks.filter(m=>m.getBoundingClientRect().top<edge+100).length);
   });
 });
 await lua.keyboard.press('Enter');
 await lua.waitForFunction(()=>window.breakMarks.length>0);
 assert.equal(await lua.evaluate(()=>window.breakMarks.at(-1)),2,'next sheet marks stay on their sheet');
 // Enter during an animation frame leaves no additional frame before paint.
 // The old nth-child translation must never land on the page break.
 const samples=await lua.locator('.ProseMirror').first().evaluate(async el=>{
   const frame=()=>new Promise(requestAnimationFrame);
   const sample=()=>{
     const marker=el.querySelector('.page-break');
     return [marker.getBoundingClientRect().top-marker.previousElementSibling.getBoundingClientRect().bottom,
       marker.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().top];
   };
   const result=[];
   for(let i=0;i<3;i++){
     await frame();
     el.editor.commands.keyboardShortcut('Enter');
     await frame();
     const first=sample();
     await frame();
     result.push([first,sample()]);
   }
   return [el.querySelectorAll('p').length,result];
 });
 assert.equal(samples[0],6);
 for(const [[gap,tail],[settledGap,settledTail]] of samples[1]){
   assert.ok(Math.abs(gap)<1 && Math.abs(settledGap)<1,'marker follows the blank line');
   assert.ok(Math.abs(tail-settledTail)<1,'no transient next-sheet ink');
 }
 // The leading edge of a backwards selection must move with the highlight,
 // including when the direction reverses on a run of empty paragraphs.
 for(const [key,count] of [['Up',1],['Up',2],['Up',3],['Down',2],['Down',1]]){
   await lua.keyboard.press('Shift+Arrow'+key);
   await lua.waitForFunction(n=>document.querySelectorAll('.document-selection > span').length===n,count);
   const distance=await lua.evaluate(()=>{
     const caret=document.querySelector('.document-caret').getBoundingClientRect();
     const row=document.querySelector('.document-selection > span').getBoundingClientRect();
     return Math.abs(caret.top-row.top);
   });
   assert.ok(distance<1,'blank line selection and caret disagree by '+distance+'px');
 }
 await lua.close();
 const paragraph='A source-preserving abstract with enough words to wrap on the page. '.repeat(4)+'The last word. ';
 const source=['\\documentclass{article}','\\begin{document}','\\begin{abstract}',paragraph,'% keep this note',
  '\\end{abstract}','\\end{document}',''].join('\n');
 await page.locator('#file').setInputFiles({name:'wrapped-abstract.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
 const abstract=page.locator('.document-page blockquote p[data-tex-paragraph]').first();
 await abstract.waitFor({state:'visible'});
 const ime=await page.context().newCDPSession(page);
 for(const composing of [false,true]){
  const previous=await abstract.evaluate(el=>{
   const view=el.closest('.ProseMirror').editor.view;
   const start=view.posAtDOM(el,0),text=view.state.doc.nodeAt(start-1).textContent;
   el.closest('.ProseMirror').editor.commands.setTextSelection(start+text.length);
   view.focus();
   return text;
  });
  assert.ok(previous.endsWith(' '),'The fixture retains its final source space');
  if(composing)await ime.send('Input.imeSetComposition',{text:'jia',selectionStart:3,selectionEnd:3});
  await page.keyboard.insertText('甲');
  const value=()=>abstract.evaluate(el=>{
   const view=el.closest('.ProseMirror').editor.view;
   return view.state.doc.nodeAt(view.posAtDOM(el,0)-1).textContent;
  });
  assert.equal(await value(),previous+'甲','Inserting after the trailing space preserves both the space and the input');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await value(),previous);
 }
 await ime.detach();
 // A pointer or keyboard move can arrive in the very frame that redraws
 // the paragraph. Move the real browser caret before its async selectionchange.
 const reflow=await abstract.evaluate(el=>new Promise(resolve=>{
  const editor=el.closest('.ProseMirror').editor,{view}=editor;
  const start=view.posAtDOM(el,0),end=start+view.state.doc.nodeAt(start-1).content.size;
  editor.commands.setTextSelection(start);view.focus();
  const style=document.createElement('style');
  style.textContent='.document-page blockquote p {width:28ch!important}';
  document.head.append(style);
  window.addEventListener('lineae-before-layout',()=>{
   getSelection().collapse(el,el.childNodes.length);
   window.addEventListener('lineae-layout',()=>{
    const caret=getSelection();
    resolve({expected:end,model:view.state.selection.head,dom:view.posAtDOM(caret.anchorNode,caret.anchorOffset)});
    style.remove();
   },{once:true});
  },{once:true});
  view.dom.dispatchEvent(new Event('lineae-caption-layout'));
 }));
 assert.equal(reflow.dom,reflow.expected);
 assert.equal(reflow.model,reflow.expected);
 await page.locator('[data-source-mode=source]').click();
 assert.equal((await page.locator('.cm-content').innerText()).trimEnd(),source.trimEnd());
 assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
