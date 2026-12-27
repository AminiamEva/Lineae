const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdir,mkdtemp,readFile,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {basename,dirname,join,resolve}=require('node:path');
const {setIndentOnSave}=require('./workspace-ui-helpers.cjs');
const {createXeReferenceServer,openEngineReference}=require('./xe-reference-page.cjs');

const source=String.raw`\documentclass{article}
\usepackage{mathtools,unicode-math,siunitx,makecell,longtable,xcolor,tcolorbox,mdframed,minted,pgfplots,tikz-cd,chemfig,algorithmicx,algpseudocode}
\definecolor{accent}{RGB}{43,84,51}
\begin{document}
Measured \qty{9.81}{\metre\per\second\squared}; $A+\num{1.25e4}+\num{3.5e-2}+\symbb{R}+\mathclap{z}$.

\begin{tcolorbox}[title=Note,colback=accent!15]
Text in the box.
\end{tcolorbox}

\begin{mdframed}[linewidth=1pt]
Text in the frame.
\end{mdframed}

\begin{minted}[linenos]{python}
print("Sample")
\end{minted}

\begin{tabular}{ll}
\makecell{Above\\Below} & \textcolor{accent}{Green}\\
\end{tabular}

\begin{tikzpicture}
\begin{axis}[width=5cm]
\addplot coordinates {(0,0) (1,1)};
\end{axis}
\end{tikzpicture}

\begin{tikzcd}
 A \arrow[r,"f"] & B
\end{tikzcd}

Molecule \chemfig{H-O-H}.

\begin{algorithmic}[1]
\State $y \gets x$
\If{$y>0$}
\State return $y$
\EndIf
\end{algorithmic}
\end{document}
`;

async function checkSource(page,expected){
  await page.locator('[data-source-mode=source]').click();
  const lines=page.locator('.cm-content .cm-line');
  await lines.first().waitFor();
  assert.equal((await lines.allTextContents()).join('\n'),expected);
  await page.locator('[data-source-mode=body]').click();
}
async function checkLocalEdits(page,engine,url,group){
  await page.addInitScript(()=>{window.showSaveFilePicker=undefined;});
  await openEngineReference(page,url,engine);
  await setIndentOnSave(page,false);
  const editor=page.locator('.ProseMirror[data-paragraph-profile]').first();
  const open=async(name,text)=>{
    await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
    await page.waitForFunction(file=>document.querySelector('.tex-filename')?.textContent===file,name);
    await editor.getByText('Closing.',{exact:true}).click();
    await page.evaluate(()=>document.fonts.ready);
  };
  const save=async expected=>{
    const [download]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('ControlOrMeta+s')]);
    assert.equal(await readFile(await download.path(),'utf8'),expected);
  };
  const click=async(word,index=0)=>{
    const point=await editor.evaluate((el,[word,index])=>{
      const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      for(let n=walk.nextNode();n;n=walk.nextNode()){
        const at=n.data.indexOf(word);
        if(at<0)continue;
        const range=document.createRange();
        range.setStart(n,at+index);
        range.setEnd(n,at+index+1);
        const box=range.getBoundingClientRect();
        if(box.width)return [box.left+box.width*.12,box.top+box.height*.5];
      }
    },[word,index]);
    assert.ok(point,word);
    await page.mouse.click(...point);
  };
  const original=[
    '\\documentclass{article}','\\usepackage{siunitx}','\\newcommand{\\pair}[2]{#1 #2}',
    '\\begin{document}','Start.','','Alpha {\\bfseries Hello} and {\\itshape World} end.','',
    'Spaces abc   def.','','Join abc% one','  % two','  ghi.','',
    'Pair \\pair{one% comment','  tail}{two}.','','Formula $a^{2} + b^{ 3 }$.','',
    'Unit \\qty{5}{\\kilogram\\per\\metre\\second}.','','Closing.','\\end{document}','',
  ].join('\r\n');
  await open('review.tex',original);
  const seen=await editor.innerText();
  assert.ok(seen.includes('Alpha Hello and World end.'),seen);
  assert.ok(seen.includes('Join abcghi.'),seen);
  assert.ok(seen.includes('5 kg·m⁻¹·s'),seen);
  // Inline previews form their own formatting context. Paragraph indentation
  // must not appear between the start of the inline box and its first glyph.
  const hello=editor.locator('[data-raw-inline-label]').filter({hasText:'Hello'});
  const inset=await hello.evaluate(label=>{
    const range=document.createRange();
    range.selectNodeContents(label);
    return range.getBoundingClientRect().left-label.getBoundingClientRect().left;
  });
  assert.ok(Math.abs(inset)<1,'unexpected inline indentation: '+inset);
  if(group==='prose'){
    await click('Alpha',2);
    const ime=await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    await ime.send('Input.insertText',{text:'中'});
    await page.waitForFunction(()=>!document.querySelector('.ProseMirror[data-paragraph-profile]').editor.view.composing);
    await ime.detach();
    await save(original.replace('Alpha','Al中pha'));
    await page.keyboard.press('ControlOrMeta+z');
    await save(original);
    for(const word of ['def','ghi']){
      await click(word);
      await page.keyboard.insertText('Z');
      await save(original.replace(word,'Z'+word));
      await page.keyboard.press('ControlOrMeta+z');
      await save(original);
    }
    return;
  }
  for(const change of [false,true]){
    await editor.locator('[data-raw-inline]').filter({hasText:'tail'}).dblclick();
    const dialog=page.locator('#macro-arguments[open]');
    if(change)await dialog.locator('textarea').last().fill('next');
    await dialog.locator('button[type=submit]').click();
    await save(change?original.replace('{two}','{next}'):original);
  }
  await editor.getByText('Closing.',{exact:true}).click();
  await page.keyboard.press('ControlOrMeta+z');
  await save(original);
  await editor.locator('math-field').first().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+C');
  await editor.getByText('Closing.',{exact:true}).click();
  const revised=original.replace('3 }$','3 }+C$');
  await save(revised);
  await page.keyboard.press('ControlOrMeta+z');
  await save(original);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await save(revised);
  await checkSource(page,revised.replaceAll('\r\n','\n'));
  await open('reopened.tex',revised);
  await save(revised);
}

async function editObject(page,section,row,values){
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const tab=page.locator('dialog#document-objects[open]');
  await tab.getByRole('button',{name:section,exact:true}).click();
  await tab.locator('button.module-choice').filter({hasText:row}).first().click();
  if(section==='Algorithms')await tab.getByText('Append a statement',{exact:true}).click();
  for(const [field,value,index=0] of values)await tab.getByLabel(field,{exact:true}).nth(index).fill(value);
  await tab.locator('button[type=submit]').click();
  assert.equal(await tab.locator('.module-status:not([hidden])').count(),0);
  await tab.locator('.module-caption button').click();
}
async function run(page,engine,url){
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(name=>{
    const pin=()=>{document.documentElement.dataset.typesettingEngine=name;};
    if(document.documentElement)pin();
    else document.addEventListener('readystatechange',pin,{once:true});
  },engine);
  await page.goto(url);
  await page.waitForFunction(name=>document.querySelector('.ProseMirror')?.dataset.paragraphProfile===name,engine);
  await page.locator('#file').setInputFiles({name:'packages.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.locator('blockquote[data-latex-environment=tcolorbox] p').waitFor();
  await page.locator('blockquote[data-latex-environment=mdframed] p').waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror td')].some(cell=>cell.textContent.includes('Below')));
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const manager=page.getByRole('dialog',{name:'Packages'});
  await manager.locator('button.module-choice').filter({hasText:'siunitx'}).click();
  const rounding=manager.getByRole('group',{name:'Number formatting'});
  await rounding.getByRole('combobox',{name:'Add setting'}).selectOption('round-precision');
  await rounding.getByLabel('Value',{exact:true}).fill('4');
  const units=manager.getByRole('group',{name:'Custom units'});
  await units.getByRole('button',{name:'Add definition'}).click();
  await units.getByLabel('Command name',{exact:true}).fill('\\sampleunit');
  await units.getByLabel('Unit symbol',{exact:true}).fill('su');
  await manager.getByRole('button',{name:'Apply options'}).click();
  assert.equal(await manager.locator('.module-status:not([hidden])').count(),0);
  await manager.locator('button.module-choice').filter({hasText:'mathtools'}).click();
  const pairs=manager.getByRole('group',{name:'Paired delimiters'});
  await pairs.getByRole('button',{name:'Add definition'}).click();
  await pairs.getByLabel('Command name',{exact:true}).fill('\\norm');
  await pairs.getByRole('combobox',{name:'Preset'}).selectOption({label:'Norm'});
  assert.equal(await pairs.getByLabel('Left delimiter',{exact:true}).inputValue(),'\\lVert');
  await manager.getByRole('button',{name:'Apply options'}).click();
  await manager.locator('.module-caption button').click();
  const formatted=source.replace('\\begin{document}','\\sisetup{round-precision=4}\n\\DeclareSIUnit{\\sampleunit}{su}\n\\begin{document}');
  await checkSource(page,formatted.replace('\\begin{document}','\\DeclarePairedDelimiter{\\norm}{\\lVert}{\\rVert}\n\\begin{document}'));
  const body=page.locator('.document-page .ProseMirror').first();
  assert.equal(await body.evaluate(el=>el.editor.commands.undo()),true);
  await checkSource(page,formatted);
  assert.equal(await body.evaluate(el=>el.editor.commands.undo()),true);
  await checkSource(page,source);
  assert.equal(await body.evaluate(el=>el.editor.commands.redo()),true);
  await checkSource(page,formatted);
  assert.equal(await body.evaluate(el=>el.editor.commands.undo()),true);
  const quantity=page.locator('.ProseMirror [data-raw-inline]').first();
  assert.equal(await quantity.innerText(),'9.81 m·s⁻²');
  await quantity.dblclick();
  const argumentsWindow=page.locator('dialog#macro-arguments[open]');
  await argumentsWindow.getByLabel('Number',{exact:true}).fill('9.82');
  await argumentsWindow.locator('button[type=submit]').click();
  await argumentsWindow.waitFor({state:'hidden'});
  assert.equal(await quantity.innerText(),'9.82 m·s⁻²');
  const original=source.replace('{9.81}','{9.82}');
  const formula=page.locator('.ProseMirror math-field').first();
  await formula.waitFor();
  const math=await formula.evaluate(field=>({expanded:field.getValue('latex-expanded'),errors:field.errors}));
  assert.deepEqual(math.errors,[]);
  assert.match(math.expanded,/1\.25\\times10\^(?:4|\{4\})/);
  assert.match(math.expanded,/3\.5\\times10\^\{-2\}/);
  await formula.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+C');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex.endsWith('+C'));
  await checkSource(page,original.replace('\\mathclap{z}$','\\mathclap{z}+C$'));
  const box=page.locator('blockquote[data-latex-environment=tcolorbox] p');
  await box.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Edited');
  await page.waitForFunction(()=>document.querySelector('[data-latex-environment=tcolorbox] p')?.textContent.endsWith(' Edited'));
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(()=>document.querySelector('[data-latex-environment=tcolorbox] p')?.textContent==='Text in the box.');
  const listing=page.locator('.ProseMirror pre[data-tex-listing=minted]');
  await listing.waitFor();
  assert.equal(await listing.getAttribute('data-language'),'python');
  assert.equal(await listing.textContent(),'print("Sample")');
  await listing.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' # code');
  await page.waitForFunction(()=>document.querySelector('.ProseMirror pre[data-tex-listing=minted]')?.textContent==='print("Sample") # code');
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const listings=page.locator('dialog#document-objects[open]');
  await listings.getByRole('button',{name:'Code',exact:true}).click();
  await listings.getByLabel('Language',{exact:true}).fill('ruby');
  const code=listings.locator('.module-listing .cm-content');
  await code.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('puts "Edited"');
  await page.keyboard.press('ControlOrMeta+Enter');
  await listings.getByRole('button',{name:/minted .*Edited/}).waitFor();
  await listings.locator('.module-caption button').click();
  await editObject(page,'Diagrams','\\begin{axis}',[['y','2',1]]);
  await editObject(page,'Diagrams','\\begin{tikzcd}',[['Node 1, 2','C'],['Arrow label','g']]);
  await editObject(page,'Diagrams','H-O-H',[['Atom 2','S']]);
  await editObject(page,'Algorithms','\\begin{algorithmic}',[['Condition','$y>1$'],['Statement text','$z \\gets y$']]);
  await checkSource(page,original.replace('\\mathclap{z}$','\\mathclap{z}+C$')
    .replace('{python}','{ruby}').replace('print("Sample")','puts "Edited"').replace('(1,1)','(1,2)')
    .replace(' & B',' & C').replace('[r,"f"]','[r,"g"]').replace('H-O-H','H-S-H').replace('$y>0$','$y>1$')
    .replace('\\end{algorithmic}','\\State $z \\gets y$\n\\end{algorithmic}'));
  assert.deepEqual(errors,[]);
}


function archiveFiles(bytes){
  const files=new Map();
  for(let position=0;position+30<=bytes.length&&bytes.readUInt32LE(position)===0x04034b50;){
    const size=bytes.readUInt32LE(position+18),nameLength=bytes.readUInt16LE(position+26);
    const data=position+30+nameLength+bytes.readUInt16LE(position+28);
    files.set(bytes.toString('utf8',position+30,position+30+nameLength),bytes.subarray(data,data+size));
    position=data+size;
  }
  return files;
}

async function checkProjectArchive(page){
  const authored=[
    '\\documentclass{article}',
    '\\usepackage[inkscapepath={exports/}]{svg}',
    '\\usepackage{xr,fancyvrb,fontspec,iftex}',
    '\\usepackage{import,moreverb,datatool,pdfpages}',
    '\\usepackage[frozencache,cachedir=cache]{minted}',
    '\\ifLuaTeX',
    '\\setmainfont[Path=fonts/]{ArchiveLua.otf}',
    '\\else',
    '\\setmainfont[Path=fonts/]{ArchiveXe.otf}',
    '\\fi',
    '\\svgpath{{figures/}}',
    '\\NewDocumentCommand{\\unusedListing}{}{\\VerbatimInput{unreferenced.tex}}',
    '\\def\\archiveListing{\\VerbatimInput{examples/source.tex}}',
    '\\externaldocument[other-]{references/book}',
    '\\begin{document}',
    'Archive package check.',
    '',
    '\\input{section/drawing}',
    '\\includepdf[pages=2]{appendix/pages.pdf}',
    '\\import{part/}{chapter}',
    '\\DTLread[name=modern,format=csv]{data/modern.csv}',
    '\\DTLloadrawdb{raw}{data/raw.csv}',
    '\\DTLloaddb{scores}{data/scores.csv}',
    '\\verbatimtabinput[4]{code/example.tex}',
    '\\iffalse\\tcbinputlisting{listing file={unreachable.txt}}',
    '\\includegraphics{unreachable-image}',
    '\\else\\archiveListing\\fi',
    '\\end{document}',
    '',
  ].join('\n');
  const expected=new Map([
    ['part/chapter.tex','\\subimport{notes/}{detail}\r\n'],
    ['part/notes/detail.tex','Details\r\n'],
    ['data/modern.csv','id,value\r\n2,43\r\n'],
    ['data/raw.csv','id,value\r\n3,44\r\n'],
    ['data/scores.csv','id,value\r\n1,42\r\n'],
    ['code/example.tex','\\input{literal-only}\r\n'],
    ['section/drawing.tex','\\includesvg[inkscape=false]{diagram}\n'],
    ['appendix/pages.pdf','Selected PDF bytes'],
    ['figures/diagram.svg','<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['exports/diagram_svg-tex.pdf','Prepared PDF bytes'],
    ['exports/diagram_svg-tex.pdf_tex','\\includegraphics{diagram_svg-tex.pdf}\n'],
    ['examples/source.tex','\\input{not-a-dependency}\n'],
    ['references/book.aux','\\@input{parts/child.aux}\n'],
    ['references/parts/child.aux','\\newlabel{label}{{4}{1}}\n'],
    ['cache/example.highlight.minted','Frozen highlight bytes'],
    ['fonts/ArchiveLua.otf','Attached LuaLaTeX font bytes'],
    ['fonts/ArchiveXe.otf','Attached XeLaTeX font bytes'],
  ]);
  const scratch=await mkdtemp(join(tmpdir(),'lineae-package-archive-'));
  try{
    for(const [name,contents] of [...expected,['unused.txt','Unused']]){
      const path=join(scratch,name);
      await mkdir(dirname(path),{recursive:true});
      await writeFile(path,contents);
    }
    await page.locator('#file').setInputFiles({name:'archive.tex',mimeType:'text/plain',buffer:Buffer.from(authored)});
    await page.getByText('Archive package check.',{exact:true}).first().waitFor();
    await page.locator('button[data-group=files]').click();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('[data-tool=assets]').click()]);
    await picker.setFiles(scratch);
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download').click()]);
    const files=archiveFiles(await readFile(await download.path()));
    assert.deepEqual([...files.keys()].sort(),['archive.tex',...expected.keys()].sort());
    assert.equal(files.get('archive.tex').toString(),authored);
    for(const [name,contents] of expected)assert.equal(files.get(name).toString(),contents,name);
  }finally{
    const path=resolve(scratch);
    if(dirname(path)===resolve(tmpdir())&&basename(path).startsWith('lineae-package-archive-'))
      await rm(path,{recursive:true,force:true});
  }
}

async function checkProjectPackage(page,engine,url){
  await openEngineReference(page,url,engine);
  await setIndentOnSave(page,false);
  const main=['\\documentclass{article}','\\usepackage{localnotes}','\\begin{document}',
    '\\begin{noteBox}[Tip]{Title}','A result: \\aside{original}.','\\end{noteBox}','\\end{document}',''].join('\n');
  const style=['\\ProvidesPackage{localnotes}','\\DeclareOption{boxed}{}','\\ProcessOptions','\\newcommand{\\aside}[1]{\\textbf{#1}}',
    '\\newenvironment{noteBox}[2][Note]{#1 #2}{}','\\endinput',''].join('\n');
  await page.evaluate(async files=>{
    const store=await navigator.storage.getDirectory();
    const folder=await store.getDirectoryHandle('package-'+files[2],{create:true});
    for(const [name,text] of [['main.tex',files[0]],['localnotes.sty',files[1]]]){
      const file=await folder.getFileHandle(name,{create:true}),writer=await file.createWritable();
      await writer.write(text);await writer.close();
    }
    window.showDirectoryPicker=async()=>folder;
    document.querySelector('#project-open').click();
  },[main,style,engine]);
  await page.locator('.project-file[data-path="main.tex"][aria-current=true]').waitFor({state:'attached'});
  await editObject(page,'Arguments','\\aside{original}',[['Argument 1','changed']]);
  const edited=main.replace('{original}','{changed}');
  await checkSource(page,edited);
  await editObject(page,'Arguments','\\begin{noteBox}',[['Argument 2','Revised']]);
  const revised=edited.replace('{Title}','{Revised}');
  await checkSource(page,revised);
  const body=page.locator('.document-page .ProseMirror');
  await body.press('ControlOrMeta+z');
  await checkSource(page,edited);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,revised);
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const manager=page.getByRole('dialog',{name:'Packages'});
  await manager.getByRole('combobox',{name:'Common options',exact:true}).selectOption('boxed');
  await manager.getByRole('button',{name:'Apply options'}).click();
  await manager.locator('.module-caption button').click();
  const opted=revised.replace('\\usepackage{localnotes}','\\usepackage[boxed]{localnotes}');
  await checkSource(page,opted);
  await body.press('ControlOrMeta+z');
  await checkSource(page,revised);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,opted);
}

async function checkProjectVerbatim(page,engine,url){
  await openEngineReference(page,url,engine);
  await setIndentOnSave(page,false);
  const main='\\documentclass{article}\n\\usepackage{fancyvrb}\n'+
    '\\DefineVerbatimEnvironment{samplecode}{Verbatim}{fontsize=\\small}\n'+
    '\\begin{document}\n\\input{child}\n\\end{document}\n';
  const child='\\input{listing}\r\n';
  const listing='\\begin{samplecode}\r\n\\input{literal-text}\r\n\\end{samplecode}\r\n';
  await page.evaluate(async files=>{
    const store=await navigator.storage.getDirectory();
    const folder=await store.getDirectoryHandle('project-verbatim',{create:true});
    for(const [name,text] of files){
      const handle=await folder.getFileHandle(name,{create:true}),writer=await handle.createWritable();
      await writer.write(text);await writer.close();
    }
    window.showDirectoryPicker=async()=>folder;
    window.readProjectVerbatim=async name=>(await (await folder.getFileHandle(name)).getFile()).text();
  },[['main.tex',main],['child.tex',child],['listing.tex',listing]]);
  await page.evaluate(()=>document.querySelector('#project-open').click());
  const code=page.locator('[data-file-path="listing.tex"] pre code');
  await code.waitFor();
  await page.evaluate(()=>document.querySelector('.project-file[data-path="child.tex"]').click());
  await page.locator('.project-file[data-path="child.tex"][aria-current=true]').waitFor({state:'attached'});
  await code.waitFor();
  assert.equal(await page.locator('.document-page .ProseMirror').getAttribute('data-paragraph-profile'),engine);
  assert.equal(await code.textContent(),'\\input{literal-text}');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' revised');
  const save=async expected=>{
    await page.locator('#project-explorer').evaluate(panel=>{
      window.verbatimSaveComplete=false;
      const observer=new MutationObserver(records=>{
        if(panel.getAttribute('aria-busy')==='false'&&records.some(record=>record.oldValue==='true')){
          observer.disconnect();
          window.verbatimSaveComplete=true;
        }
      });
      observer.observe(panel,{attributeFilter:['aria-busy'],attributeOldValue:true});
    });
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>window.verbatimSaveComplete);
    assert.equal(await page.locator('#project-explorer > [role=status]').textContent(),'Saved');
    assert.equal(await page.evaluate(()=>window.readProjectVerbatim('listing.tex')),expected);
    assert.equal(await page.evaluate(()=>window.readProjectVerbatim('child.tex')),child);
    assert.equal(await page.evaluate(()=>window.readProjectVerbatim('main.tex')),main);
  };
  const changed=listing.replace('{literal-text}','{literal-text} revised');
  await save(changed);
  await page.keyboard.press('ControlOrMeta+z');
  await save(listing);
  await page.keyboard.press('ControlOrMeta+y');
  await save(changed);
}

async function checkCaptionOnly(page,engine,url,placement='fixed'){
  await openEngineReference(page,url,engine);
  const original=String.raw`\documentclass{article}
\usepackage[letterpaper,margin=1in]{geometry}
\usepackage{float}
\begin{document}
Before paragraph.

\begin{figure}[H]
\centering
% Caption without a graphic
\caption[Short caption]{Original caption}
\label{fig:caption}
\end{figure}

After paragraph.
\end{document}
`;
  let source=original;
  if(placement==='top')source=source.replace('Before paragraph.','\\section{Entry}\nBefore paragraph.')
    .replace('figure}[H]','figure}[t]');
  const titled=placement==='titled-bottom'||placement==='titled-dated-bottom';
  if(titled){
    const date=placement==='titled-dated-bottom'?'Dateword':'';
    source=source.replace('\\begin{document}',
      '\\title{Sample title}\n\\author{}\n\\date{'+date+'}\n\\begin{document}\n\\maketitle')
      .replace('figure}[H]','figure}[b]');
  }
  await page.locator('#file').setInputFiles({name:'caption-only.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  const body=page.locator('.document-page .ProseMirror');
  const figure=body.locator('figure.document-image');
  const caption=figure.locator('.document-caption-text');
  await caption.waitFor();
  assert.equal(await caption.textContent(),'Original caption',engine);
  assert.equal(await figure.locator('.document-image-frame').isVisible(),false);
  assert.equal(await figure.locator('.document-image-locate').isVisible(),false);
  assert.equal(await figure.getAttribute('data-caption-numbered'),'true');
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForFunction(()=>document.querySelector('figure figcaption')?.style.getPropertyValue('--caption-ink-shift'));
  const anchors=await body.evaluate(node=>{
    const sheet=document.querySelector('.document-sheet'),width=parseFloat(getComputedStyle(sheet).width);
    const bp=.75*width/sheet.getBoundingClientRect().width;
    const baseline=text=>{
      const range=new Range();
      range.selectNodeContents(text.firstChild);
      const live=range.getBoundingClientRect(),style=getComputedStyle(text);
      const sample=document.createElement('span'),mark=document.createElement('i');
      sample.style.cssText='position:fixed;top:0;left:0;visibility:hidden;white-space:pre';
      sample.style.zoom=String(text.currentCSSZoom||1);
      for(const key of ['fontFamily','fontWeight','fontStyle','fontSize','lineHeight'])sample.style[key]=style[key];
      mark.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      sample.append(text.textContent,mark);document.body.append(sample);
      range.selectNodeContents(sample.firstChild);
      const correction=mark.getBoundingClientRect().top-range.getBoundingClientRect().top;
      sample.remove();
      return live.top+correction;
    };
    const origin=sheet.getBoundingClientRect().top;
    return [node.querySelector('p'),node.querySelector('.document-caption-text'),node.querySelector('p:last-of-type')]
      .map(value=>(baseline(value)-origin)*bp);
  });
  // Baselines from the matching XeLaTeX/LuaLaTeX shipout fixtures.
  if(placement==='top'){
    assert.ok(anchors[1]<anchors[0],engine+' orders a top float before running text');
    assert.ok(Math.abs(anchors[1]-88.986)<1,engine+' top float baseline '+anchors[1]);
    return;
  }
  if(titled){
    assert.ok(anchors[1]>anchors[2],engine+' orders a bottom float after text on the title sheet');
    assert.ok(Math.abs(anchors[1]-717.897)<1,engine+' bottom float baseline '+anchors[1]);
    const [first,last]=placement==='titled-dated-bottom'?[211.477,223.432]:[189.559,201.514];
    assert.ok(Math.abs(anchors[0]-first)<1,engine+' first baseline after the title '+anchors[0]);
    assert.ok(Math.abs(anchors[2]-last)<1,engine+' second baseline after the title '+anchors[2]);
    return;
  }
  assert.ok(Math.abs((anchors[1]-anchors[0])-31.99)<1,engine+' caption baseline distance '+(anchors[1]-anchors[0]));
  assert.ok(Math.abs((anchors[2]-anchors[0])-57.952)<1,engine+' following paragraph baseline distance '+(anchors[2]-anchors[0]));
  await caption.click();
  await caption.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText(' revised');
  await body.getByText('After paragraph.',{exact:true}).click();
  const expected=original.replace('Original caption','Original caption revised');
  await checkSource(page,expected);
  await body.evaluate(node=>node.editor.commands.undo());
  await checkSource(page,original);
  await body.evaluate(node=>node.editor.commands.redo());
  await checkSource(page,expected);
}

async function checkPackageBoundaries(page,engine,url,all=false){
  await openEngineReference(page,url,engine);
  const {commonPackageSpecimens}=await import('./fixtures/common-package-specimens.mjs');
  // These two inputs exercise preservation only. Neither provider ships with the tests.
  const missing={
    ibltext:{body:'\\begin{lecture}\nExample % preserved\n\\end{lecture}'},
    programsp:{body:'\\normalbaroutside P980 中文 English mixed 123'},
  };
  const names=all?Object.keys(commonPackageSpecimens):['algorithmicx','algpseudocode','algorithm2e','algorithm'];
  names.push(...Object.keys(missing));
  for(const name of names){
    if(name==='xeCJK'&&engine!=='xelatex')continue;
    const {documentClass='article',before,opt,setup,body}=commonPackageSpecimens[name]??missing[name];
    const marker='After '+name+'.';
    const load='\\usepackage'+(opt?'['+opt+']':'')+'{'+name+'}';
    const original=['\\documentclass{'+documentClass+'}',before,load,setup,'\\begin{document}',
      body,'',marker,'\\end{document}',''].filter(line=>line!==undefined).join('\n');
    await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    const editor=page.locator('.document-page .ProseMirror').first();
    await editor.getByText(marker,{exact:true}).first().click();
    assert.equal(await editor.getAttribute('data-paragraph-profile'),engine,name);
    if(all&&process.argv.includes('--inspect-views')){
      // A boundary edit alone says nothing about what was painted. Report
      // observations separately, including intentional verbatim material.
      const observation=await editor.evaluate(el=>({
        visibleCommands:[...new Set(el.innerText.match(/\\[a-zA-Z@]+/g)??[])],
        math:[...el.querySelectorAll('math-field')].map(f=>({
          source:f.value,errors:f.errors.map(({code,arg})=>({code,arg})),
        })),
        previews:[...el.querySelectorAll('[data-package-preview]')].map(e=>e.dataset.packagePreview),
        protectedBlocks:el.querySelectorAll('[data-raw]').length,
        protectedSpans:el.querySelectorAll('[data-raw-inline]').length,
      }));
      console.log('VIEW',JSON.stringify({engine,name,preservationOnly:Object.hasOwn(missing,name),...observation}));
    }
    await editor.press('End');
    await page.keyboard.insertText(' Edited.');
    const expected=original.replace(marker,marker+' Edited.');
    await checkSource(page,expected);
    await editor.press('ControlOrMeta+z');
    await checkSource(page,original);
    await editor.press('ControlOrMeta+Shift+z');
    await checkSource(page,expected);
  }
}

async function checkLibraries(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{tikz}','\\usetikzlibrary{calc, fit}',
    '\\tikzset{every node/.style={draw}}','\\begin{document}','Library probe.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'libraries.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  await body.getByText('Library probe.',{exact:true}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const manager=page.getByRole('dialog',{name:'Packages'});
  await manager.locator('button.module-choice').filter({hasText:'tikz'}).first().click();
  const picker=manager.getByRole('combobox',{name:'Add library'});
  assert.equal(await picker.locator('option[value=calc]').evaluate(option=>option.disabled),true);
  await picker.selectOption('positioning');
  assert.equal(await manager.getByLabel('Library names',{exact:true}).inputValue(),'calc, fit,positioning');
  await manager.getByRole('button',{name:'Apply options'}).click();
  await manager.locator('.module-caption button').click();
  await checkSource(page,original.replace('calc, fit','calc, fit,positioning'));
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
}

async function checkArguments(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{mathtools}',
    '\\DeclarePairedDelimiter{\\norm}{\\lVert}{\\rVert}',
    '\\DeclarePairedDelimiterX{\\inner}[2]{\\langle}{\\rangle}{#1,#2}',
    '\\NewDocumentCommand{\\vectorpair}{t! D<>{z} r() +m}{#2/#3/#4}',
    '\\begin{document}','Result $\\norm*{x+y}$ and $\\norm[\\Big]{z}$.','',
    'Pair $\\inner*{a}{b}$ and \\vectorpair!<a>(b){c}.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'paired.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  await body.getByText('Result',{exact:false}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const tab=page.locator('dialog#document-objects[open]');
  await tab.getByRole('button',{name:'Arguments',exact:true}).click();
  const choose=name=>tab.locator('button.module-choice').filter({hasText:name}).first().click();
  await choose('\\vectorpair');
  assert.equal(await tab.getByRole('checkbox',{name:'Include !'}).isChecked(),true);
  assert.equal(await tab.getByLabel('Argument 3',{exact:true}).inputValue(),'b');
  await choose('\\inner');
  assert.equal(await tab.getByLabel('Argument 2',{exact:true}).inputValue(),'b');
  await choose('\\norm*');
  const size=tab.getByRole('combobox',{name:'Delimiter size',exact:true});
  assert.equal(await size.inputValue(),'*');
  await size.selectOption('\\bigg');
  await tab.getByLabel('Expression',{exact:true}).fill('a_{n+1}');
  await tab.locator('button[type=submit]').click();
  assert.equal(await tab.locator('.module-status:not([hidden])').count(),0);
  await tab.locator('.module-caption button').click();
  const edited=original.replace('\\norm*{x+y}','\\norm[\\bigg]{a_{n+1}}');
  await checkSource(page,edited);
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,edited);
}

async function checkLoadToggle(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=['\\documentclass{article}','\\usepackage{amsmath,',' amssymb}[2000/01/01] % keep',
    '\\begin{document}','Load toggle.','\\end{document}',''].join('\n');
  await page.locator('#file').setInputFiles({name:'toggle.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror').first();
  await body.getByText('Load toggle.',{exact:true}).first().waitFor();
  const manager=page.getByRole('dialog',{name:'Packages'});
  const disabled=original.replace('\\usepackage','%\\usepackage').replace(' amssymb','% amssymb');
  for(const [label,expected] of [['Disable group',disabled],['Enable group',original]]){
    await page.locator('button[data-group=modules]').click();
    await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
    await manager.locator('button.module-choice').filter({hasText:'amssymb'}).click();
    await manager.getByRole('button',{name:label,exact:true}).click();
    await manager.locator('.module-caption button').click();
    await checkSource(page,expected);
  }
  await body.press('ControlOrMeta+z');
  await checkSource(page,disabled);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,original);
}

async function checkAuthors(page,engine,url){
  await openEngineReference(page,url,engine);
  const text=['\\documentclass{article}','\\usepackage{authblk}','\\title{Atlas}',
    '\\author[1]{Alice} % retain','\\author[2]{Bo}',
    '\\affil[1]{Analysis}','\\affil[2]{Geometry}','\\begin{document}',
    'Author test.','\\end{document}',''].join('\n');
  await page.locator('#file').setInputFiles({name:'authors.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
  const editor=page.locator('.document-page .ProseMirror').first();
  await editor.getByText('Author test.',{exact:true}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Document Setup',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Document Setup'});
  const authors=dialog.getByRole('textbox',{name:'Author',exact:true});
  assert.equal(await authors.count(),2);
  await authors.first().fill('A. Smith');
  await dialog.getByRole('textbox',{name:'Affiliation',exact:true}).last().fill('Topology');
  await dialog.getByRole('button',{name:'Add author',exact:true}).click();
  assert.ok(await authors.last().evaluate(node=>document.activeElement===node));
  await authors.last().fill('Carol');
  await dialog.getByRole('textbox',{name:'Mark',exact:true}).last().fill('1,2');
  await dialog.getByRole('button',{name:'Save document properties'}).click();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  const changed=text.replace('Alice','A. Smith').replace('Geometry','Topology')
    .replace('\\begin{document}','\\author[1,2]{Carol}\n\\begin{document}');
  await checkSource(page,changed);
  await editor.press('ControlOrMeta+z');
  await checkSource(page,text);
  await editor.press('ControlOrMeta+Shift+z');
  await checkSource(page,changed);
}

async function checkPackageArguments(page,engine,url){
  await openEngineReference(page,url,engine);
  const text=['\\documentclass{article}','\\usepackage{wrapfig,dashrule,bigdelim,nth,makebox}',
    '\\begin{document}','\\begin{wrapfigure}[4]{r}{32mm}','\\centering Text','\\end{wrapfigure}',
    'An example. \\nth{21} place.','','\\hdashrule[1pt][c]{4cm}{1pt}{3pt 1pt}',
    '','\\makebox*{Source}[l]{Caption}','','\\end{document}',''].join('\n');
  await page.locator('#file').setInputFiles({name:'positions.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
  const body=page.locator('.document-page .ProseMirror').first();
  await body.getByText('An example.',{exact:false}).first().waitFor();
  let current=text;
  for(const [row,field,old,value] of [
    ['\\begin{wrapfigure}','Wrap width','32mm','35mm'],
    ['\\hdashrule','Dash pattern','3pt 1pt','2pt 2pt'],
    ['\\makebox*','Reference','Source','Comparison'],
    ['\\nth{21}','Number','21','23'],
  ]){
    await editObject(page,'Arguments',row,[[field,value]]);
    const changed=current.replace('{'+old+'}','{'+value+'}');
    await checkSource(page,changed);
    await body.press('ControlOrMeta+z');
    await checkSource(page,current);
    await body.press('ControlOrMeta+Shift+z');
    await checkSource(page,changed);
    current=changed;
  }
}

async function checkReferenceDefinitions(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=['\\documentclass{article}','\\usepackage{index}',
    '\\newindex{people}{pdx}{pnd}{People} % keep','\\begin{document}',
    'Index sample.','\\end{document}',''].join('\n');
  await page.locator('#file').setInputFiles({name:'names.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror').first();
  await body.getByText('Index sample.',{exact:true}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const manager=page.getByRole('dialog',{name:'Packages'});
  await manager.locator('summary').filter({hasText:'people'}).click();
  assert.equal(await manager.getByLabel('Index key',{exact:true}).isEditable(),false);
  await manager.getByLabel('Title',{exact:true}).fill('Authors');
  await manager.getByRole('button',{name:'Apply options'}).click();
  await manager.locator('.module-caption button').click();
  const expected=original.replace('{People}','{Authors}');
  await checkSource(page,expected);
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,expected);
}

async function checkLoadFlags(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage[arrowdel, uprightdiff ,notrig]{physics} % keep',
    '\\usepackage[leqno,reqno]{amsmath}',
    '\\begin{document}','Options test.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'flags.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror').first();
  await body.getByText('Options test.',{exact:true}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const manager=page.getByRole('dialog',{name:'Packages'});
  const combo=name=>manager.getByRole('combobox',{name,exact:true});
  const choose=name=>manager.locator('button.module-choice').filter({hasText:name}).first().click();
  await choose('amsmath');
  assert.equal(await combo('Equation numbers').count(),0);
  assert.deepEqual(await manager.getByLabel('Option',{exact:true}).evaluateAll(rows=>rows.map(input=>input.value)),['leqno','reqno']);
  await choose('physics');
  assert.equal(await combo('Nabla').inputValue(),'arrowdel');
  await combo('Differential d').selectOption('italicdiff');
  await combo('Trigonometric functions').selectOption('');
  await manager.getByRole('button',{name:'Edit TeX options'}).click();
  const raw=manager.getByRole('textbox',{name:'Load options'});
  assert.equal(await raw.inputValue(),'arrowdel, italicdiff ');
  await raw.fill('italicdiff, trig');
  await manager.getByRole('button',{name:'Use option rows'}).click();
  assert.equal(await combo('Nabla').inputValue(),'');
  assert.equal(await combo('Trigonometric functions').inputValue(),'trig');
  await combo('Nabla').selectOption('bolddel');
  await manager.getByRole('button',{name:'Apply options'}).click();
  await manager.locator('.module-caption button').click();
  await checkSource(page,original.replace('arrowdel, uprightdiff ,notrig','italicdiff, trig,bolddel'));
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
}

async function checkBooktabs(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{booktabs}','\\begin{document}',
    '\\begin{table}','\\small','\\begin{tabular}{ll}','\\toprule[2pt]','First&B\\\\',
    '\\midrule[1pt]','Last&D\\\\','\\bottomrule[3pt]','\\end{tabular}','\\end{table}',
    '','After.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'booktabs.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  const table=body.locator('table[data-booktabs]').first();
  await table.waitFor();
  const widths=()=>table.evaluate(node=>[...node.rows].map(row=>getComputedStyle(row.cells[0]).backgroundSize));
  assert.equal((await table.locator('tr').first().locator('td,th').first().textContent()).trim(),'First');
  const before=await widths();
  assert.match(before[0],/2\.65\d+px/);
  assert.match(before[1],/1\.32\d+px.*3\.98\d+px/);
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const tab=page.locator('dialog#document-objects[open]');
  await tab.getByRole('button',{name:'Arguments',exact:true}).click();
  await tab.locator('button.module-choice').filter({hasText:'\\midrule'}).first().click();
  await tab.getByLabel('Rule thickness',{exact:true}).fill('2pt');
  await tab.locator('button[type=submit]').click();
  await tab.locator('.module-caption button').click();
  const edited=original.replace('\\midrule[1pt]','\\midrule[2pt]');
  await checkSource(page,edited);
  assert.match((await widths())[1],/2\.65\d+px.*3\.98\d+px/);
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
  assert.deepEqual(await widths(),before);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,edited);
}

async function checkScaledObjects(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{scalerel,steinmetz,orcidlink}','\\begin{document}',
    'Proof $\\scalerel*{X}{Y}+\\phase[1]{30}$.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'scaled.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  await body.getByText('Proof',{exact:false}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const tab=page.locator('dialog#document-objects[open]');
  await tab.getByRole('button',{name:'Arguments',exact:true}).click();
  const choose=command=>tab.locator('button.module-choice').filter({hasText:command}).first().click();
  await choose('\\scalerel');
  await tab.getByLabel('Maximum width',{exact:true}).fill('8pt');
  await tab.getByRole('checkbox',{name:'Hide reference'}).uncheck();
  await tab.locator('button[type=submit]').click();
  await choose('\\phase');
  await tab.getByRole('combobox',{name:'Math style',exact:true}).selectOption('2');
  await tab.locator('button[type=submit]').click();
  await tab.locator('.module-caption button').click();
  const scaled=original.replace('\\scalerel*','\\scalerel[8pt]');
  const edited=scaled.replace('\\phase[1]','\\phase[2]');
  await checkSource(page,edited);
  await body.press('ControlOrMeta+z');
  await checkSource(page,scaled);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,edited);
}

async function checkOrderedDerivatives(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{physics}','\\begin{document}',
    'Flux $\\pdv[2]{f}{x}$ and $\\dv[2]{u}{t}+\\fdv[3]{F}{v}$, $\\pdv{u}{x}{y}$.',
    '\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'derivatives.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  await body.getByText('Flux',{exact:false}).first().waitFor();
  const fields=body.locator('math-field');
  await fields.nth(2).waitFor();
  const values=await fields.evaluateAll(list=>list.map(f=>[f.getValue('latex-expanded'),f.errors]));
  assert.deepEqual(values,[
    ['\\frac{\\partial^2f}{\\partial x^2}',[]],
    ['\\frac{\\mathrm{d}^2u}{\\mathrm{d}t^2}+\\frac{\\delta^3F}{\\delta v^3}',[]],
    ['\\frac{\\partial^2u}{\\partial x\\partial y}',[]],
  ]);
  const field=fields.first();
  await field.click();
  const selectGlyph=letter=>field.evaluate((f,letter)=>{
    const end=Array.from({length:f.lastOffset},(_,i)=>i+1).find(i=>f.getValue(i-1,i)===letter);
    if(!end)throw Error('Missing glyph '+letter);
    f.selection={ranges:[[end-1,end]],direction:'forward'};
  },letter);
  // The same optional order controls both powers. An edit to just one
  // copy must not leave a different expression on the screen.
  await selectGlyph('2');
  await page.keyboard.type('3');
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('ambiguous'));
  assert.equal(await field.evaluate(f=>f.getValue('latex-expanded')),values[0][0]);
  await selectGlyph('f');
  await page.keyboard.type('g');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex==='\\pdv[2]{g}{x}');
  const edited=original.replace('{f}','{g}');
  await checkSource(page,edited);
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,edited);
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+C');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex.endsWith('+C'));
  await checkSource(page,edited.replace('{g}{x}$','{g}{x}+C$'));
}

async function checkPhysics(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{physics}','\\begin{document}',
    'Flux $\\pdv{f}{x}{y}+\\qty|x+{a|b}|$.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'physics.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  await body.getByText('Flux',{exact:false}).first().waitFor();
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const tab=page.locator('dialog#document-objects[open]');
  await tab.getByRole('button',{name:'Arguments',exact:true}).click();
  const choose=name=>tab.locator('button.module-choice').filter({hasText:name}).first().click();
  await choose('\\pdv');
  const form=tab.getByRole('combobox',{name:'Derivative form',exact:true});
  assert.equal(await form.inputValue(),'mixed');
  assert.equal(await tab.getByLabel('Second variable',{exact:true}).inputValue(),'y');
  await form.selectOption('function');
  await tab.getByLabel('Order',{exact:true}).fill('2');
  await tab.locator('button[type=submit]').click();
  await choose('\\qty');
  await tab.getByRole('combobox',{name:'Delimiters',exact:true}).selectOption('()');
  await tab.getByRole('combobox',{name:'Delimiter size',exact:true}).selectOption('\\Big');
  await tab.getByLabel('Expression',{exact:true}).fill('x+y');
  await tab.locator('button[type=submit]').click();
  await tab.locator('.module-caption button').click();
  const first=original.replace('\\pdv{f}{x}{y}','\\pdv[2]{f}{x}');
  const second=first.replace('\\qty|x+{a|b}|','\\qty\\Big(x+y)');
  await checkSource(page,second);
  await body.press('ControlOrMeta+z');
  await checkSource(page,first);
  await body.press('ControlOrMeta+z');
  await checkSource(page,original);
  await body.press('ControlOrMeta+Shift+z');
  await checkSource(page,first);
}

async function checkScriptAlphabet(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{mathrsfs}','\\begin{document}',
    'Script $\\mathscr{A}$, $\\scriptstyle\\mathscr{A}$, $\\scriptscriptstyle\\mathscr{A}$.',
    '\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'script.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  const fields=body.locator('math-field');
  const widths=[];
  for(const [i,face] of ['Ten','Seven','Five'].entries()){
    const glyph=fields.nth(i).locator('[style*="Lineae Script '+face+'"]').first();
    await glyph.waitFor({timeout:5000});
    widths.push(await glyph.evaluate(node=>node.getBoundingClientRect().width+parseFloat(getComputedStyle(node).marginRight)));
  }
  for(const [index,wd] of [10.31778,7.90302,6.47838].entries())
    assert.ok(Math.abs(widths[index]/widths[0]-wd/10.31778)<0.004,engine+' '+widths);
  const field=fields.first();
  await field.click();
  await field.locator('[style*="Lineae Script Ten"]').first().waitFor();
  await body.getByText('Script',{exact:false}).first().click({position:{x:4,y:5}});
  await checkSource(page,original);
}

async function checkDefaultQuotes(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\usepackage{csquotes}','\\begin{document}',
    'See \\enquote {Example} there.','','\\begin{enumerate}',
    '\\item Read \\enquote*{Second} below.','\\item One more item.',
    '\\end{enumerate}','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'default-quotes.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  const label=body.locator('[data-raw-inline-label]');
  await label.last().waitFor();
  assert.deepEqual(await label.allTextContents(),['“Example”','‘Second’'],engine);
  const item=body.locator('ol li p').first();
  await item.click();
  await item.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText(' Revised.');
  const edited=original.replace('below.','below. Revised.');
  await checkSource(page,edited);
  await body.evaluate(node=>node.editor.commands.undo());
  await checkSource(page,original);
  await body.evaluate(node=>node.editor.commands.redo());
  await checkSource(page,edited);
}

async function checkKernelSigns(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\begin{document}','End at \\S','','\\begin{enumerate}',
    '\\item Read \\P{} below.','\\item Leave the next item untouched.',
    '\\end{enumerate}','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'kernel-signs.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  const end=body.locator('p').filter({hasText:'End at §'});
  await end.waitFor();
  assert.equal(await body.locator('ol li p').first().textContent(),'Read ¶ below.',engine);
  await end.click();
  await body.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText('word');
  const edited=original.replace('\\S','\\S{}word');
  await checkSource(page,edited);
  await body.evaluate(node=>node.editor.commands.undo());
  await checkSource(page,original);
  await body.evaluate(node=>node.editor.commands.redo());
  await checkSource(page,edited);
  await end.click();
  await body.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  for(let i=0;i<4;i++)await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  await checkSource(page,original.replace('\\S','word'));
}

async function checkBibliographyStyle(page,engine,url){
  await openEngineReference(page,url,engine);
  const declaration='\\bibliographystyle {unsrt} % Retain this spelling';
  const original=['\\documentclass{article}','\\begin{document}','First paragraph.','',
    declaration,'','Second paragraph.','\\end{document}',''].join('\n');
  await page.locator('#file').setInputFiles({name:'bibliography-style.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror');
  const style=body.locator('[data-layout-command]');
  await style.waitFor({state:'attached'});
  assert.equal(await style.getAttribute('data-layout-command'),declaration,engine);
  assert.equal(await style.isVisible(),false,engine+' lays out the style without a box');
  await page.evaluate(()=>document.fonts.ready);
  const distance=await body.evaluate(node=>{
    const [first,last]=node.querySelectorAll('p');
    const sheet=document.querySelector('.document-sheet');
    const scale=sheet.getBoundingClientRect().width/parseFloat(getComputedStyle(sheet).width);
    return (last.getBoundingClientRect().top-first.getBoundingClientRect().top)*.75/scale;
  });
  assert.ok(Math.abs(distance-11.955)<1,engine+' paragraph spacing around the style '+distance);
  const last=body.getByText('Second paragraph.',{exact:true});
  await last.click();
  await last.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText(' Revised.');
  const changed=original.replace('Second paragraph.','Second paragraph. Revised.');
  await checkSource(page,changed);
  await body.evaluate(node=>node.editor.commands.undo());
  await checkSource(page,original);
  await body.evaluate(node=>node.editor.commands.redo());
  await checkSource(page,changed);
}

async function checkPageBreakPriority(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=[
    '\\documentclass{article}','\\begin{document}','Before paragraph.','','\\pagebreak[2]','',
    'After paragraph.','\\end{document}','',
  ].join('\n');
  await page.locator('#file').setInputFiles({name:'optional-pagebreak.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const paper=page.locator('.document-page'), body=paper.locator('.ProseMirror');
  await body.locator('[data-layout-command]').waitFor({state:'attached'});
  assert.equal(await body.locator('[data-layout-command]').getAttribute('data-layout-command'),'\\pagebreak[2]');
  assert.equal(await body.locator('[data-page-break]').count(),0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await paper.getAttribute('data-page-count'),'1',engine);
  await checkSource(page,original);
  const required=original.replace('[2]','[4]');
  await page.locator('#file').setInputFiles({name:'mandatory-pagebreak.tex',mimeType:'text/plain',buffer:Buffer.from(required)});
  const marker=body.locator('[data-page-break]');
  await marker.waitFor({state:'attached'});
  assert.equal(await marker.getAttribute('data-page-break-source'),'\\pagebreak[4]');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount==='2');
  await checkSource(page,required);
}

async function checkBodyTitle(page,engine,url){
  await openEngineReference(page,url,engine);
  const original=String.raw`\documentclass{article}
\begin{document}
\title{Body title}
\author{Example author}
\date{}
\maketitle

Reference paragraph.
\end{document}
`;
  await page.locator('#file').setInputFiles({name:'body-title.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
  const body=page.locator('.document-page .ProseMirror').filter({hasText:'Reference paragraph.'});
  await body.getByText('Reference paragraph.',{exact:true}).waitFor();
  const title=page.locator('#document-meta .doc-title');
  assert.equal(await title.textContent(),'Body title',engine);
  await title.click();
  await title.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText(' revised');
  await title.press('Control+Shift+j');
  const source=async()=>{
    await page.locator('[data-source-mode=source]').click();
    const text=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
    await page.locator('[data-source-mode=body]').click();
    return text;
  };
  const edited=original.replace('Body title','Body title revised');
  assert.equal(await source(),edited,engine+' edits the declaration in place');
  await body.evaluate(node=>node.editor.commands.undo());
  assert.equal(await title.textContent(),'Body title');
  assert.equal(await source(),original,engine+' undo restores the exact source');
  await body.evaluate(node=>node.editor.commands.redo());
  assert.equal(await source(),edited,engine+' redo restores only the title edit');
}

async function checkColumnFootnotes(page,engine,url,sections=false,projectBreak=null){
  await openEngineReference(page,url,engine);
  const body=sections?[
    '\\noindent Starttext starts the sheet.\\par','\\section{Left}',
    '\\noindent Leadalpha\\footnote{Firstfootnote has some words.}.\\par',
    '\\newpage','\\noindent Starttext starts the column.\\par','\\section{Right}',
  ]:[
    '\\noindent Leadalpha\\footnote{Firstfootnote has some words.}.\\par',
    ...Array.from({length:13},()=>'\\noindent Mediumnote on a line.\\par'),
  ];
  const original=[
    '\\documentclass[twocolumn]{article}',
    '\\usepackage[paperwidth=250pt,paperheight='+(sections?202:180)+'pt,left=20pt,right=20pt,top=20pt,bottom=20pt]{geometry}',
    '\\setlength{\\columnsep}{14pt}','\\pagestyle{empty}','\\begin{document}',
    ...body,
    '\\noindent Tailbeta\\footnote{Secondfootnote has other words.}.',
    '\\end{document}','',
  ].join('\n');
  let main,child;
  if(projectBreak){
    await setIndentOnSave(page,false);
    const from=original.indexOf('\\newpage');
    main=original.slice(0,from)+'\\input{child}\n\\end{document}\n';
    child=original.slice(from,original.indexOf('\\end{document}',from))
      .replace('\\newpage',projectBreak).replaceAll('\n','\r\n');
    await page.evaluate(async({main,child})=>{
      const storage=await navigator.storage.getDirectory();
      const folder=await storage.getDirectoryHandle('column-footnotes',{create:true});
      for(const [name,source] of [['main.tex',main],['child.tex',child]]){
        const writer=await (await folder.getFileHandle(name,{create:true})).createWritable();
        await writer.write(source);
        await writer.close();
      }
      window.showDirectoryPicker=async()=>folder;
      window.readColumnSource=async name=>(await (await folder.getFileHandle(name)).getFile()).text();
      document.querySelector('#project-open').click();
    },{main,child});
    await page.locator('.project-file[data-path="main.tex"][aria-current=true]').waitFor({state:'attached'});
    await page.locator('[data-file-path="child.tex"] h1').waitFor({state:'attached'});
  }else{
    await page.locator('#file').setInputFiles({name:'column-footnotes.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='column-footnotes.tex');
  }
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.floatConvergence==='stable'&&
    [...document.querySelectorAll('.page-footnotes')].some(layer=>layer.textContent.includes('Secondfootnote')));
  await page.evaluate(()=>document.fonts.ready);
  const layout=await page.evaluate(({sections,projectBreak})=>{
    const paper=document.querySelector('.document-page');
    const sheets=[...paper.querySelectorAll('.document-sheet')];
    const rects=sheets.map(sheet=>sheet.getBoundingClientRect());
    const scale=.75*parseFloat(getComputedStyle(sheets[0]).width)/rects[0].width;
    const measure=box=>{
      const page=rects.findIndex(rect=>rect.top<=box.top&&box.top<rect.bottom);
      const rect=rects[page];
      return {page,x:(box.left-rect.left)*scale,y:(box.top-rect.top)*scale,width:box.width*scale};
    };
    const position=(selector,word)=>{
      const nodes=[...paper.querySelectorAll(selector)];
      const node=nodes.find(el=>el.textContent.includes(word));
      const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
      for(let text=walker.nextNode();text;text=walker.nextNode()){
        const index=text.data.indexOf(word);
        if(index<0)continue;
        const range=document.createRange();
        range.setStart(text,index);range.setEnd(text,index+word.length);
        const box=range.getBoundingClientRect();
        return measure(box);
      }
      throw new Error('Missing fixture word');
    };
    return {pages:Number(paper.dataset.pageCount),areas:paper.querySelectorAll('.page-footnotes').length,
      start:position('.ProseMirror p','Leadalpha'),end:position('.ProseMirror p','Tailbeta'),
      first:position('.page-footnote','Firstfootnote'),second:position('.page-footnote','Secondfootnote'),
      ...(sections&&{top:position('.ProseMirror p','Starttext'),
        leftHeading:position('.ProseMirror h1','Left'),rightHeading:position('.ProseMirror h1','Right')}),
      ...(projectBreak&&{boundary:measure(paper.querySelector('.project-file-separator[data-source-path="child.tex"]').getBoundingClientRect()),
        childTop:measure(paper.querySelector('[data-file-path="child.tex"] p').getBoundingClientRect())})};
  },{sections,projectBreak});
  const clearsPage=projectBreak==='\\clearpage';
  assert.equal(layout.pages,clearsPage?2:1,engine);
  assert.equal(layout.end.page,clearsPage?1:0,engine);
  assert.equal(layout.areas,2,engine);
  // Native Xe and Lua register the same column widths and baselines.
  assert.ok(Math.abs(layout.end.x-(clearsPage?19.925:131.507))<.2,engine+' places the right column at the authored stride');
  if(sections){
    assert.ok(Math.abs(layout.leftHeading.x-42.348)<.3&&Math.abs(layout.rightHeading.x-(clearsPage?42.348:153.930))<.3,
      engine+' places numbered headings in the intended columns');
    assert.ok(Math.abs(layout.start.y-layout.top.y-66.748)<.35&&Math.abs(layout.end.y-layout.start.y)<.2,
      engine+' applies the native baseline spacing around headings in both columns');
  }else{
    assert.ok(Math.abs(layout.end.y-layout.start.y-59.776)<.2,engine+' reserves the note before filling the left column');
  }
  assert.ok(Math.abs(layout.first.x-34.272)<.2&&Math.abs(layout.second.x-(clearsPage?34.272:145.853))<.2,
    engine+' places the notes below their own columns');
  assert.ok(Math.abs(layout.first.y-layout.second.y)<.2,engine+' aligns the two equally tall note areas');
  assert.ok(Math.abs(layout.first.width-48.371)<.2,
    engine+' matches the native footnote word width, measured '+layout.first.width.toFixed(3)+' bp');
  if(!projectBreak){
    await checkSource(page,original);
    return;
  }
  assert.equal(layout.boundary.page,layout.end.page,engine+' positions the child boundary on the child page');
  assert.ok(Math.abs(layout.boundary.x-layout.childTop.x)<.25&&
    Math.abs(layout.boundary.width-layout.childTop.width)<.25&&
    Math.abs(layout.boundary.y-layout.childTop.y+1.5)<.25,engine+' aligns the boundary to the actual column');
  const editor=page.locator('.document-page .ProseMirror');
  const paragraph=editor.locator('[data-file-path="child.tex"] p').filter({hasText:'Tailbeta'});
  await paragraph.click();
  await editor.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  const save=async expected=>{
    await page.locator('#project-explorer').evaluate(panel=>{
      window.columnSaveComplete=false;
      const observer=new MutationObserver(records=>{
        if(panel.getAttribute('aria-busy')==='false'&&records.some(record=>record.oldValue==='true')){
          observer.disconnect();
          window.columnSaveComplete=true;
        }
      });
      observer.observe(panel,{attributeFilter:['aria-busy'],attributeOldValue:true});
    });
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>window.columnSaveComplete);
    assert.equal(await page.evaluate(()=>window.readColumnSource('child.tex')),expected);
    assert.equal(await page.evaluate(()=>window.readColumnSource('main.tex')),main);
  };
  await page.keyboard.insertText(' Revised.');
  const revised=child.replace('words.}.','words.}. Revised.');
  await save(revised);
  await editor.evaluate(node=>node.editor.commands.undo());
  await save(child);
  await editor.evaluate(node=>node.editor.commands.redo());
  await save(revised);
}

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  let browser;
  try{
    browser=await chromium.launch();
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      if(process.argv.includes('--all-packages')){
        await checkPackageBoundaries(page,engine,'http://127.0.0.1:'+server.address().port,true);
        await page.close();
        console.log('PASS: '+engine+' package specimens, editing, undo and redo');
        continue;
      }
      await run(page,engine,'http://127.0.0.1:'+server.address().port);
      await checkProjectArchive(page);
      await page.close();
      // Each tab owns a separate download budget in Chromium.
      for(const group of ['prose','arguments and math']){
        const localPage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
        try{await checkLocalEdits(localPage,engine,'http://127.0.0.1:'+server.address().port,group);}
        finally{await localPage.close();}
      }
      const titlePage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      try{await checkBodyTitle(titlePage,engine,'http://127.0.0.1:'+server.address().port);}
      finally{await titlePage.close();}
      const captionPage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      try{await checkCaptionOnly(captionPage,engine,'http://127.0.0.1:'+server.address().port);}
      finally{await captionPage.close();}
      for(const placement of ['top','titled-bottom','titled-dated-bottom']){
        const floatPage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
        try{await checkCaptionOnly(floatPage,engine,'http://127.0.0.1:'+server.address().port,placement);}
        finally{await floatPage.close();}
      }
      const breakPage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      try{
        const origin='http://127.0.0.1:'+server.address().port;
        await checkPageBreakPriority(breakPage,engine,origin);
        await checkBibliographyStyle(breakPage,engine,origin);
        await checkDefaultQuotes(breakPage,engine,origin);
        await checkLoadToggle(breakPage,engine,origin);
        await checkLoadFlags(breakPage,engine,origin);
        await checkBooktabs(breakPage,engine,origin);
        await checkScaledObjects(breakPage,engine,origin);
        await checkOrderedDerivatives(breakPage,engine,origin);
        await checkPhysics(breakPage,engine,origin);
        await checkScriptAlphabet(breakPage,engine,origin);
        await checkArguments(breakPage,engine,origin);
        await checkPackageBoundaries(breakPage,engine,origin);
        await checkLibraries(breakPage,engine,origin);
        await checkKernelSigns(breakPage,engine,origin);
        await checkColumnFootnotes(breakPage,engine,origin);
        await checkColumnFootnotes(breakPage,engine,origin,true);
        await checkColumnFootnotes(breakPage,engine,origin,true,'\\newpage');
        await checkColumnFootnotes(breakPage,engine,origin,true,'\\clearpage');
      }
      finally{await breakPage.close();}
      const projectPage=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      try{
        await checkAuthors(projectPage,engine,'http://127.0.0.1:'+server.address().port);
        await checkPackageArguments(projectPage,engine,'http://127.0.0.1:'+server.address().port);
        await checkReferenceDefinitions(projectPage,engine,'http://127.0.0.1:'+server.address().port);
        await checkProjectPackage(projectPage,engine,'http://127.0.0.1:'+server.address().port);
        await checkProjectVerbatim(projectPage,engine,'http://127.0.0.1:'+server.address().port);
      }
      finally{await projectPage.close();}
      console.log('PASS: '+engine+' package fields, formula edits, exact source and history, archive attachments and included verbatim');
    }
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
