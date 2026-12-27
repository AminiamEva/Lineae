const {decodeTemplateCovers,revealToolbar,openFileRibbon,revealRibbonControl,createTreeEntry}=require('./workspace-ui-helpers.cjs');
const {chromium}=require('playwright');
const installMockNativeTex=require('./native-math/mock-bridge.cjs');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!path.startsWith(root+sep))return res.writeHead(403).end();
 try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'}[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}
});
async function templateCards(container,selector='[data-template-id]'){
 const cards=container.locator(selector);
 await decodeTemplateCovers(cards);
 return cards.evaluateAll(nodes=>nodes.map(card=>[card.dataset.templateId,card.textContent,card.querySelector('img').getAttribute('src')]));
}
async function verifyRecentCommandsAndPaper(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});
 const path='/papers/recent-edit.tex';
 const source=['\\documentclass{article}','\\usepackage{amsmath}','\\DeclareMathOperator{\\rank}{rank}',
  '\\begin{document}','First page $\\rank A$.',...Array.from({length:8},(_,i)=>'\\newpage\n\nPage '+(i+2)+'.'),
  '\\end{document}',''].join('\n');
 try{
  await page.addInitScript(installMockNativeTex);
  await page.addInitScript(({path,source})=>{
   window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
   const name='recent-edit.tex';
   localStorage.setItem('lineae:recent-documents:v1',JSON.stringify([{id:'path:'+path,name,path,date:Date.now()}]));
   window.recentCalls=[];
   window.showOpenFilePicker=async()=>{recentCalls.push('picker');throw Error('Unexpected file picker');};
   window.lineaeDesktop={isMac:false,setTitle:async()=>{},onMenuAction:async()=>{},onCloseRequested:async()=>{},
    onFinderOpen:async()=>{},takeFinderDocument:async()=>null,
    async openRecentDocument(selected){
      recentCalls.push(selected);
      return {file:new File([source],name),handle:{name,nativePath:selected,getFile:async()=>new File([source],name)}};
    },
   };
  },{path,source});
  await page.goto(url);
  const start=page.locator('#start-page[open]');
  const recent=start.locator('[data-start-action=recent-0]');
  await recent.click();
  await start.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>recentCalls),[path]);
  const body=page.locator('.document-page > .ProseMirror, .document-page .ProseMirror').first();
  await body.getByText('First page', {exact:false}).first().waitFor();

  const tab=page.locator('.ribbon-tabs').getByRole('button',{name:'Modules',exact:true});
  await tab.click();
  assert.equal(await tab.getAttribute('aria-pressed'),'true');
  const commands=page.locator('#modules-panel').getByRole('button',{name:'Definitions'});
  await commands.click();
  const module=page.getByRole('dialog',{name:'Definitions'});
  await module.waitFor();
  assert.equal(await module.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none');
  await page.keyboard.press('Tab');
  assert.notEqual(await module.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none');
  assert.ok(await module.locator('.module-caption button').evaluate(b=>
    document.documentElement.hasAttribute('data-mac-controls')?b===b.parentElement.firstElementChild:b===b.parentElement.lastElementChild));
  assert.equal(await start.count(),0,'Module tools leave the Start page closed');
  await page.mouse.move(0,0);
  assert.equal(await commands.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await commands.locator('svg.ui-icon').count(),1);
  const viewport=page.viewportSize(),windowBounds=await module.boundingBox();
  assert.ok(windowBounds.x>0&&windowBounds.width<viewport.width&&windowBounds.height<viewport.height);
  const search=module.getByRole('searchbox');
  await search.fill('missing');
  await module.getByText('No matching commands').waitFor();
  await search.clear();
  await module.getByRole('button',{name:/\\rank/}).click();
  const replacement=module.getByRole('textbox',{name:'Replacement'});
  assert.equal(await replacement.inputValue(),'rank');
  await replacement.fill('Rank');
  await module.getByRole('button',{name:'Apply'}).click();
  assert.equal(await module.locator('[role=status]').isVisible(),false);
  await module.getByRole('button',{name:'Define command'}).click();
  await module.getByRole('textbox',{name:'Command name'}).fill('vect');
  await module.getByRole('spinbutton',{name:'Arguments'}).fill('1');
  await replacement.fill('\\boldsymbol{#1}');
  await module.getByRole('button',{name:'Apply'}).click();
  await module.getByRole('button',{name:/\\vect/}).waitFor();
  await module.getByRole('button',{name:'Remove command'}).click();
  assert.equal(await module.getByRole('button',{name:/\\vect/}).count(),0);
  await page.keyboard.press('Escape');
  await module.waitFor({state:'hidden'});
  const preamble=()=>body.evaluate(el=>el.editor.state.doc.attrs.layoutPreamble);
  assert.match(await preamble(),/\\DeclareMathOperator\{\\rank\}\{Rank\}/);
  await page.waitForFunction(()=>document.querySelector('.ProseMirror math-field')?.shadowRoot?.textContent.includes('Rank'));
  assert.equal(await body.evaluate(el=>el.editor.commands.undo()),true);
  assert.match(await preamble(),/\\newcommand\{\\vect\}\[1\]\{\\boldsymbol\{#1\}\}/);
  assert.equal(await body.evaluate(el=>el.editor.commands.redo()),true);
  assert.doesNotMatch(await preamble(),/\\newcommand/);
  await page.locator('[data-source-mode=source]').click();
  await tab.click();
  await commands.click();
  await module.getByRole('button',{name:/\\rank/}).waitFor();
  await page.setViewportSize({width:390,height:650});
  await module.getByRole('button',{name:/\\rank/}).click();
  assert.ok(await module.evaluate(el=>{
   const list=el.querySelector('.module-side').getBoundingClientRect(),detail=el.querySelector('.module-detail-pane').getBoundingClientRect();
   return Math.abs(list.x-detail.x)<1&&list.bottom<=detail.top&&el.scrollWidth<=el.clientWidth;
  }),'A narrow window stacks its list and editor without horizontal overflow');
  await module.getByRole('button',{name:'Apply'}).click();
  await module.getByRole('button',{name:'Close',exact:true}).click();
  await module.waitFor({state:'hidden'});
  await page.setViewportSize(viewport);
  await page.locator('[data-source-mode=body]').click();
  await tab.click();
  const references=page.locator('#modules-panel').getByRole('button',{name:'Bibliography'});
  await references.click();
  const bib=page.getByRole('dialog',{name:'Bibliography'});
  await bib.getByText('No bibliography file is open.').waitFor();
  assert.equal(await start.count(),0);
  const chooser=page.waitForEvent('filechooser');
  await bib.getByRole('button',{name:'Open .bib'}).click();
  await (await chooser).setFiles({name:'test.bib',mimeType:'text/plain',buffer:Buffer.from('% keep me\r\n@book{one, title={Old}, author={Ada}, year={1843}, CustomField={keep}}\r\n')});
  await bib.getByRole('button',{name:/Old.*1843.*one/}).click();
  await bib.getByRole('textbox',{name:'Title',exact:true}).fill('Updated');
  await bib.getByRole('button',{name:'Save reference'}).click();
  await bib.getByRole('button',{name:/Updated.*1843.*one/}).waitFor();
  await bib.getByRole('button',{name:'Add reference'}).click();
  await bib.getByRole('button',{name:'Other',exact:true}).click();
  await bib.getByRole('textbox',{name:'Citation key'}).fill('two');
  await bib.getByRole('textbox',{name:'Title',exact:true}).fill('Second');
  await bib.getByRole('button',{name:'Add to bibliography'}).click();
  await bib.getByRole('button',{name:/Second.*two/}).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await bib.getByRole('button',{name:'Delete entry'}).click();
  assert.equal(await bib.getByRole('button',{name:/Second.*two/}).count(),0);
  await bib.getByRole('button',{name:'Close',exact:true}).click();
  await bib.waitFor({state:'hidden'});
  assert.equal(await body.locator('.cite-node').count(),0,'Managing entries does not insert citations');
  const bibState=/^% lineae-bib-state: (\S+)/m.exec(await preamble());
  const bibText=JSON.parse(Buffer.from(bibState[1],'base64').toString()).sources[0].sourceText;
  assert.equal(bibText,'% keep me\r\n@book{one, title={Updated}, author={Ada}, year={1843}, CustomField={keep}}\r\n');
  await references.click();
  await bib.getByRole('button',{name:/Updated.*1843.*one/}).waitFor();
  await page.keyboard.press('Escape');
  await bib.waitFor({state:'hidden'});
  await openFileRibbon(page);
  await page.locator('#open-start-page').click();
  assert.equal(await start.getByRole('button',{name:/Definitions|Bibliography/}).count(),0);
  await page.keyboard.press('Escape');
  await start.waitFor({state:'hidden'});

  assert.equal(await body.getAttribute('data-paragraph-profile'),'xelatex');
  const sheets=page.locator('.document-sheets > [data-physical-page]');
  await page.waitForFunction(()=>document.querySelectorAll('.document-sheets > [data-physical-page]').length===9);
  const distant=sheets.last();
  await body.evaluate(el=>el.editor.commands.setTextSelection(2));
  await sheets.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('.document-sheets').lastElementChild.classList.contains('document-sheet-placeholder'));
  const readShadow=sheet=>sheet.evaluate(node=>getComputedStyle(node).boxShadow);
  const baseShadow=await readShadow(sheets.first());
  assert.notEqual(baseShadow,'none');
  await distant.evaluate(sheet=>{
    const frames=[];
    window.paperSamples=frames;
    const sample=()=>{
      if(window.paperSamples!==frames)return;
      frames.push({state:sheet.className,shadow:getComputedStyle(sheet).boxShadow});
      requestAnimationFrame(sample);
    };
    sample();
  });
  await body.evaluate(el=>{
    const {editor}=el;
    editor.commands.setTextSelection(editor.state.doc.content.size-2);
  });
  await page.waitForFunction(()=>document.querySelector('.document-sheets').lastElementChild.classList.contains('document-sheet'));
  await body.getByText('First page', {exact:false}).first().click();
  const paper=await sheets.first().boundingBox();
  await page.mouse.click(paper.x/2,Math.max(180,paper.y+50));
  await page.waitForFunction(()=>document.querySelector('.document-sheets').lastElementChild.classList.contains('document-sheet-placeholder'));
  const frames=await page.evaluate(()=>{const result=window.paperSamples;window.paperSamples=null;return result;});
  assert.ok(frames.some(frame=>frame.state==='document-sheet'));
  assert.ok(frames.some(frame=>frame.state==='document-sheet-placeholder'));
  assert.ok(frames.every(frame=>frame.shadow===baseShadow),'Selecting text or the background preserves the paper shadow across sheet mounts');

  // A stable computed shadow can still flash when the caret changes layers.
  // Sample the actual top edge, outside both the text and the toolbar.
  await page.locator('main').evaluate(el=>{el.scrollTop=0;});
  const first=await sheets.first().boundingBox();
  const clip={x:Math.round(first.x+first.width/2)-48,y:Math.floor(first.y)-7,width:96,height:6};
  const edge=()=>page.screenshot({clip});
  const reference=await edge();
  const withoutShadow=await page.addStyleTag({content:'.document-sheet {box-shadow:none!important}'});
  try{
    assert.ok(!(await edge()).equals(reference),'The sampled strip contains the visible paper shadow');
  }finally{await withoutShadow.evaluate(el=>el.remove());}
  const text=await body.getByText('First page',{exact:false}).first().boundingBox();
  for(const x of [text.x+5,first.x/2,text.x+15,first.x/2]){
    await page.mouse.move(x,text.y+text.height/2);
    await page.mouse.down();
    assert.ok((await edge()).equals(reference),'Paper edge changed on mouse down');
    await page.mouse.up();
    assert.ok((await edge()).equals(reference),'Paper edge changed on mouse up');
  }
 }finally{await page.close();}
}

async function verifyDocumentModules(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:820},locale:'en-US'});
 const source=[
  '\\documentclass{article}',
  '\\usepackage {amsmath, amssymb} % package comment',
  '\\title{Original title}',
  '\\usepackage{fontspec}',
  '\\setsansfont[Ligatures=TeX]{Latin Modern Sans}',
  '\\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert}',
  '\\NewDocumentCommand{\\greet}{O{Dr.} m}{#1 #2}',
  '\\begin{document}',
  'Small caps and lowercase.',
  '',
  'Welcome \\greet [Dr.]{Ada} to the example.',
  '',
  'Compare $\\norm{x+y}$ with \\ref{sec:old}.',
  '',
  '\\section{A section}\\label{sec:old}',
  '\\includegraphics[width=3cm]{before.png} % asset comment',
  '\\end{document}','',
 ].join('\n');
 try{
  await page.goto(url);
  const tab=page.locator('.ribbon-tabs').getByRole('button',{name:'Modules',exact:true});
  await tab.waitFor({state:'attached'});
  await page.locator('#file').setInputFiles({name:'modules.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  const prose=page.locator('.document-page .ProseMirror').first();
  await prose.getByText('Small caps and lowercase.',{exact:true}).waitFor();
  const moduleButton=name=>page.locator('#modules-panel').getByRole('button',{name,exact:true});
  await tab.click();
  await moduleButton('Packages').click();
  const packages=page.getByRole('dialog',{name:'Packages'});
  const packageSearch=packages.getByRole('searchbox',{name:'Find loaded packages'});
  const viewport=page.viewportSize();
  const searchStyle=await page.evaluate(()=>document.documentElement.getAttribute('data-ui-search'));
  for(const [width,style] of [[viewport.width,'compact'],[390,'capsule'],[360,'icon'],[360,'underline']]){
   await page.setViewportSize({...viewport,width});
   await page.evaluate(style=>document.documentElement.dataset.uiSearch=style,style);
   assert.ok(await packageSearch.evaluate(input=>{
    const field=input.closest('[data-ui-control=search]');
    const icon=field.querySelector('svg').getBoundingClientRect();
    const outer=field.getBoundingClientRect(),text=input.getBoundingClientRect();
    return icon.width>0&&icon.height>0&&icon.left>=outer.left&&icon.top>=outer.top&&icon.bottom<=outer.bottom&&
      icon.right<=text.left&&text.right<=outer.right&&
      Math.abs(icon.top+icon.height/2-text.top-text.height/2)<1;
   }),'The search icon stays inside the package field at '+width+'px with the '+style+' variant');
  }
  await page.evaluate(style=>{
   if(style===null)document.documentElement.removeAttribute('data-ui-search');
   else document.documentElement.dataset.uiSearch=style;
  },searchStyle);
  await page.setViewportSize(viewport);
  await packageSearch.fill('amssymb');
  assert.equal(await packages.getByRole('button',{name:/^amsmath\b/}).count(),0);
  await packageSearch.clear();
  await packages.getByRole('button',{name:/^amssymb\b/}).click();
  await packages.getByRole('button',{name:'Remove package'}).click();
  assert.equal(await packages.getByRole('button',{name:/^amssymb\b/}).count(),0);
  await packages.getByRole('button',{name:/^amsmath\b/}).waitFor();
  await packages.getByRole('button',{name:'Load package',exact:true}).click();
  await packages.getByRole('textbox',{name:'Package name'}).fill('geometry');
  await packages.getByRole('button',{name:'geometry',exact:true}).click();
  await packages.getByRole('combobox',{name:'Common options'}).selectOption('margin');
  await packages.getByRole('textbox',{name:'Value',exact:true}).fill('2cm');
  await packages.getByRole('button',{name:'Edit TeX options'}).click();
  assert.equal(await packages.getByRole('textbox',{name:'Load options',exact:true}).inputValue(),'margin=2cm');
  await packages.getByRole('button',{name:'Use option rows'}).click();
  await packages.getByRole('button',{name:'Load selected package'}).click();
  const geometry=packages.getByRole('button',{name:/^geometry\b/,pressed:true});
  await geometry.waitFor();
  const optionValue=packages.getByRole('textbox',{name:'Value',exact:true});
  assert.equal(await optionValue.inputValue(),'2cm');
  assert.ok(await optionValue.evaluate(input=>{
   const row=input.closest('.module-option-row');
   const heading=row.parentElement.firstElementChild;
   const column=heading.children[1]?.getBoundingClientRect();
   const field=input.getBoundingClientRect();
   const inset=element=>parseFloat(getComputedStyle(element).paddingLeft)+parseFloat(getComputedStyle(element).borderLeftWidth);
   return heading.textContent==='OptionValue'&&column.bottom<=field.top&&Math.abs(column.left+inset(heading.children[1])-field.left-inset(input))<1;
  }),'Package options share a single aligned header without losing accessible field names');
  await page.keyboard.press('Escape');
  await packages.waitFor({state:'hidden'});

  const call=prose.locator('[data-raw-inline]').filter({hasText:'\\greet [Dr.]{Ada}'});
  await call.dblclick();
  const args=page.getByRole('dialog',{name:'Edit Command Arguments'});
  await args.getByRole('textbox',{name:'Argument 2',exact:true}).fill('Emmy');
  await args.getByRole('button',{name:'Apply'}).click();
  await args.waitFor({state:'hidden'});
  await prose.locator('[data-raw-inline]').filter({hasText:'\\greet [Dr.]{Emmy}'}).waitFor();

  const formula=prose.locator('math-field').first();
  await formula.click();
  const canSelect=await formula.evaluate(field=>{
   const model=field._mathfield.model;
   for(let position=1;position<=model.lastOffset;position++){
    if(model.at(position)?.value!=='y')continue;
    field.selection={ranges:[[position-1,position]],direction:'forward'};
    return true;
   }
   return false;
  });
  assert.equal(canSelect,true,'A macro argument exposes editable math positions');
  await page.keyboard.insertText('z');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex==='\\norm{x+z}');
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex==='\\norm{x+y}');

  await tab.click();
  await moduleButton('Cross-references').click();
  const labels=page.getByRole('dialog',{name:'Cross-references',exact:true});
  await labels.getByRole('button',{name:/^sec:old\b/}).click();
  await labels.getByText('1 reference').waitFor();
  await labels.getByRole('textbox',{name:'Label key'}).fill('sec:new');
  await labels.getByRole('button',{name:'Rename and update references'}).click();
  await labels.getByRole('button',{name:/^sec:new\b/}).waitFor();
  await labels.getByRole('button',{name:'Close',exact:true}).click();

  await moduleButton('Document Setup').click();
  const setup=page.getByRole('dialog',{name:'Document Setup'});
  const title=setup.getByRole('textbox',{name:'Title',exact:true});
  assert.equal(await title.inputValue(),'Original title');
  const metadataFields=setup.locator('label.module-input').filter({has:page.getByRole('textbox',{name:/^(Title|Author|Date)$/})});
  for(const width of [1280,390]){
   await page.setViewportSize({...viewport,width});
   assert.ok(await metadataFields.evaluateAll(fields=>{
    const bounds=fields.filter(field=>field.offsetWidth).slice(0,3).map(field=>{
     const [caption,control]=Array.from(field.children,child=>child.getBoundingClientRect());
     return {caption,control};
    });
    return bounds.length===3&&bounds.every(({caption,control})=>caption.right<=control.left
     &&Math.abs(caption.top+caption.height/2-control.top-control.height/2)<1
     &&Math.abs(control.left-bounds[0].control.left)<1);
   }),'Title, author and date line up at '+width+'px');
  }
  await page.setViewportSize(viewport);
  await title.fill('New title');
  await setup.getByRole('button',{name:'Save document properties',exact:true}).click();
  await setup.getByRole('button',{name:'Fonts',exact:true}).click();
  const fontOptions=setup.getByRole('button',{name:'Font options: Sans serif',exact:true});
  assert.ok(await fontOptions.evaluate(button=>{
   const [family,preview,toggle]=Array.from(button.parentElement.children,child=>child.getBoundingClientRect());
   const center=rect=>rect.top+rect.height/2;
   return family.right<=preview.left&&preview.right<=toggle.left
    &&Math.abs(center(family)-center(preview))<1&&Math.abs(center(preview)-center(toggle))<1;
  }),'The font field, preview and options button sit in one row');
  await fontOptions.press('Enter');
  assert.equal(await fontOptions.getAttribute('aria-expanded'),'true');
  const leading=setup.getByRole('textbox',{name:'Leading options',exact:true});
  assert.equal(await leading.inputValue(),'Ligatures=TeX');
  await leading.fill('Ligatures=TeX,Scale=1');
  await setup.getByRole('button',{name:'Save fonts',exact:true}).click();
  await setup.getByRole('button',{name:'Page',exact:true}).click();
  await setup.getByRole('button',{name:'Adjust page layout',exact:true}).click();
  await page.locator('.ribbon-tabs [data-group=layout][aria-pressed=true]').waitFor();
  await tab.click();

  await moduleButton('Definitions').click();
  const definitions=page.getByRole('dialog',{name:'Definitions'});
  const optional=definitions.getByRole('checkbox',{name:'Optional first argument'});
  assert.ok(await optional.evaluate(input=>{
   const box=input.getBoundingClientRect(),label=input.nextElementSibling.getBoundingClientRect();
   return box.width>=13&&box.right<=label.left&&Math.abs(box.top+box.height/2-label.top-label.height/2)<1;
  }),'The optional-argument checkbox is visible and aligned with its label');
  await definitions.getByRole('button',{name:'Theorems',exact:true}).click();
  const theoremList=definitions.locator('.module-theorem-list');
  const creation=theoremList.locator('form');
  const theoremName=creation.getByRole('textbox',{name:'Environment name',exact:true});
  await theoremName.waitFor();
  const dialogBounds=await definitions.boundingBox();
  assert.ok(dialogBounds.width<=742&&dialogBounds.height<=300,'The empty theorem editor fits its form on a wide screen');
  assert.equal(await definitions.getByRole('searchbox',{name:'Find a theorem'}).count(),0);
  await page.setViewportSize({width:390,height:650});
  await theoremName.fill('lemma');
  await creation.getByRole('textbox',{name:'Printed name',exact:true}).fill('Lemma');
  await creation.getByRole('combobox',{name:'Numbering',exact:true}).selectOption('within');
  const counter=creation.getByRole('textbox',{name:'Counter',exact:true});
  await counter.fill('section');
  await counter.press('Enter');
  const lemma=theoremList.getByRole('button',{name:'lemma Lemma',exact:true});
  await lemma.waitFor();
  assert.equal(await lemma.evaluate(el=>el===document.activeElement),true,'Saving focuses the created row');
  await lemma.press('Enter');
  assert.equal(await theoremName.inputValue(),'lemma');
  await theoremName.fill('unsaved');
  await theoremName.press('Escape');
  await creation.waitFor({state:'hidden'});
  assert.equal(await lemma.evaluate(el=>el===document.activeElement),true,'Cancel keeps the user on the same row');
  const define=theoremList.getByRole('button',{name:'Define theorem',exact:true});
  const addBounds=await define.boundingBox(),dialogTop=(await definitions.boundingBox()).y;
  await define.press('Enter');
  const inlineBounds=await creation.boundingBox();
  assert.ok(Math.abs(addBounds.y-inlineBounds.y)<2,'Creation opens at the location of its trigger');
  assert.ok(Math.abs((await definitions.boundingBox()).y-dialogTop)<1,'Expanding the form keeps the dialog in place');
  assert.equal(await theoremName.evaluate(el=>el===document.activeElement),true,'Opening the inline form focuses its first field');
  await theoremName.press('Escape');
  await page.setViewportSize(viewport);
  await definitions.getByRole('button',{name:'Terms',exact:true}).click();
  await definitions.getByLabel('Entry key',{exact:true}).fill('curl');
  await definitions.getByLabel('Term',{exact:true}).fill('Curl');
  await definitions.getByLabel('Description',{exact:true}).fill('Local rotation');
  await definitions.getByRole('button',{name:'Load glossaries and add'}).click();
  await definitions.getByRole('button',{name:/^curl\b/}).click();
  await definitions.getByLabel('Description',{exact:true}).fill('Rotation, per unit area');
  await definitions.getByRole('button',{name:'Apply',exact:true}).click();
  await definitions.getByRole('button',{name:'Colors',exact:true}).click();
  await definitions.getByRole('button',{name:'Define color',exact:true}).click();
  await definitions.getByRole('textbox',{name:'Color name'}).fill('accent');
  await definitions.getByRole('textbox',{name:'Color value'}).fill('336699');
  await definitions.getByRole('button',{name:'Apply',exact:true}).click();
  await definitions.getByRole('button',{name:/^accent\b/}).waitFor();
  await definitions.getByRole('button',{name:'Close',exact:true}).click();

  await moduleButton('Resource Links').click();
  const resources=page.getByRole('dialog',{name:'Resource Links'});
  await resources.getByRole('button',{name:/^before\.png/}).click();
  await resources.getByRole('textbox',{name:'Replace with'}).fill('figures/after.png');
  await resources.getByRole('button',{name:'Replace path'}).click();
  await resources.getByRole('button',{name:/^figures\/after\.png/}).waitFor();
  await resources.getByRole('button',{name:'Close',exact:true}).click();

  await prose.evaluate(el=>{
   const editor=el.editor;
   editor.commands.focus();
   editor.commands.setTextSelection({from:1,to:11});
  });
  await revealToolbar(page);
  await page.locator('[data-group=format]').click();
  const sc=page.getByRole('button',{name:'sc',exact:true});
  await revealRibbonControl(page,'format-text',sc);
  await sc.click();
  const caps=prose.locator('[data-smallcaps]');
  await caps.getByText('Small caps',{exact:true}).waitFor();
  assert.match(await caps.evaluate(el=>getComputedStyle(el).fontFamily),/Latin Modern Roman Caps/);
  await page.locator('[data-source-mode=source]').click();
  const saved=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
  assert.equal(saved,source
    .replace('{amsmath, amssymb}','{amsmath}')
    .replace('{Original title}','{New title}')
    .replace('[Ligatures=TeX]','[Ligatures=TeX,Scale=1]')
    .replace('\\begin{document}','\\usepackage[margin=2cm]{geometry}\n\\newtheorem{lemma}{Lemma}[section]\n\\usepackage{glossaries}\n\\newglossaryentry{curl}{name={Curl},description={Rotation, per unit area}}\n\\usepackage{xcolor}\n\\definecolor{accent}{HTML}{336699}\n\\begin{document}')
    .replace('{before.png}','{figures/after.png}')
    .replace('Small caps and','\\textsc{Small caps} and')
    .replace('{Ada}','{Emmy}')
    .replaceAll('sec:old','sec:new'));

  await page.evaluate(async()=>{
   const storage=await navigator.storage.getDirectory();
   const directory=await storage.getDirectoryHandle('module-bib-project',{create:true});
   for(const [name,source] of [
    ['main.tex','\\documentclass{article}\n\\begin{document}\nA project.\n\\end{document}\n'],
    ['refs.bib','% Keep project comment\n@misc{project, title={Project entry}}\n'],
   ]){
    const file=await directory.getFileHandle(name,{create:true});
    const write=await file.createWritable();await write.write(source);await write.close();
   }
   window.bibProject=directory;
   window.showDirectoryPicker=async()=>directory;
  });
  await openFileRibbon(page);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#project-open').click();
  await prose.getByText('A project.',{exact:true}).waitFor();
  const readDisk=()=>page.evaluate(async()=>(await (await window.bibProject.getFileHandle('refs.bib')).getFile()).text());
  await tab.click();
  await moduleButton('Bibliography').click();
  const bibliography=page.getByRole('dialog',{name:'Bibliography'});
  assert.equal(await bibliography.getByRole('button',{name:'Open .bib',exact:true}).count(),0);
  await bibliography.getByRole('button',{name:/Project entry.*project/}).click();
  await bibliography.getByRole('textbox',{name:'Title',exact:true}).fill('Revised entry');
  await bibliography.getByRole('button',{name:'Save reference'}).click();
  await bibliography.getByRole('button',{name:/Revised entry.*project/}).waitFor();
  assert.match(await readDisk(),/title=\{Project entry\}/,'Editing a project entry leaves a project draft');
  await bibliography.getByRole('button',{name:'Close',exact:true}).click();
  await openFileRibbon(page);
  await page.locator('[data-document-action=save]').click();
  await page.locator('#project-explorer > [role=status]').getByText('Saved',{exact:true}).waitFor({state:'attached'});
  assert.equal(await readDisk(),'% Keep project comment\n@misc{project, title={Revised entry}}\n');
 }finally{await page.close();}
}

async function verifyMacStartupCaption(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});
 try{
  const mock=()=>{
   Object.defineProperty(navigator,'platform',{value:'MacIntel'});
   window.__LINEAE_ACCOUNT_TEST__=true;
   window.writes=[];
   window.themes=[];
   window.__TAURI__={window:{getCurrentWindow:()=>({setTheme:async value=>window.themes.push(value)})},core:{invoke:async (command,args)=>{
    if(command==='open_account_login')window.loginState=args.state;
    if(command==='pick_save_tex')return '/test.tex';
    if(command==='write_tex')window.writes.push(args);
    if(command==='macos_titlebar_height')return new Promise(resolve=>{window.finishCaptionMeasurement=()=>resolve(46);});
    return null;
   }},event:{listen:async()=>()=>{}}};
  };
  const bridge=await readFile(resolve('apps/desktop/src-tauri/src/bridge.js'),'utf8');
  await page.addInitScript({content:'('+mock.toString()+')();\n'+bridge});
  await page.goto(url);
  await page.waitForFunction(()=>window.finishCaptionMeasurement);
  await page.evaluate(async()=>{
   await customElements.whenDefined('math-field');
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await page.locator('.desktop-titlebar, #start-page[open]').count(),0,
   'The editor and Start page wait for the first native caption measurement');
  await page.evaluate(()=>window.finishCaptionMeasurement());
  const start=page.locator('#start-page[open]');
  await start.waitFor();
  assert.equal(await page.evaluate(()=>window.themes.at(-1)),null);
  assert.equal(await start.locator('.start-caption-title').textContent(),'Lineæ');
  assert.equal((await start.locator('.start-identity').boundingBox()).height,46);
  await start.locator('[data-start-action=blank-tile]').dblclick();
  await start.waitFor({state:'hidden'});
  assert.equal((await page.locator('.desktop-titlebar').boundingBox()).height,46);
  const account=page.locator('.account-avatar');
  const dialog=page.locator('#account-dialog');
  const accountBounds=await account.boundingBox();
  const guideBounds=await page.locator('.guide-search button').boundingBox();
  assert.ok(guideBounds.x+guideBounds.width<=accountBounds.x);
  assert.equal(accountBounds.height,guideBounds.height);
  const endpoint='http://127.0.0.1:18743/api/v1/account/**';
  const calls=[];
  let github=false;
  await page.route(endpoint,route=>{
    const req=route.request(),action=req.url().split('/').pop();
    const headers={'Access-Control-Allow-Origin':new URL(page.url()).origin,
      'Access-Control-Allow-Headers':'authorization, content-type, x-lineae-test','Access-Control-Allow-Methods':'POST'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const active=req.headers().authorization==='Bearer test-session';
    assert.equal(req.headers()['x-lineae-test'],'desktop');
    calls.push([action,active]);
    const user={username:'tester',id:'42',admin:true};
    if(action==='start')return route.fulfill({headers,json:{state:'a'.repeat(64),ticket:'b'.repeat(64)}});
    if(action==='finish')assert.deepEqual(req.postDataJSON(),{state:'a'.repeat(64),ticket:'b'.repeat(64),receipt:'c'.repeat(16)});
    if(action==='login'||action==='finish')return route.fulfill({headers,json:{token:'test-session',expiresIn:3600,user}});
    return route.fulfill({headers,status:active?200:401,json:active?{user}:{github}});
  });
  await account.click();
  await dialog.locator('input').first().fill('tester');
  assert.equal(await dialog.getByText('Sign in with GitHub').isVisible(),false);
  await dialog.locator('[type=password]').fill('placeholder');
  await dialog.locator('[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await account.innerText(),'T');
  await account.click();
  assert.equal(await dialog.locator('.account-portrait').innerText(),'T');
  assert.equal(await dialog.locator('h2').innerText(),'tester');
  await dialog.locator('[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(calls,[['me',false],['login',false],['me',true],['logout',true]]);
  assert.equal(await account.innerText(),'');
  github=true;
  await account.click();
  await dialog.getByText('Sign in with GitHub').click();
  await dialog.locator('[autocomplete=one-time-code]').fill('c'.repeat(16));
  assert.equal(await page.evaluate(()=>window.loginState),'a'.repeat(64));
  await dialog.locator('[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await account.innerText(),'T');
  await account.click();
  await dialog.locator('[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  await page.unroute(endpoint);
  const autosave=page.locator('.desktop-autosave input');
  assert.equal(await autosave.isChecked(),false);
  await autosave.check();
  await page.waitForFunction(()=>window.writes.length===1 && !document.querySelector('.desktop-autosave input').disabled);
  await page.locator('.ProseMirror').first().evaluate(el=>el.editor.commands.insertContent('Autosaved'));
  await page.waitForFunction(()=>window.writes.length===2,null,{timeout:5000});
  const writes=await page.evaluate(()=>window.writes);
  assert.match(writes[1].contents,/Autosaved/);
  assert.equal(writes[1].expected,writes[0].contents);
  await autosave.uncheck();
  const punctuation=await page.locator('.ProseMirror').first().evaluate(root=>{
    const editor=root.editor;
    editor.commands.setTextSelection(editor.state.doc.content.size-1);
    editor.view.focus();
    const key={code:'Backslash',key:'、',bubbles:true,cancelable:true};
    for(let i=0;i<2;i++){
      root.dispatchEvent(new KeyboardEvent('keydown',key));
      for(let j=0;j<2;j++)root.dispatchEvent(new InputEvent('beforeinput',{
        inputType:'insertText',data:'、',bubbles:true,cancelable:true,
      }));
      root.dispatchEvent(new KeyboardEvent('keyup',key));
    }
    return editor.state.doc.textContent;
  });
  assert.equal(punctuation,'Autosaved、、');
 }finally{await page.close();}
}
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('.ProseMirror').waitFor();
  const ribbon=page.locator('header .ribbon');
  await ribbon.waitFor();
  const scrollTrackTop=()=>page.locator('main').evaluate(main=>main.getBoundingClientRect().top);
  const trackBelowToolbar=()=>page.waitForFunction(()=>{
    const toolbar=document.querySelector('.floating-toolbar').getBoundingClientRect();
    const track=document.querySelector('main').getBoundingClientRect();
    return track.top===Math.ceil(toolbar.bottom)+6;
  });
  await trackBelowToolbar();
  const expandedTrackTop=await scrollTrackTop();
  const guide=page.locator('#guide-query');
  await page.locator('.guide-search button').click();
  await guide.fill('矩阵');
  assert.equal(await page.locator('#guide-results [data-section=math]').isVisible(),true);
  await guide.fill('\\frac');
  const opened=page.waitForEvent('popup');
  await page.context().route('https://lineae.aminiam.com/**',route=>route.fulfill({body:'Guide'}));
  await guide.press('Enter');
  const guidePage=await opened;
  assert.equal(guidePage.url(),'https://lineae.aminiam.com/en/docs/#math');
  await guidePage.close();
  await page.context().unroute('https://lineae.aminiam.com/**');
  assert.ok(await guide.isHidden());
  assert.equal(await ribbon.locator('.desktop-titlebar').count(),0);
  await page.evaluate(()=>document.fonts.ready);
  const shadowClip=await ribbon.evaluate(element=>{
    const bounds=element.getBoundingClientRect();
    return {x:Math.round(bounds.left+bounds.width/2)-32,y:Math.ceil(bounds.bottom)+2,width:64,height:5};
  });
  const shadow=await page.screenshot({clip:shadowClip});
  try{
    await ribbon.evaluate(element=>{element.style.opacity='0';});
    const withoutGlass=await page.screenshot({clip:shadowClip});
    assert.ok(shadow.equals(withoutGlass),'The outer shadow stays visible independently of the glass surface');
  }finally{
    await ribbon.evaluate(element=>element.style.removeProperty('opacity'));
  }
  assert.notEqual(await page.locator('.floating-toolbar').evaluate(element=>getComputedStyle(element).boxShadow),'none');
  await page.locator('.ProseMirror').click();await page.keyboard.insertText('Document typing');await page.waitForTimeout(1100);
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),true,'Document toolbar stays open while typing');
  await page.locator('#toolbar-collapse').click();assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),false,'Document allows manual folding');
  await trackBelowToolbar();
  assert.ok(await scrollTrackTop()<expandedTrackTop,'The scrollbar follows the folded toolbar');
  await revealToolbar(page);
  await trackBelowToolbar();
  await page.locator('#settings-open').click();
  assert.equal(await page.locator('[data-setting="editing.indentOnSave"]').isChecked(),false);
  assert.equal(await page.locator('[data-setting="interface.toolbarAutoHide"]').isChecked(),false);
  assert.equal(await page.locator('[data-setting="interface.sourceToolbarAutoHide"]').isChecked(),true);
  assert.equal(await page.locator('.document-status .tex-indent-setting').count(),0);
  const settings=page.locator('#settings-panel');
  const wheelDefaults=await settings.evaluate(dialog=>{
    const wheel=(deltaX,deltaY)=>dialog.querySelector('h2').dispatchEvent(new WheelEvent('wheel',{
      bubbles:true,cancelable:true,deltaX,deltaY,
    }));
    return [wheel(80,3),wheel(-80,3),wheel(3,80)];
  });
  assert.deepEqual(wheelDefaults,[false,false,true],'Settings blocks horizontal swipes and allows vertical scrolling');
  const settingsBounds=await settings.boundingBox();
  const contentBounds=await settings.locator('.settings-fields').boundingBox();
  const footer=settings.locator('.settings-actions');
  const footerBounds=await footer.boundingBox();
  const backgroundOffset=()=>page.locator('main').evaluate(main=>[window.scrollX,window.scrollY,main.scrollLeft,main.scrollTop]);
  const offset=await backgroundOffset();
  await page.mouse.move(settingsBounds.x/2,settingsBounds.y+40);
  await page.mouse.wheel(500,0);
  await page.mouse.move(contentBounds.x+contentBounds.width/2,contentBounds.y+30);
  await page.mouse.wheel(-500,0);
  await page.mouse.wheel(0,180);
  await page.waitForFunction(()=>document.querySelector('#settings-panel .settings-fields').scrollTop>0);
  assert.equal(await settings.evaluate(dialog=>dialog.scrollTop),0);
  assert.deepEqual(await footer.boundingBox(),footerBounds,'The footer stays in place during vertical scrolling');
  assert.deepEqual(await backgroundOffset(),offset,'Wheel input on Settings and its backdrop keeps the background fixed');
  assert.equal(await page.locator('html').evaluate(root=>getComputedStyle(root).overscrollBehaviorX),'none');
  await page.locator('#settings-close').click();
  assert.equal(await page.locator('html').evaluate(root=>getComputedStyle(root).overscrollBehaviorX),'auto');
  await page.locator('[data-source-mode=split]').click();await page.waitForTimeout(50);
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),false,'Split toolbar initially folds');
  assert.equal(await page.locator('.ribbon-tabs').isVisible(),true,'Tabs remain visible when folded');
  await page.evaluate(async()=>{const storage=await navigator.storage.getDirectory();window.folder=await storage.getDirectoryHandle('workspace-navigation',{create:true});window.showDirectoryPicker=async()=>folder;});
  const startPage=page.locator('#start-page');
  assert.equal(await startPage.isVisible(),false,'The browser launches the editor');
  assert.equal(await page.locator('.account-avatar, #account-dialog').count(),0,'Other web origins cannot sign in');
  const fileRibbon=await openFileRibbon(page);
  assert.equal(await page.locator('dialog[open]').count(),0,'The File tab stays in the editor');
  await fileRibbon.locator('#open-start-page').click();
  await startPage.locator('[data-start-action=library]').click();
  await startPage.locator('[data-kind=project]').first().waitFor();
  assert.deepEqual((await templateCards(startPage,'[data-kind=file]')).map(([id])=>id),['report-xetex','book-xetex'],'Start page keeps the document templates');
  const catalog=JSON.parse(await readFile(resolve(root,'templates/projects/catalog.json'),'utf8'));
  const firstRow=['business-plan-zh','formal-letter-en','technical-manual-zh','critical-reading-zh','physics-lab-zh'];
  const recommended=[...firstRow.map(id=>catalog.templates.find(t=>t.id===id)),...catalog.templates.filter(t=>!firstRow.includes(t.id))];
  const cards=await templateCards(startPage,'[data-kind=project]');
  assert.deepEqual(cards.map(([id,,cover])=>[id,cover]),recommended.map(template=>[template.id,template.language==='en'?template.preview:'assets/templates/editions/en/'+template.id+'.png']));
  const covers=new Map(cards.map(([id,,cover])=>[id,cover]));
  for(const [id,cover] of [
    ['academic-paper-zh','assets/templates/editions/en/academic-paper-zh.png'],
    ['cs-lab-report','assets/templates/projects/cs-lab-report.png'],
    ['thesis-multifile','assets/templates/editions/en/thesis-multifile.png'],
    ['math-homework','assets/templates/editions/en/math-homework.png'],
  ])assert.equal(covers.get(id),cover);
  await page.keyboard.press('Escape');
  assert.ok(await startPage.locator('[data-start-action=back]').isVisible());
  await page.keyboard.press('Escape');
  await startPage.waitFor({state:'hidden'});
  assert.match(await page.locator('.cm-content').textContent(),/Document typing/,'Leaving the start page preserves the source workspace');
  await openFileRibbon(page);
  page.once('dialog',d=>d.accept());await fileRibbon.locator('#project-new').click();
  await page.waitForFunction(()=>document.querySelector('.project-file[data-path="main.tex"]'));
  assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true','Opening project always enters Document');
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),true,'Project Document toolbar starts open');
  const disk=await page.evaluate(async()=>(await (await folder.getFileHandle('main.tex')).getFile()).text());
  assert.match(disk,/\\usepackage\[margin=2\.2cm\]\{geometry\}/,'Fresh project writes Normal margins');
  await page.locator('#settings-open').click();assert.equal(await page.locator('[data-document-setting=marginPreset]').inputValue(),'normal');
  await page.locator('#settings-close').click();
  if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
  for(const key of ['files','includes','outline','citations'])assert.equal(await page.locator('#sidebar-'+key+'>summary').count(),1);
  await page.locator('[data-source-mode=split]').click();
  await page.locator('.project-tree').click({button:'right'});await page.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
  await createTreeEntry(page,'chapter.tex');assert.equal(await page.locator('[data-source-mode=split]').getAttribute('aria-pressed'),'true','New file preserves Split');
  assert.equal(await page.evaluate(()=>!!document.activeElement.closest('.tex-code')),true,'New Source file focuses the document body');await page.keyboard.insertText('\\section{Chapter heading}\nChapter body.');await page.locator('[data-source-mode=body]').click();
  await page.locator('#sidebar-outline [data-heading-position]').filter({hasText:'Chapter heading'}).waitFor();
  await page.locator('.project-file[data-path="main.tex"]').click();assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true','Existing file preserves Document');
  await page.locator('[data-include-target]').selectOption({label:'chapter.tex'});await page.locator('[data-include-add]').click();
  await page.locator('[data-project-region][data-file-path="chapter.tex"]').waitFor();
  assert.match(await page.locator('.ProseMirror').innerText(),/Chapter heading/);
  await page.locator('.include-row [aria-label="Remove reference (keep file)"]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-project-region][data-file-path="chapter.tex"]'));
  assert.equal(await page.locator('.project-file[data-path="chapter.tex"]').count(),1);
  await page.locator('.project-tree').click({button:'right'});await page.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
  await page.locator('[data-add-files-tab=template]').click();
  const templateLibrary=page.locator('#start-page');
  await templateLibrary.waitFor();
  assert.ok((await templateLibrary.locator('[data-kind]').evaluateAll(nodes=>nodes.map(node=>node.dataset.kind))).filter(kind=>kind==='project').length>0,
    'Adding a file to a project shares the full start-page template library');
  assert.ok(await templateLibrary.locator('[data-template-id=report-xetex]').isVisible());
  await templateLibrary.locator('[data-template-id=report-xetex]').click();
  const templateName=templateLibrary.locator('.start-name input');
  assert.equal(await templateName.inputValue(),'report.tex','The template filename is the editable default');
  assert.equal(await templateName.isEditable(),true,'Template import exposes an editable filename');
  await templateLibrary.getByRole('combobox',{name:'Document language'}).selectOption('zh');
  await templateName.fill('renamed-report.tex');
  await templateLibrary.locator('[data-create-template]').click();
  await page.locator('.project-file[data-path="renamed-report.tex"]').waitFor();
  const report=await readFile(resolve(root,'templates/editions/zh/report-xetex/bare-report-xetex.tex'),'utf8');
  assert.equal(await page.evaluate(async()=>(await (await folder.getFileHandle('renamed-report.tex')).getFile()).text()),report);
  await page.locator('#sidebar-includes>summary').click();await page.locator('#settings-open').click();
  assert.equal(await page.locator('[data-setting="interface.sidebar.includes"]').isChecked(),false,'Section state is stored in YAML');await page.locator('#settings-close').click();
  const ribbonBox=await page.locator('.floating-toolbar').boundingBox(),sidebarBox=await page.locator('#project-explorer').boundingBox();
  assert.deepEqual([ribbonBox.x,ribbonBox.y],[5,6],'Web toolbar keeps compact side and top margins');
  assert.ok(ribbonBox.x<16&&Math.abs(1440-ribbonBox.width-2*ribbonBox.x)<2,'Web toolbar spans the viewport symmetrically with the sidebar open');
  assert.ok(sidebarBox.y>ribbonBox.y+ribbonBox.height,'Sidebar starts below the toolbar');
  const desktop=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});
  desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.addInitScript(installMockNativeTex);
  const finderName='An exceptionally long LaTeX document filename with enough words to exceed the available title bar width — 校订与排版示例.tex';
  await desktop.addInitScript(finderName=>{
   window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
   window.startTitles=[];
   window.minimizeRequests=0;
   let maximized=false;
   window.lineaeDesktop={
    isMac:false,
    openGuide:async(english,id)=>{window.guideRequest=[english,id];},
    windowControls:{
     minimize:async()=>{window.minimizeRequests++;},
     isMaximized:async()=>maximized,
     toggleMaximize:async()=>{maximized=!maximized;},
     close:async()=>window.closeRequest(),
    },
    setTitle:async(name,dirty)=>startTitles.push({name,dirty}),
    onMenuAction:async fn=>{window.menuAction=fn;},
    onCloseRequested:async fn=>{window.closeRequest=fn;},
    quitApp:async()=>{window.exitRequests++;},
    closeWindow:async()=>{window.exitRequests++;},
    onFinderOpen:async()=>{},
    async takeFinderDocument(){
     if(!new URLSearchParams(location.search).has('finder')||window.finderDelivered)return null;
     window.finderDelivered=true;
     const name=finderName;
     const text='\\documentclass{article}\n\\begin{document}\nOpened from Finder\n\\end{document}\n';
     return {file:new File([text],name),handle:{name}};
    },
   };
   window.openAttempts=0;
   window.showOpenFilePicker=async()=>{openAttempts++;throw new DOMException('Cancelled','AbortError');};
  },finderName);
  const url='http://127.0.0.1:'+server.address().port;
  await desktop.goto(url);
  await desktop.locator('#native-tex-toggle').waitFor({state:'attached'});
  assert.equal(await desktop.locator('#native-tex-toggle').getAttribute('data-engine'),'xe','A fresh desktop uses XeLaTeX');
  assert.equal(await desktop.locator('.ProseMirror').getAttribute('data-paragraph-profile'),'xelatex');
  assert.equal(await desktop.locator('#native-tex-preview').isVisible(),false);
  const caption=desktop.locator('.desktop-titlebar');
  const documentTitle=caption.locator('.desktop-document-title');
  const dirtyTitle=caption.locator('.desktop-title-dirty');
  async function verifyCaptionLayout() {
    const geometry=await caption.evaluate(row=>{
     const bounds=selector=>row.querySelector(selector).getBoundingClientRect();
     const file=bounds('.desktop-file-title');
     const tabs=bounds('.ribbon-tabs');
     const close=bounds('[data-window-action=close]');
     return {filenameBeforeTabs:file.right<=tabs.left,controlsAfterTabs:close.left>=tabs.right&&close.right<=innerWidth,
      tabCenter:(tabs.left+tabs.right)/2,windowCenter:innerWidth/2};
    });
    assert.ok(geometry.filenameBeforeTabs&&geometry.controlsAfterTabs,'Filename and window controls stay on opposite sides of the tabs');
    assert.ok(Math.abs(geometry.tabCenter-geometry.windowCenter)<=1,'The tabs sit at the center of the window');
  }
  const startDialog=desktop.locator('#start-page[open]');
  const startGeometry=await startDialog.evaluate(dialog=>{
    const caption=dialog.querySelector('.start-identity');
    const rail=dialog.querySelector('.start-rail');
    const tile=rail.querySelector('.start-nav button').getBoundingClientRect();
    return {continuous:getComputedStyle(caption).backgroundColor===getComputedStyle(rail).backgroundColor,
      square:Math.abs(tile.width-tile.height)<1,height:caption.getBoundingClientRect().height};
  });
  assert.ok(startGeometry.continuous&&startGeometry.square,'The Start Page caption flows into the square-button rail');
  const launchAction=key=>startDialog.locator('[data-start-action="'+key+'"]');
  const checkActionWidths=async()=>{
    const [cancel,primary]=await Promise.all([launchAction('cancel').boundingBox(),startDialog.locator('footer button:last-child').boundingBox()]);
    assert.equal(cancel.width,primary.width);
  };
  await checkActionWidths();
  await launchAction('library-nav').click();
  const templateSearch=startDialog.locator('.desk-tools input');
  await launchAction('category-reports').waitFor();
  const overflow=startDialog.locator('.desk-categories select');
  await desktop.setViewportSize({width:2400,height:900});
  await overflow.waitFor({state:'hidden'});
  assert.equal(await startDialog.locator('.desk-categories button:visible').count(),await overflow.locator('option').count()-1);
  await desktop.setViewportSize({width:860,height:900});
  await overflow.waitFor({state:'visible'});
  assert.ok(await startDialog.locator('.desk-categories button[hidden]').count()>0);
  await desktop.setViewportSize({width:1280,height:900});
  await launchAction('category-reports').click();
  await templateSearch.fill('Report');
  const reportTile=startDialog.locator('[data-template-id="report-xetex"]');
  await reportTile.click();
  assert.equal(await reportTile.getAttribute('aria-pressed'),'true');
  await launchAction('confirm').click();
  await startDialog.locator('[data-detail-back]').click();
  assert.equal(await launchAction('category-reports').getAttribute('aria-pressed'),'true');
  assert.equal(await templateSearch.inputValue(),'Report');
  assert.equal(await reportTile.getAttribute('aria-pressed'),'true');
  await launchAction('home').click();
  assert.ok(await launchAction('blank-tile').isVisible(),'Clearing template search restores the blank document');
  await desktop.evaluate(()=>localStorage.setItem('lineae:recent-documents:v1',JSON.stringify(
    ['A','B'].map(id=>({id,name:id+'.tex',path:'/docs/'+id+'/'+id+'.tex',date:Date.now()})))));
  await launchAction('recent').click();
  await launchAction('favorite-0').click();
  await launchAction('favorite-0').hover();
  assert.equal(await launchAction('favorite-0').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await launchAction('favorites').click();
  assert.deepEqual(await startDialog.locator('.start-recent-name').allTextContents(),['A.tex']);
  await launchAction('open-nav').click();
  assert.ok(await startDialog.locator('.desk-browser aside').evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-el.closest('.start-home').querySelector('footer').getBoundingClientRect().top)<1));
  await launchAction('folder-2').click();
  assert.deepEqual(await startDialog.locator('.start-recent-name').allTextContents(),['B.tex']);
  await launchAction('recent-0').click();
  assert.equal(await launchAction('confirm').innerText(),'Open');
  await checkActionWidths();
  await desktop.evaluate(()=>localStorage.removeItem('lineae:recent-documents:v1'));
  assert.equal(startGeometry.height,48,'Desktop Start Page gives the caption controls more vertical room');
  const startMinimize=startDialog.getByRole('button',{name:'Minimize',exact:true});
  await startMinimize.click();
  assert.equal(await desktop.evaluate(()=>minimizeRequests),1,'Window buttons work on the modal start page');
  const controlBounds=()=>desktop.locator('[data-window-action=close]').boundingBox();
  const startClose=await controlBounds();
  const docsButton=desktop.locator('.guide-search button');
  const docsBounds=await docsButton.boundingBox();
  assert.equal(await desktop.locator('.account-avatar, #account-dialog').count(),0,'Release desktop cannot sign in');
  assert.ok(docsBounds.x+docsBounds.width<=(await startMinimize.boundingBox()).x);
  const bookFrames=await docsButton.evaluate(button=>{
    const root=button.parentElement, field=root.querySelector('.guide-field'), book=field.querySelector('.guide-book');
    const frames=[];
    const sample=()=>frames.push([book.getBoundingClientRect().left,field.getBoundingClientRect().left,button.getBoundingClientRect().right]);
    sample();
    button.click();
    return new Promise(resolve=>{
      const tick=()=>{
        sample();
        if(frames.length===25)resolve(frames);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  assert.ok(bookFrames[0][0]-bookFrames.at(-1)[0]>150,'The book travels left as the search field grows');
  assert.ok(new Set(bookFrames.map(frame=>Math.round(frame[0]))).size>3,'Expansion has intermediate visible positions');
  assert.ok(bookFrames.every(([book,field,right])=>Math.abs(book-field-5)<1&&Math.abs(right-bookFrames[0][2])<1));
  assert.equal(await docsButton.getAttribute('aria-label'),'Search');
  await desktop.locator('#guide-query').fill('file tree');
  await desktop.locator('#guide-results [data-section=sidebar]').waitFor();
  const selected=await desktop.locator('#guide-results [aria-selected=true]').getAttribute('data-section');
  await docsButton.click();
  assert.deepEqual(await desktop.evaluate(()=>window.guideRequest),[true,selected]);
  assert.ok(await startDialog.isVisible());
  assert.equal(startClose.height,startGeometry.height,'Window controls must fill the Start Page caption');
  assert.equal(startClose.y,0);
  const startBottom=(await startDialog.locator('.start-surface').boundingBox()).y;
  assert.equal(startBottom,startGeometry.height);
  assert.equal(startClose.x+startClose.width,1280);
  await desktop.keyboard.press('Escape');
  assert.deepEqual(await controlBounds(),startClose);
  assert.deepEqual(await docsButton.boundingBox(),docsBounds);
  assert.equal((await caption.boundingBox()).y,0);
  assert.equal((await desktop.locator('.ribbon > .tools:visible').first().boundingBox()).y,startBottom,
   'The editor commands and Start Page content must begin at the same height');
  await desktop.locator('#start-page[open]').waitFor({state:'hidden'});
  assert.equal(await desktop.locator('dialog[open]').count(),0,'Dismissing the start page returns to the document');
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name==='lineae.tex'&&dirty));
  assert.equal(await documentTitle.textContent(),'lineae.tex');
  assert.equal(await dirtyTitle.isVisible(),true);
  assert.equal(await caption.locator('.desktop-file-title + .ribbon-tab-row .ribbon-tabs[data-pill]').count(),1);
  await verifyCaptionLayout();
  const desktopRibbon=desktop.locator('header[data-desktop-chrome] .ribbon');
  await desktop.setViewportSize({width:1720,height:900});
  const openGallery=desktopRibbon.locator('.home-ribbon[data-collapsed-groups="0"] [data-ribbon-group=styles]');
  await openGallery.waitFor();
  assert.equal((await openGallery.boundingBox()).width,230,'Styles keep their default width on a wide desktop toolbar');
  await desktop.setViewportSize({width:1280,height:900});
  for(const colorScheme of ['light','dark']){
    await desktop.emulateMedia({colorScheme});
    await desktop.waitForFunction(scheme=>document.documentElement.dataset.theme===scheme,colorScheme);
    const appearance=await desktopRibbon.evaluate((ribbon,startHeight)=>{
      const header=ribbon.closest('header');
      const caption=ribbon.querySelector('.desktop-titlebar').getBoundingClientRect();
      const commands=ribbon.querySelector(':scope > .tools:not([hidden])').getBoundingClientRect();
      const shell=getComputedStyle(ribbon,'::before');
      return {
        continuous:getComputedStyle(header).backgroundColor===getComputedStyle(document.documentElement).backgroundColor,
        detached:Math.abs(commands.top-caption.bottom)<1 && commands.left>0 && commands.right<innerWidth,
        centered:Math.abs(ribbon.querySelector('.ribbon-tab-row').getBoundingClientRect().y+
          ribbon.querySelector('.ribbon-tab-row').getBoundingClientRect().height/2-(caption.y+caption.height/2))<1,
        sharedHeight:Math.abs(caption.height-startHeight)<1,
        roundedPanel:shell.content!=='none' && parseFloat(shell.borderRadius)>0 && parseFloat(shell.borderRadius)<commands.height/2 && shell.boxShadow!=='none',
      };
    },startGeometry.height);
    assert.deepEqual(appearance,{continuous:true,detached:true,centered:true,sharedHeight:true,roundedPanel:true},colorScheme+' desktop chrome');
  }
  await desktop.emulateMedia({colorScheme:'light'});
  await caption.locator('#toolbar-collapse').click();
  assert.equal(await desktopRibbon.evaluate(ribbon=>getComputedStyle(ribbon,'::before').content),'none',
    'Collapsing the toolbar removes the command panel background');
  await revealToolbar(desktop);
  assert.equal(await caption.locator('.desktop-titlebar-drag[data-tauri-drag-region]').count(),1);
  assert.equal(await caption.locator('button[data-tauri-drag-region]').count(),0);
  await caption.getByRole('button',{name:'Maximize',exact:true}).click();
  await caption.getByRole('button',{name:'Restore window',exact:true}).click();
  await caption.getByRole('button',{name:'Maximize',exact:true}).waitFor();
  await desktop.locator('#settings-open').click();
  assert.equal(await desktop.locator('[data-setting="typesetting.defaultEngine"]').inputValue(),'xelatex');
  await desktop.locator('#settings-close').click();
  await desktop.keyboard.press('Control+o');
  await desktop.waitForFunction(()=>openAttempts===1);
  assert.equal(await desktop.locator('dialog[open]').count(),0,'Cancelling the system picker leaves the editor in place');

  await desktop.goto(url+'/?native-workspace=1');
  const launch=desktop.locator('#start-page');
  await launch.waitFor();
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name===''&&!dirty));
  assert.equal(await desktop.evaluate(()=>nativeProbe.calls.some(({command})=>command==='native_tex_open')),false,
    'Desktop startup waits to typeset until a document is shown');
  await launch.locator('[data-start-action=file]').click();
  await desktop.waitForFunction(()=>document.querySelector('#start-page').getAttribute('aria-busy')==='false');
  assert.equal(await launch.isVisible(),true,'Cancelling the picker keeps the start page open');
  await launch.locator('[data-start-action=blank]').click();
  await launch.waitFor({state:'hidden'});
  await desktop.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current');
  assert.equal(await desktop.locator('#native-tex-preview').isVisible(),false);
  const body=desktop.locator('.document-page .ProseMirror');
  await body.click();
  await desktop.keyboard.type('Hello world');
  await desktop.waitForFunction(()=>document.querySelector('#native-tex-preview').dataset.state==='current');
  assert.equal(await body.evaluate(el=>el.contains(document.activeElement)&&el.editor.state.doc.textContent.includes('Hello world')),true);

  await openFileRibbon(desktop);
  const exportPdf=desktop.locator('#native-tex-export');
  const startControl=desktop.locator('#open-start-page');
  for(const control of [startControl,exportPdf]){
    assert.equal(await control.evaluate(node=>node.parentElement.matches('.ribbon-command-grid')&&
      node.closest('[data-ribbon-group=file-document]')!==null),true);
    assert.equal(await control.locator('svg.ui-icon').count(),1);
  }
  await revealRibbonControl(desktop,'file-document',exportPdf);
  assert.equal(await exportPdf.isEnabled(),true);
  const [startBounds,exportBounds]=await Promise.all([startControl.boundingBox(),exportPdf.boundingBox()]);
  assert.ok(startBounds&&exportBounds&&startBounds.y+startBounds.height<=exportBounds.y,'Start page and Export PDF use separate rows');
  await desktop.setViewportSize({width:390,height:900});
  await desktop.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await verifyCaptionLayout();
  await caption.getByRole('button',{name:'Scroll toolbar tabs right'}).click();
  assert.ok(await caption.locator('.ribbon-tabs').evaluate(el=>el.scrollLeft>0));
  await revealRibbonControl(desktop,'file-document',exportPdf);
  assert.equal(await startControl.isVisible(),true,'Both commands are accessible from the narrow File ribbon');
  await desktop.keyboard.press('Escape');
  await desktop.setViewportSize({width:1280,height:900});

  const openCount=()=>desktop.evaluate(()=>nativeProbe.calls.filter(({command})=>command==='native_tex_open').length);
  const openBefore=await openCount();
  await desktop.locator('[data-source-mode=split]').click();
  await desktop.locator('#native-tex-preview[data-split] canvas').first().waitFor();
  await desktop.locator('[data-source-mode=body]').click();
  await body.waitFor();
  assert.equal(await openCount(),openBefore,'Switching proof views reuses the open document session');
  await desktop.locator('[data-source-mode=source]').click();
  const desktopSource=desktop.locator('.cm-content');
  await desktopSource.click();await desktop.keyboard.press('Control+End');await desktop.keyboard.insertText('% Keep this draft');
  await desktop.evaluate(()=>{window.exitRequests=0;});
  await caption.getByRole('button',{name:'Close window'}).click();
  const confirmation=desktop.locator('.save-changes-dialog[open]');
  await confirmation.waitFor();
  await desktop.evaluate(()=>{closeRequest();menuAction('new');menuAction('quit');});
  await desktop.waitForTimeout(100);
  assert.match(await desktopSource.textContent(),/Keep this draft/,'Draft must survive while the desktop prompt is pending');
  assert.equal(await confirmation.count(),1);
  assert.equal(await desktop.evaluate(()=>exitRequests),0);
  await confirmation.locator('[data-save-choice=cancel]').click();
  assert.equal(await desktopSource.evaluate(el=>el.contains(document.activeElement)),true,'Cancel returns focus to the source editor');
  assert.equal(await desktopSource.evaluate(el=>el.contains(document.getSelection().focusNode)),true,'The native typing range is back inside the source editor');
  await desktop.keyboard.type(' still editable');
  await desktop.waitForFunction(()=>document.querySelector('.cm-content')?.textContent.includes('Keep this draft still editable'));
  await desktop.evaluate(()=>menuAction('quit'));
  await confirmation.locator('[data-save-choice=discard]').click();
  await desktop.waitForFunction(()=>exitRequests===1);

  await desktop.goto(url+'/?finder=1&native-workspace=1');
  await desktop.locator('.ProseMirror').getByText('Opened from Finder',{exact:true}).waitFor({state:'attached'});
  await desktop.waitForFunction(finderName=>startTitles.some(({name,dirty})=>name===finderName&&!dirty),finderName);
  assert.equal(await documentTitle.textContent(),finderName);
  assert.equal(await documentTitle.getAttribute('title'),finderName);
  assert.equal(await dirtyTitle.isVisible(),false);
  assert.equal(await documentTitle.evaluate(el=>el.scrollWidth>el.clientWidth&&getComputedStyle(el).textOverflow==='ellipsis'),true);
  await verifyCaptionLayout();
  await desktop.setViewportSize({width:390,height:900});
  await verifyCaptionLayout();
  assert.ok(await documentTitle.evaluate(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth));
  await desktop.setViewportSize({width:1280,height:900});
  const repeated='好了朱墨涵坏坏感觉没有那么'.repeat(40);
  const wrappedSource='\\documentclass[UTF8]{ctexart}\n\\usepackage[margin=22.3mm,paperwidth=12.2cm]{geometry}\n\\begin{document}\n前页\n\\newpage\n\n'+repeated+'\n\\end{document}';
  await desktop.locator('input#file').setInputFiles({name:'wrapped.tex',mimeType:'text/plain',buffer:Buffer.from(wrappedSource)});
  const wrapped=body.locator('p').filter({hasText:repeated.slice(0,12)}).first();
  await desktop.locator('.document-status input[type=range]').evaluate(el=>{el.value='146';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await wrapped.scrollIntoViewIfNeeded();
  await desktop.evaluate(()=>document.fonts.ready);
  const rows=await wrapped.evaluate(block=>{
    const range=document.createRange(),walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),rows=new Map();
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(node.parentElement.closest('.ProseMirror-widget'))continue;
      for(let i=0;i<node.length;i++){
        range.setStart(node,i);range.setEnd(node,i+1);
        const rect=range.getBoundingClientRect(),y=rect.top+rect.height/2;
        if(y<160||y>innerHeight-100)continue;
        rows.set(y,{x:rect.right,y,head:block.closest('.ProseMirror').editor.view.posAtDOM(node,i+1)});
      }
    }
    return [...rows.values()];
  });
  const row=rows[1];
  await desktop.mouse.click(row.x+4,row.y);
  await desktop.waitForFunction(({x,y,head})=>{
    const box=document.querySelector('.document-caret').getBoundingClientRect();
    return document.querySelector('.document-page .ProseMirror').editor.state.selection.head===head &&
      Math.abs(box.x-x)<3 && box.top<=y && box.bottom>=y;
  },row);
  await desktop.mouse.move(row.x-80,row.y);await desktop.mouse.down();
  await desktop.mouse.move(rows[3].x-75,rows[3].y,{steps:8});await desktop.mouse.up();
  await desktop.waitForFunction(()=>document.querySelectorAll('.document-selection span').length===3);
  await desktop.close();

  const fallback=await browser.newPage({viewport:{width:390,height:810},locale:'en-US'});
  fallback.on('pageerror',e=>errors.push(e.message));
  await fallback.addInitScript(()=>{window.showOpenFilePicker=undefined;});
  await fallback.goto(url);
  await openFileRibbon(fallback);
  const browse=await revealRibbonControl(fallback,'file-document',fallback.locator('[data-tool=open]'));
  const choose=fallback.waitForEvent('filechooser');
  await browse.click();
  await (await choose).setFiles({name:'local.tex',mimeType:'text/plain',
    buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\nBrowser file selection\n\\end{document}\n')});
  await fallback.locator('.ProseMirror').getByText('Browser file selection',{exact:true}).waitFor();
  assert.equal(await fallback.locator('input[type=file]').count(),1,'The editor reuses the local file chooser');
  await fallback.close();
  const mac=await browser.newPage({locale:'en-US'});
  await mac.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'MacIntel'}));
  await mac.goto(url);
  await mac.locator('button[data-group=modules]').click();
  await mac.locator('#modules-panel [aria-controls=document-objects]').click();
  const closeModule=mac.locator('#document-objects .module-caption button');
  assert.ok(await closeModule.evaluate(b=>b===b.parentElement.firstElementChild&&getComputedStyle(b,'::before').borderRadius==='50%'));
  await closeModule.click();
  await mac.locator('button[data-group=home]').click();
  const paste=mac.locator('.rb-large-wrap');
  const pasteOptions=await revealRibbonControl(mac,'clipboard',paste.getByRole('button',{name:'More options'}));
  const pasteMenu=paste.locator('.ribbon-menu');
  const pasteBox=await paste.boundingBox(),optionsBox=await pasteOptions.boundingBox();
  const caretBox=await pasteOptions.locator('svg').boundingBox();
  assert.ok(Math.abs(caretBox.x+caretBox.width/2-pasteBox.x-pasteBox.width/2)<.5);
  for(const distance of [2,pasteBox.width-2]){
    await mac.mouse.click(pasteBox.x+distance,optionsBox.y+optionsBox.height/2);
    await pasteMenu.getByRole('menuitem',{name:'Keep text only'}).waitFor();
    await pasteOptions.click();
    await pasteMenu.waitFor({state:'hidden'});
  }
  await mac.locator('.rb-find').click();
  assert.ok(await mac.locator('.document-find-close').evaluate(close=>close===close.parentElement.firstElementChild&&getComputedStyle(close,'::before').borderRadius==='50%'),'macOS Find uses a leading circular close control');
  const findPanel=mac.locator('.document-find');
  assert.equal(await findPanel.evaluate(el=>getComputedStyle(el).animationName),'workspace-panel-enter');
  assert.equal(await mac.locator('.document-find-close').evaluate(el=>getComputedStyle(el,'::before').boxShadow),'none');
  for(const field of await findPanel.locator('input').all())assert.ok((await field.boundingBox()).height<=26);
  await mac.locator('#project-toggle').click();
  assert.equal(await findPanel.isVisible(),false,'Opening the file tree dismisses document find');
  await mac.locator('.rb-find').click();
  assert.equal(await mac.locator('#project-explorer').isVisible(),false,'Opening document find dismisses the file tree');
  await mac.locator('.document-find-close').click();
  await mac.locator('[data-source-mode=source]').click();
  await mac.locator('#project-toggle').click();
  await mac.locator('.tex-actions').getByRole('button',{name:'Find and replace',exact:true}).click();
  await mac.locator('.cm-search').waitFor();
  assert.equal(await mac.locator('#project-explorer').isVisible(),false,'Opening source find dismisses the file tree');
  await mac.locator('#project-toggle').click();
  assert.equal(await mac.locator('.cm-search').count(),0,'Opening the file tree dismisses source find');
  await mac.locator('#project-toggle').click();
  await mac.locator('[data-source-mode=body]').click();
  await mac.locator('.ribbon-tabs [data-group=insert]').click();
  await mac.getByRole('button',{name:'TikZ',exact:true}).click();
  assert.ok(await mac.locator('.tikz-studio-close').evaluate(close=>close===close.parentElement.firstElementChild&&getComputedStyle(close,'::before').backgroundColor==='rgb(255, 96, 88)'),'macOS TikZ uses a leading red close control');
  await mac.locator('.tikz-studio-close').click();
  await mac.close();
  await verifyRecentCommandsAndPaper(browser,url);
  await verifyDocumentModules(browser,url);
  await require('./engine-presentation-browser.cjs')(browser,url);
  await verifyMacStartupCaption(browser,url);
  await require('./start-page-browser.cjs')(browser,url);
  assert.deepEqual(errors,[]);console.log('PASS: file ribbon, template picker, project navigation, native startup and browser file chooser');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
