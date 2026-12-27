const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {chromium}=require('playwright');
const {createXeReferenceServer,openEngineReference}=require('./xe-reference-page.cjs');
const {setIndentOnSave}=require('./workspace-ui-helpers.cjs');

async function checkSource(page,expected){
  await page.locator('[data-source-mode=source]').click();
  const lines=page.locator('.cm-content .cm-line');
  await lines.first().waitFor();
  assert.equal((await lines.allTextContents()).join('\n'),expected.replaceAll('\r\n','\n'));
  await page.locator('[data-source-mode=body]').click();
}
async function open(page,name,source){
  await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.waitForFunction(file=>document.querySelector('.tex-filename')?.textContent===file,name);
}
async function checkSettings(page,specimens){
  const source=['\\documentclass{article}','\\usepackage{titling,iftex} % shared',
    '\\pretitle{\\begin{center} % keep','  \\large}','\\posttitle{\\end{center}}',
    '\\begin{document}','Body.','\\end{document}',''].join('\r\n');
  await open(page,'setup.tex',source);
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel').getByRole('button',{name:'Packages',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Packages'});
  const pre=dialog.getByRole('group',{name:'\\pretitle'});
  await pre.locator('textarea').fill('{');
  await dialog.getByRole('button',{name:'Apply options'}).click();
  await dialog.locator('.module-status:not([hidden])').waitFor();
  await pre.locator('textarea').fill('\\begin{center} % keep\n  \\small');
  await dialog.getByRole('button',{name:'Apply options'}).click();
  await dialog.getByRole('button',{name:'Load package',exact:true}).click();
  const search=dialog.getByRole('textbox',{name:'Package name'});
  for(const {name} of specimens){
    if(name==='titling')continue;
    await search.fill(name);
    assert.equal(await dialog.getByRole('button',{name,exact:true}).count(),1,name);
  }
  await search.fill('typearea');
  await dialog.getByRole('button',{name:'typearea',exact:true}).click();
  await dialog.getByRole('combobox',{name:'Common options'}).selectOption('DIV');
  assert.equal(await dialog.getByRole('textbox',{name:'Value',exact:true}).inputValue(),'10');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await dialog.locator('.module-caption button').click();
  await checkSource(page,source.replace('\\large','\\small'));
}
async function checkArguments(page){
  const source=['\\documentclass{article}','\\usepackage{xstring} % keep','\\begin{document}',
    'Before \\StrLeft{Bravo}{3} after.','\\end{document}',''].join('\r\n');
  await open(page,'arguments.tex',source);
  const atom=page.locator('.ProseMirror [data-raw-inline]').first();
  assert.equal(await atom.innerText(),'Bra');
  await atom.dblclick();
  const dialog=page.locator('dialog#macro-arguments[open]');
  await dialog.getByLabel('Characters',{exact:true}).fill('4');
  await dialog.locator('button[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await atom.innerText(),'Brav');
  await checkSource(page,source.replace('{3}','{4}'));
}
const labels={
  datetime2:'2020',calculator:'9',fp:'7.000000000000000000',pgfmath:'5',multido:'2 5 8',
  ifdraft:'Implicit',xifthen:'Odd',etoolbox:'True',xparse:'StarInput',
  translations:'Hello',translator:'Hello',babel:'English',polyglossia:'Scoped',
  siunitx:'2 m to 4 m',mhchem:'2 H₂ + O₂ → 2 H₂O',csquotes:'“Outer ‘Inner’”',
  listings:'a+b',fancyvrb:'a+b',fmtcount:'twenty-first',mfirstuc:'Blue Moon',
  xstring:'bXnXna',textcase:'ABcd',alphalph:'AB',xfp:'3.33',numprint:'1 234 kg',
};
const objectEdits={
  tasks:['Columns','2','3'],subfig:['Second caption','Long','Revised'],
  subfigure:['Second caption','Long','Revised'],subcaption:['Subcaption','Small','Revised'],
  bicaption:['Second title','Second','Revised'],topcapt:['Title','Long','Revised'],
};
async function checkPackageHistory(page,source,changed){
  await checkSource(page,changed);
  const para=page.locator('.ProseMirror p').filter({hasText:'Closing text.'}).first();
  await para.click();
  await page.keyboard.press('ControlOrMeta+z');
  await checkSource(page,source);
  await para.click();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await checkSource(page,changed);
  const [download]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('ControlOrMeta+s')]);
  const text=await readFile(await download.path(),'utf8');
  assert.equal(text,changed);
  await open(page,'changed-'+(await download.suggestedFilename()),text);
  await checkSource(page,changed);
}

// Each edit must affect the selected object, including when a following
// paragraph shares the same source block (geometry and wraptable).
const previewEdits={
  mathtools:['pair','{x}','{y}'],empheq:['equation','42','67'],
  geometry:['geometry','Shift','Inset'],fontspec:['font','\\demo Sans','\\demo Test'],
  graphicx:['rotate','Turn','Flip'],float:['figure','Here','Title'],
  wrapfig:['wrap','Wrapped','Changed'],adjustbox:['scale','WideWord','WideTitle'],
  makecell:['cell','Second','Third'],xltabular:['table','Cell','Entry'],
  tikz:['node','Inline','Label'],'tikz-cd':['diagram','"f"','"g"'],
  chemfig:['molecule','H-O-H','H-S-H'],mdframed:['frame','Inner','Edited'],
  pdfpages:['pdfpages','pages=2','pages=1'],svg:['svg','{figure}','{figure.svg}'],
};

async function replaceInline(page,raw,original,updated){
  await raw.evaluate(el=>el.sourceBlockCommands().find(c=>c.id==='edit-block-inline').run());
  const panel=raw.locator('.inline-block-source .cm-content');
  await panel.waitFor();
  assert.equal(await panel.innerText(),original);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(updated);
  await page.keyboard.press('ControlOrMeta+Enter');
  await panel.waitFor({state:'detached'});
}

async function checkAttachment(page,sample,source){
  const fs=require('node:fs/promises');
  const {join}=require('node:path');
  const {previewPdf}=require('./fixtures/preview-pdf.cjs');
  const dir=await fs.mkdtemp(join(require('node:os').tmpdir(),'lineae-preview-'));
  const svg=sample.name==='svg';
  const owner=page.locator('.ProseMirror [data-package-preview="'+sample.name+'"]');
  const color=()=>owner.locator('canvas').evaluate(c=>[...c.getContext('2d').getImageData(1,1,1,1).data]);
  try{
    if(svg){
      const name='svg-inkscape/figure_svg-tex.pdf';
      await fs.mkdir(join(dir,'svg-inkscape'));
      await fs.writeFile(join(dir,'figure.svg'),'<svg xmlns="http://www.w3.org/2000/svg"/>');
      await fs.writeFile(join(dir,name),previewPdf());
      await fs.writeFile(join(dir,name+'_tex'),'\\includegraphics[width=60mm]{'+name+'}Overlay');
    }else await fs.writeFile(join(dir,'pages.pdf'),previewPdf());
    await open(page,'attached-'+sample.name+'.tex',source);
    await page.locator('button[data-group=files]').click();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('[data-tool=assets]').click()]);
    await picker.setFiles(dir);
    if(svg){
      assert.deepEqual(await color(),[255,0,0,255]);
      assert.equal(await owner.innerText(),'Overlay');
      return;
    }
    assert.deepEqual(await color(),[0,255,0,255]);
    await page.locator('.document-page[data-page-count="3"]').first().waitFor();
    await replaceInline(page,owner,sample.body,sample.body.replace('pages=2','pages=1'));
    assert.deepEqual(await color(),[255,0,0,255]);
    await page.locator('.ProseMirror p').last().click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await color(),[0,255,0,255]);
  }finally{
    await fs.rm(dir,{recursive:true,force:true});
  }
}

async function checkPreview(page,sample,source){
  if(sample.name==='tcolorbox'){
    const lower=page.locator('.ProseMirror [data-box-lower]');
    assert.equal(await lower.innerText(),'Lower');
    await lower.click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.insertText('X');
    await checkPackageHistory(page,source,source.replace('Lower','LowerX'));
    return;
  }
  const [kind,from,to]=previewEdits[sample.name];
  const attachment=kind==='svg'||kind==='pdfpages';
  const raw=page.locator('.ProseMirror [data-raw]').first();
  if(attachment){
    assert.equal(await raw.innerText(),sample.body);
  }else{
    assert.equal(await raw.getAttribute('data-package-preview'),kind);
    if(kind==='geometry')assert.equal(await page.locator('.document-page').first().getAttribute('data-page-count'),'3');
    if(kind==='wrap')await page.locator('.ProseMirror p').filter({hasText:'Text'}).first().waitFor();
    if(kind==='diagram'||kind==='pair'||kind==='equation'){
      const errors=await raw.locator('math-field').evaluateAll(fields=>fields.map(f=>f.errors));
      assert.deepEqual(errors,kind==='diagram'?[[],[],[]]:[[]]);
    }
  }
  const original=JSON.parse(await raw.getAttribute('data-raw-source'));
  assert.ok(original.includes(from));
  await replaceInline(page,raw,original,original.replace(from,to));
  if(!attachment)assert.equal(await raw.getAttribute('data-package-preview'),kind);
  await checkPackageHistory(page,source,source.replace(sample.body,sample.body.replace(from,to)));
}

async function checkObjectEdit(page,sample,source){
  const [field,before,value]=objectEdits[sample.name];
  await page.locator('button[data-group=modules]').click();
  await page.locator('#modules-panel [aria-controls=document-objects]').click();
  const dialog=page.locator('#document-objects');
  await dialog.getByRole('button',{name:sample.name==='tasks'?'Tasks':'Captions',exact:true}).click();
  const input=dialog.getByLabel(field,{exact:true});
  assert.equal(await input.inputValue(),before);
  const apply=dialog.getByRole('button',{name:'Apply',exact:true});
  await input.fill(sample.name==='tasks'?'0':'}');
  await apply.click();
  await dialog.locator('.module-status:not([hidden])').waitFor();
  await input.fill(value);
  await apply.click();
  assert.equal(await input.inputValue(),value);
  await dialog.locator('.module-caption button').click();
  await checkPackageHistory(page,source,source.replace(sample.body,sample.body.replace(before,value)));
  if(sample.name==='subcaption'){
    const label=page.locator('[data-package-preview=figure] .package-subcaption');
    assert.equal(await label.textContent(),'(a) Re\u00advised');
  }
}
async function checkDerivative(page,source){
  const formula=page.locator('.ProseMirror math-field').first();
  await formula.waitFor();
  const math=await formula.evaluate(field=>({expanded:field.getValue('latex-expanded'),errors:field.errors}));
  assert.deepEqual(math.errors,[]);
  assert.match(math.expanded,/\\frac/);
  assert.equal(math.expanded.match(/\^(?:2|\{2\})/g)?.length,2,math.expanded);
  await formula.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+C');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex.endsWith('+C'));
  await checkPackageHistory(page,source,source.replace('{x}$','{x}+C$'));
}

// Exercise the package's visible result, then edit a literal through the
// normal context menu. Select by field value so repeated source text cannot
// accidentally target a short caption or a different command.
const contentEdits={
  endnotes:'Later',tablefootnote:'Below',datetime:['2020','2021'],refcount:['37','41'],
  'zref-savepos':'Found',contour:'Outline',menukeys:['File>Open','File>OpenX'],ruby:'Reading',
  scalefnt:'Large',letterspace:'Wide',hanging:'Wrapped',tabto:'Right',trimclip:'Clip',
  collectbox:'Framed',afterpage:'Deferred',everypage:'Once',pagecolor:'Restored',dirtree:'Leaf',
  pgf:'Placed',pgfkeys:'New',keyval:'Left,Right','tikz-3dplot':['120','125'],floatrow:'Data',
  supertabular:'Header',blkarray:'B',thmbox:'Small',ocgx2:'Toggle',forest:'Right',
  bussproofs:'Together',textpos:'Absolute',preview:'Inside',typearea:'Reflow',
  scrextend:'Unequal',footnote:'Second',footnotehyper:'Linked',hypcap:'Target',newfloat:'Result',
};
async function changeContent(page,owner,before,value){
  await owner.click({button:'right'});
  const contents=page.locator('[data-command=edit-package-content]:visible');
  if(await contents.count())await contents.click();
  else await page.locator('[data-command=edit-macro-arguments]:visible').click();
  const dialog=page.locator('dialog#macro-arguments[open]');
  await dialog.waitFor();
  const fields=dialog.locator('textarea');
  const index=await fields.evaluateAll((areas,original)=>areas.findIndex(field=>field.value===original),before);
  assert.notEqual(index,-1,before);
  await fields.nth(index).fill(value);
  await dialog.locator('button[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
}

async function checkContent(page,sample,source){
  const edit=contentEdits[sample.name];
  const [before,value]=Array.isArray(edit)?edit:[edit,edit+'X'];
  const owner=page.locator('.ProseMirror [data-package-preview]').filter({hasText:before.split('>').at(-1)}).first();
  await changeContent(page,owner,before,value);
  const check=()=>page.locator('.ProseMirror [data-package-preview]').filter({hasText:value.split('>').at(-1)}).first().waitFor();
  await check();
  await checkPackageHistory(page,source,source.replace(sample.body,sample.body.replace(before,value)));
  await check();
}

async function checkTextAsset(page,sample,source){
  const {attachments}=await import('./fixtures/package-extension.mjs');
  const fs=require('node:fs/promises');
  const {join}=require('node:path');
  const dir=await fs.mkdtemp(join(require('node:os').tmpdir(),'lineae-data-'));
  try{
    await fs.mkdir(join(dir,'part'));
    for(const [name,text] of Object.entries(attachments))await fs.writeFile(join(dir,name),text);
    const inline=sample.body.includes('DTLread');
    const raw=page.locator(inline?'.ProseMirror p':'.ProseMirror [data-raw]').filter({hasText:sample.body});
    assert.equal(inline?await raw.textContent():await raw.innerText(),sample.body);
    await page.locator('button[data-group=files]').click();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('[data-tool=assets]').click()]);
    await picker.setFiles(dir);
    const text=inline?await page.locator('.ProseMirror p').filter({hasText:'Rows'}).filter({has:page.locator('[data-package-preview=rowcount]')}).innerText():
      await page.locator('.ProseMirror [data-package-preview]').first().innerText();
    if(inline){
      await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror p')].some(p=>p.textContent.replaceAll('\u200b','')==='2Rows2'));
    }else assert.ok(text.includes(sample.expected),text);
    if(sample.body.includes('columns={Y}'))assert.equal(text.replace(/\s/g,''),'Y4243');
    if(sample.body.includes('listinginput'))assert.equal(text.trim().replace(/\s/g,''),'8Literal');
    await checkSource(page,source);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
}

const extensionOwners=new Set([...Object.keys(contentEdits),'subfig','subfigure','bicaption','topcapt','tasks','aliascnt','chngcntr','totcount','xsim']);
async function openTestProject(page,files){
  await page.evaluate(async files=>{
    const root=await navigator.storage.getDirectory();
    const folder=await root.getDirectoryHandle('extension-chapter',{create:true});
    for(const [name,text] of Object.entries(files)){
      const file=await folder.getFileHandle(name,{create:true}),writer=await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
    window.showDirectoryPicker=async()=>folder;
  },files);
  await page.locator('button[data-group=files]').click();
  await page.locator('#project-open').click();
}
async function verifySavedProject(page,files){
  await page.keyboard.press('ControlOrMeta+s');
  await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]')?.textContent.includes('Saved'));
  const disk=await page.evaluate(async names=>{
    const folder=await showDirectoryPicker(),saved={};
    for(const name of names)saved[name]=await (await (await folder.getFileHandle(name)).getFile()).text();
    return saved;
  },Object.keys(files));
  assert.deepEqual(disk,files);
}

async function replaceGlyph(page,field,from,to){
  await field.click();
  await field.evaluate((f,from)=>{
    const at=f._mathfield.model.atoms.findIndex(atom=>atom.value===from);
    if(at<1)throw Error('Missing glyph '+from);
    f.selection={ranges:[[at-1,at]],direction:'forward'};
  },from);
  await page.keyboard.insertText(to);
}

async function checkFormulaChapter(page){
  const main=['\\documentclass{article}','\\RequirePackage{dsfont,braket,faktor} % shared',
    '\\begin{document}','Root.','','\\input{chapter}','','\\end{document}',''].join('\r\n');
  const chapter=['Before.','','$\\mathds{R}$ and $\\bra{x}$, $\\faktor[\\mathrm]{G}{H}$. % keep',
    '','After.',''].join('\r\n');
  const files={'main.tex':main,'chapter.tex':chapter};
  await openTestProject(page,files);
  const region=page.locator('[data-file-path="chapter.tex"]');
  const fields=region.locator('math-field');
  await fields.nth(2).waitFor();
  assert.deepEqual(await fields.evaluateAll(list=>list.flatMap(f=>f.errors)),[]);
  await replaceGlyph(page,fields.nth(2),'G','K');
  const check=value=>page.waitForFunction(value=>[...document.querySelectorAll('[data-file-path="chapter.tex"] .math-inline')]
    .some(n=>n.dataset.latex==='\\faktor[\\mathrm]{'+value+'}{H}'),value);
  await check('K');
  await region.locator('p').first().click();
  await page.keyboard.press('ControlOrMeta+z');
  await check('G');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await check('K');
  await verifySavedProject(page,{...files,'chapter.tex':chapter.replace('{G}','{K}')});
}

async function checkChapter(page){
  const main=['\\documentclass{article}','\\RequirePackage{forest,pgfplotstable} % shared',
    '\\begin{document}','Root.','','\\input{chapter}','','\\end{document}',''].join('\r\n');
  const chapter=['Before.','','\\begin{forest}[Same[Same][Same]]\\end{forest}','','% keep',
    '','\\pgfplotstabletypeset[col sep=comma,columns={Y}]{data.csv}','','After.',''].join('\r\n');
  const csv='X,Y\r\n1,42\r\n2,43\r\n';
  const files={'main.tex':main,'chapter.tex':chapter,'data.csv':csv};
  await openTestProject(page,files);
  const region=page.locator('[data-file-path="chapter.tex"]');
  const tree=region.locator('[data-package-preview=tree]');
  const data=region.locator('[data-package-preview=data]');
  assert.equal((await data.innerText()).replace(/\s/g,''),'Y4243');
  await tree.click({button:'right'});
  await page.locator('[data-command=edit-package-content]:visible').click();
  const dialog=page.locator('dialog#macro-arguments[open]');
  const second=dialog.locator('textarea').nth(1);
  const apply=dialog.locator('button[type=submit]');
  await second.fill('Bad][Value');
  await apply.click();
  await dialog.locator('.module-status:not([hidden])').waitFor();
  await second.fill('Revised');
  await apply.click();
  await dialog.waitFor({state:'hidden'});
  const check=async middle=>assert.deepEqual(await tree.locator('.package-entry').allTextContents(),['Same',middle,'Same']);
  await check('Revised');
  await region.locator('p').first().click();
  await page.keyboard.press('ControlOrMeta+z');
  await check('Same');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await check('Revised');
  await verifySavedProject(page,{...files,'chapter.tex':chapter.replace('[Same]','[Revised]')});
  await tree.click({button:'right'});
  await page.locator('[data-command=open-block-split]:visible').click();
  await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='chapter.tex');
  assert.equal(await page.evaluate(()=>getSelection().toString()),'\\begin{forest}[Same[Revised][Same]]\\end{forest}');
}

const boxEdits={
  'fr-fancy':'Second',framed:'Second frame.',ifthen:'Other',todonotes:'Check the proof.',
  graphics:'More',adjustbox:'A framed and sized line of text.',caption:'Example',subcaption:'First',
  bookmark:'Bookmark content.',tcolorbox:'small box',xfrac:['5','6'],units:'s',relsize:'ABC',
  pbox:['First\\\\Second','First\\\\Third'],dashrule:['30mm','25mm'],eqparbox:'Second',makebox:'Label',fancybox:'Double',
};
async function checkBoxes(page,sample,source){
  const {name,expected,combined}=sample;
  const owner=page.locator('.ProseMirror [data-package-preview]');
  await owner.first().waitFor();
  const text=await page.locator('.ProseMirror').first().innerText();
  assert.ok(text.includes(expected)&&!text.includes('\\'),name+' '+text);
  if(name==='dashrule'){
    const line=owner.locator('.package-dash');
    const width=combined?30:15,box=await line.boundingBox();
    assert.ok(Math.abs(box.width-width*96/25.4)<1);
    const filled=await line.evaluate(el=>parseFloat(el.style.backgroundSize));
    const pitch=(combined?3:4)*96/72.27;
    assert.ok(Math.abs(filled-Math.floor(width*96/25.4/pitch)*pitch)<.01);
  }
  if(name==='caption')assert.ok(text.includes(combined?'Figure 2: Example':'Figure 1: Label'),text);
  if(name==='subcaption')assert.ok(text.includes(combined?'(a) First':'(a) Label'),text);
  if(name==='ifthen')assert.ok(!text.includes(combined?'Wrong':'No'));
  if(name==='adjustbox')await owner.locator('.package-transform.package-boxed').waitFor();
  if(name==='eqparbox'&&combined){
    const widths=await owner.locator('.package-box').evaluateAll(elements=>elements.map(el=>getComputedStyle(el).width));
    assert.equal(widths.length,3);
    assert.equal(widths[0],widths[1]);
  }
  if(!combined)return;
  const edit=boxEdits[name];
  const [before,after]=Array.isArray(edit)?edit:[edit,edit+'X'];
  const target=name==='pbox'||name==='dashrule'?owner.first():owner.filter({hasText:before}).last();
  await changeContent(page,target,before,after);
  const next=name==='framed'?sample.body.replace(before,after):sample.body.replace('{'+before+'}','{'+after+'}');
  assert.notEqual(next,sample.body);
  await checkPackageHistory(page,source,source.replace(sample.body,next));
  if(name==='dashrule')assert.ok(Math.abs((await owner.locator('.package-dash').boundingBox()).width-25*96/25.4)<1);
  else await owner.filter({hasText:name==='pbox'?'Third':after}).first().waitFor();
}

async function checkRendered(page,sample){
  const owner=page.locator('.ProseMirror [data-package-preview]');
  await owner.first().waitFor({state:'attached'});
  const editor=page.locator('.ProseMirror').first();
  if(sample.name==='zref-savepos')await owner.filter({hasText:'Found'}).waitFor();
  const text=await editor.innerText();
  assert.ok(text.includes(sample.expected),text);
  assert.ok(!text.includes('\\'),text);
  if(['subfig','subfigure','topcapt'].includes(sample.name))assert.ok(!text.includes('Short'),text);
  if(sample.name==='ocgx2'){
    assert.ok(!text.includes('Secret'));
    const toggle=editor.getByRole('button',{name:'Toggle'});
    await toggle.click();
    assert.ok((await editor.innerText()).includes('Secret'));
    await toggle.click();
  }
  if(sample.name==='tasks'){
    const boxes=await owner.locator('.package-matrix > span').evaluateAll(cells=>cells.map(c=>c.getBoundingClientRect()));
    assert.ok(boxes[1].left>boxes[0].left+100&&Math.abs(boxes[1].top-boxes[0].top)<1);
  }
  if(sample.name==='ruby')assert.equal(await owner.locator('rt').textContent(),'Reading');
  if(sample.name==='datetime')assert.ok(text.includes('Wed 15th Apr, 2020'));
  if(sample.name==='pgfkeys')assert.ok(!text.includes('Old'));
}

async function checkFormula(page,sample,source){
  const fields=page.locator('.document-page .ProseMirror math-field');
  const output=await fields.evaluateAll(elements=>elements.map(f=>({
    errors:f.errors,ink:f.shadowRoot.querySelector('.ML__base')?.innerText,expanded:f.getValue('latex-expanded'),
    missing:f.shadowRoot.querySelector('.ML__error')?.textContent,
  })));
  const expectedFields=sample.body.match(/\$[^$]+\$|\\begin\{align\}|\\\[/g).length;
  assert.equal(output.length,expectedFields+(sample.combined&&sample.name==='tensor'?1:0),sample.name);
  for(const field of output){
    assert.deepEqual(field.errors,[]);
    assert.ok(field.ink?.trim()&&!field.missing,JSON.stringify(field));
    assert.doesNotMatch(field.ink,/\\[a-zA-Z]/);
  }
  const visible=output.map(o=>o.ink).join('');
  assert.ok(visible.includes(sample.combined&&sample.name==='mathtools'?'Series':sample.glyph),visible);
  if(sample.combined&&['amsmath','mathtools'].includes(sample.name)){
    assert.equal(await page.locator('.ProseMirror [data-raw]').count(),0);
    const mathtools=sample.name==='mathtools';
    if(mathtools){
      assert.match(output[0].expanded,/\\begin\{cases\}/);
      assert.match(output[1].expanded,/\\boxed\{y=/);
      assert.doesNotMatch(output[1].ink,/&/);
    }else{
      assert.match(output[1].expanded,/\\left\[\{a\\atop b\}\\right\]/);
      assert.match(output[1].ink,/Continued fractions/);
    }
    const field=fields.nth(mathtools?0:1);
    const [from,to]=mathtools?['x','z']:['X','V'];
    await replaceGlyph(page,field,from,to);
    await page.waitForFunction(to=>[...document.querySelectorAll('.ProseMirror math-field')].some(
      f=>f.shadowRoot.querySelector('.ML__base').innerText.includes(to)),to);
    return checkPackageHistory(page,source,source.replace(from+'&',to+'&'));
  }
  const target=fields.first();
  const change={braket:['a','c'],faktor:['A','D'],scalerel:['X','Z'],accents:['X','Y']}[sample.name];
  if(!sample.combined&&change){
    const [from,to]=change;
    await replaceGlyph(page,target,from,to);
    const edited=source.replace('{'+from+'}','{'+to+'}');
    await page.waitForFunction(latex=>document.querySelector('.math-inline')?.dataset.latex===latex,
      edited.match(/\$([^$]+)\$/)[1]);
    return checkPackageHistory(page,source,edited);
  }
  await target.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('+q');
  await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex.endsWith('+q'));
  await checkPackageHistory(page,source,source.replace(/\$[^$]+\$/,value=>value.slice(0,-1)+'+q$'));
}

async function markerPoint(marker){
  return marker.evaluate(el=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(el,'::before');
    return {x:r.left+parseFloat(style.left)+parseFloat(style.width)/2,
      y:r.bottom-parseFloat(style.bottom)-parseFloat(style.height)/2};
  });
}

async function checkPrint(page,sample,source){
  const editor=page.locator('.document-page .ProseMirror');
  const para=editor.locator('p').filter({hasText:sample.lead}).first();
  const preview=async()=>{
    const indexed=['makeidx','imakeidx','index'].includes(sample.name);
    if(indexed){
      const marker=editor.locator('[data-index-view]');
      assert.equal(await marker.getAttribute('aria-label'),
        sample.body.match(/\\index(?:\[[^\]]+\])?\{[^{}]+\}/)[0]);
      assert.equal(await marker.innerText(),'');
    }
    if(!sample.output)return;
    if(sample.name==='glossaries'){
      const list=editor.locator('[data-glossary-list-view=glossaries]');
      assert.equal(await list.getAttribute('data-glossary-list-source'),sample.output);
      assert.equal(await list.locator('dt').innerText(),'sample');
      assert.equal(await list.locator('dd').innerText(),'an example.');
      assert.equal(await editor.locator('[data-glossary-view=sample]').innerText(),'sample');
      return;
    }
    const raw=editor.locator('[data-raw]').filter({hasNot:page.locator('p')}).first();
    assert.equal(JSON.parse(await raw.getAttribute('data-raw-source')).trim(),sample.output);
    if(indexed){
      assert.equal(await raw.getAttribute('data-package-preview'),'index');
      const name={index:'People',makeidx:'Index',imakeidx:'Terms'}[sample.name];
      assert.equal(await raw.locator('.package-title').innerText(),name);
      assert.equal(await raw.locator('.package-shifted').innerText(),sample.combined?sample.name==='index'?'Ada':'Alpha':'sample');
    }
    if(sample.name==='nomencl'){
      assert.equal(await raw.getAttribute('data-package-preview'),'nomenclature');
      assert.equal((await raw.locator('.package-shifted').innerText()).replace(/\s/g,''),sample.combined?'xPosition':'LLength');
    }
  };
  await preview();
  if(sample.name==='makeidx'&&!sample.combined){
    const marker=editor.locator('[data-index-view]');
    const point=await markerPoint(marker);
    await page.mouse.click(point.x,point.y);
    assert.ok(await marker.evaluate(el=>el.classList.contains('ProseMirror-selectednode')));
    await page.keyboard.press('Delete');
    assert.equal(await marker.count(),0);
    assert.equal(await editor.locator('[data-package-preview=index]').count(),0);
    await checkPackageHistory(page,source,source.replace('\\index{sample}',''));
    await open(page,'restore-index.tex',source);
    await preview();
  }
  await para.click();
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
  await page.keyboard.insertText('Added ');
  // An explicit space before a glossary atom has no right text neighbour.
  const prefix=sample.body.startsWith('\\gls')?'Added\\space{}':'Added ';
  const changed=source.replace(sample.body,prefix+sample.body);
  await checkPackageHistory(page,source,changed);
  if(sample.combined){
    const after=editor.locator('p').filter({hasText:'After.'}).first();
    await after.click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.insertText(' More.');
    await checkPackageHistory(page,changed,changed.replace('After.','After. More.'));
  }
  await preview();
}

async function checkFlagFallback(page){
  const source=['\\documentclass{article}','\\usepackage{etoolbox}','\\newtoggle{draft}\\toggletrue{draft}',
    '\\begin{document}','\\togglefalse{draft}','','\\iftoggle{draft}{Draft}{Final}','','Tail.','\\end{document}',''].join('\n');
  await open(page,'changed-flag.tex',source);
  const owner=page.locator('.ProseMirror [data-raw]').filter({hasText:'\\iftoggle'}).first();
  await owner.click({button:'right'});
  assert.equal(await page.locator('[data-command=edit-package-content]:visible').count(),0);
  await page.locator('[data-command=edit-block-inline]:visible').click();
  assert.equal(await owner.locator('.inline-block-source .cm-content').innerText(),'\\iftoggle{draft}{Draft}{Final}');
  await page.keyboard.press('Escape');
  await checkSource(page,source);
}

async function checkPrintChapter(page){
  const main=['\\documentclass{article}','\\RequirePackage{makeidx} % keep','\\makeindex',
    '\\begin{document}','Root.','','\\input{chapter}','','\\end{document}',''].join('\r\n');
  const chapter='Before\\index{Amber}.\\printindex After.\r\n';
  const files={'main.tex':main,'chapter.tex':chapter};
  await openTestProject(page,files);
  const region=page.locator('[data-file-path="chapter.tex"]');
  const para=region.locator('p').filter({hasText:'Before'});
  await para.click();
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
  await page.keyboard.insertText('New ');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await para.innerText(),'Before.');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await para.innerText(),'New Before.');
  await verifySavedProject(page,{...files,'chapter.tex':'New '+chapter});
}

async function check(page,sample,documentFor,audit){
  const {source}=documentFor(sample);
  await open(page,sample.name+'.tex',source);
  if(audit){
    const markers=await page.locator('.ProseMirror[data-paragraph-profile]').first().evaluate(editor=>{
      const raw=[...editor.querySelectorAll('[data-raw]')];
      return [
        raw.some(el=>el.innerText.includes('\\'))?'raw text':raw.length?'raw':'',
        editor.querySelector('[data-raw-inline]')?'inline':'',
        editor.querySelector('math-field')?'math':'',
      ].filter(Boolean);
    });
    console.log('DOM',sample.name,markers.join(', ')||'other');
    if(Object.hasOwn(labels,sample.name)){
      assert.deepEqual(markers,['inline']);
      assert.equal(await page.locator('.ProseMirror [data-raw-inline]').first().innerText(),labels[sample.name]);
    }
  }
  if(audit&&extensionOwners.has(sample.name))await checkRendered(page,sample);
  const para=page.locator('.ProseMirror p').filter({hasText:'Lead text.'}).first();
  await para.click();
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
  await page.keyboard.insertText(' Revised.');
  const wait=changed=>page.waitForFunction(changed=>[...document.querySelectorAll('.ProseMirror p')].some(p=>
    p.textContent.includes('Lead text.')&&p.textContent.includes('Revised.')===changed),changed);
  await wait(true);
  await page.keyboard.press('ControlOrMeta+z');
  await wait(false);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await wait(true);
  const expected=source.replace('Lead text.','Lead text. Revised.');
  await checkSource(page,expected);
  const [download]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('ControlOrMeta+s')]);
  const saved=await readFile(await download.path(),'utf8');
  assert.equal(saved,expected);
  await open(page,'copy-'+sample.name+'.tex',saved);
  await wait(true);
  await checkSource(page,expected);
  if(sample.lead)return checkPrint(page,sample,expected);
  if(sample.marker){
    const p=page.locator('.ProseMirror p').filter({hasText:sample.word}).first();
    const marker=p.locator('[data-raw-inline]');
    const command=sample.body.match(/\\[A-Za-z]+(?:\{[^{}]+\})+/)[0];
    assert.equal(await marker.innerText(),'');
    assert.equal(await marker.getAttribute('aria-label'),command);
    if(sample.name==='hanging'){
      const [indent,lines]=await p.evaluate(p=>{
        const r=new Range();
        r.selectNodeContents(p);
        const rects=[...r.getClientRects()].filter(r=>r.width>10);
        const first=rects[0],next=rects.find(r=>r.top>first.top+first.height*.6);
        const style=getComputedStyle(p);
        const em=parseFloat(style.fontSize);
        return [parseFloat(style.textIndent)/em,next&&(next.left-first.left)/em];
      });
      assert.ok(Math.abs(indent+(sample.combined?3:2))<.05,String(indent));
      if(sample.combined)assert.ok(Math.abs(lines-3)<.2,String(lines));
    }
    const point=await p.evaluate(p=>{
      const r=new Range();
      r.selectNodeContents(p);
      const {right,top,height}=[...r.getClientRects()].filter(rect=>rect.width>10).at(-1);
      return {x:right-1,y:top+height/2};
    });
    await page.mouse.click(point.x,point.y);
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.insertText('!');
    const changed=expected.replace(sample.body,sample.body+'!');
    await checkPackageHistory(page,expected,changed);
    if(sample.combined){
      const hanging=sample.name==='hanging';
      const point=await markerPoint(hanging?marker:marker.locator('.index-write'));
      await page.mouse.dblclick(point.x,point.y);
      const dialog=page.locator('dialog#macro-arguments[open]');
      const field=dialog.getByLabel(hanging?'Indent':'Label',{exact:true});
      const [from,to]=hanging?['3em','2em']:['sample:2','sample:3'];
      assert.equal(await field.inputValue(),from);
      await field.fill(to);
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({state:'hidden'});
      await checkPackageHistory(page,changed,changed.replace(from,to));
      assert.equal(await marker.getAttribute('aria-label'),command.replace(from,to));
    }
    if(sample.name==='hanging'&&!sample.combined){
      await p.click();
      // Zero-width atoms share their x coordinate with the following text.
      await marker.evaluate(el=>getSelection().collapse(el.parentNode,[...el.parentNode.childNodes].indexOf(el)));
      await page.keyboard.insertText('Start');
      await checkSource(page,changed.replace(command,'Start'+command));
      assert.equal(await marker.innerText(),command);
      await p.click();
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await marker.innerText(),'');
      await checkSource(page,changed);
    }
    return;
  }
  if(sample.abbreviation||sample.name==='fancyref'){
    const acronym=sample.name==='acronym';
    if(acronym){
      const list=page.locator('[data-acronym-list-view=acronym]');
      assert.equal(await list.locator('dt').innerText(),'API');
      assert.equal(await list.locator('dd').innerText(),'application programming interface');
    }
    const fancy=sample.name==='fancyref';
    const entries=page.locator(fancy?'.ref-node[data-ref-view]':acronym?'[data-acronym-view]':'[data-glossary-view=api]');
    const long='application programming interface (API)';
    const displays=fancy?(sample.combined?['(Section\u00a02)','(section\u00a01)']:['section\u00a01']):
      !sample.combined?[long]:acronym?[long,'API']:[long,'API','',long];
    assert.deepEqual(await entries.allTextContents(),displays);
    // End targets a visual line. The expanded first use may wrap.
    const end=await entries.last().evaluate(node=>{
      const text=node.parentElement.lastChild;
      const range=new Range();
      range.setStart(text,text.length-1);
      range.setEnd(text,text.length);
      const r=range.getBoundingClientRect();
      return {x:r.right-0.25,y:r.top+r.height/2};
    });
    await page.mouse.click(end.x,end.y);
    await page.keyboard.insertText(' More.');
    await checkPackageHistory(page,expected,expected.replace(sample.body,sample.body+' More.'));
    assert.deepEqual(await entries.allTextContents(),displays);
    return;
  }
  if(sample.structure){
    const owner=page.locator('.ProseMirror [data-package-preview="'+sample.structure+'"]').first();
    await owner.waitFor();
    if(sample.structure==='equation'){
      const ink=await owner.locator('math-field').evaluate(field=>({
        expanded:field.getValue('latex-expanded'),errors:field.errors,
        text:field.shadowRoot.querySelector('.ML__base')?.innerText,
      }));
      assert.deepEqual(ink.errors,[]);
      assert.ok(ink.text?.trim());
      if(sample.name==='amscd'){
        assert.equal(ink.expanded.split('\\longrightarrow').length,sample.combined?3:2);
        assert.equal(ink.expanded.split('\\downarrow').length,sample.combined?3:1);
      }
      const labels={empheq:sample.combined?2:0,mathenv:1,autobreak:1,amscd:0};
      assert.equal(await owner.locator('.package-number').count(),labels[sample.name]);
    }else assert.ok((await owner.innerText()).includes(sample.from));
    await changeContent(page,owner,sample.from,sample.to);
    await checkPackageHistory(page,expected,expected.replace(sample.body,sample.edited));
    await owner.waitFor();
    return;
  }
  if(sample.formula)return checkFormula(page,sample,expected);
  if(sample.label){
    const {from,to,label}=sample;
    const body=page.locator('.ProseMirror').first();
    const content=await body.innerText();
    assert.ok(content.includes(label)&&!content.includes('\\'),content);
    if(sample.name==='xcolor'){
      const frame=body.locator('[data-latex-style]').filter({hasText:'Z'}).first();
      assert.deepEqual(await frame.evaluate(el=>{
        const css=getComputedStyle(el);
        return [css.borderTopColor,css.backgroundColor];
      }),['rgb(255, 0, 0)','rgb(128, 128, 128)']);
      if(!sample.combined)return;
      await frame.click();
      await frame.evaluate(el=>getSelection().setBaseAndExtent(el.firstChild,0,el.firstChild,1));
      await page.keyboard.insertText(to);
      await checkPackageHistory(page,expected,expected.replace('{Z}','{T}'));
      assert.equal(await body.locator('[data-latex-style]').first().innerText(),'T');
      return;
    }
    if(!sample.combined||sample.name==='dingbat')return;
    if(sample.name==='xspace'){
      const line=body.locator('p').filter({hasText:'again.'});
      await line.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' More.');
      return checkPackageHistory(page,expected,expected.replace('again.','again. More.'));
    }
    if(sample.name==='babel'){
      await changeContent(page,body.locator('[data-package-preview=literal]'),from,to);
    }else{
      await body.locator('[data-raw-inline]').first().dblclick();
      const dialog=page.locator('dialog#macro-arguments[open]');
      const field=dialog.locator('textarea').last();
      assert.equal(await field.inputValue(),from);
      await field.fill(to);
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({state:'hidden'});
    }
    await checkPackageHistory(page,expected,expected.replace('{'+from+'}','{'+to+'}'));
    const after={csquotes:'“Other ‘phrase’.”',pifont:'✔ and ✗',bbold:'ℝℕ and ℕ',ifsym:'⚄☎☁'}[sample.name]||label.replace(from,to);
    assert.ok((await body.innerText()).includes(after),after);
    return;
  }
  if(sample.name==='physics'&&sample.combined!==undefined){
    const field=page.locator('.ProseMirror math-field');
    assert.equal(await field.count(),1);
    const [expanded,errors]=await field.evaluate(f=>[f.getValue('latex-expanded'),f.errors]);
    assert.deepEqual(errors,[]);
    assert.equal(expanded,(sample.combined?'\\frac{\\mathrm{d}x^2}{\\mathrm{d}x}+':'')+
      '\\left\\Vert v\\right\\Vert+\\left\\langle a\\middle{|}b\\right\\rangle');
    await field.click();
    await field.evaluate(f=>{
      const end=Array.from({length:f.lastOffset},(_,i)=>i+1).find(i=>f.getValue(i-1,i)==='v');
      if(!end)throw Error('Missing norm argument');
      f.selection={ranges:[[end-1,end]],direction:'forward'};
    });
    await page.keyboard.type('w');
    await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex.includes('\\norm{w}'));
    await checkPackageHistory(page,expected,expected.replace('\\norm{v}','\\norm{w}'));
    assert.deepEqual(await field.evaluate(f=>f.errors),[]);
    return;
  }
  if(sample.combined!==undefined)await checkBoxes(page,sample,expected);
  if(audit&&Object.hasOwn(contentEdits,sample.name))await checkContent(page,sample,expected);
  if(['pgfplotstable','moreverb','import'].includes(sample.name)||sample.name==='datatool')await checkTextAsset(page,sample,expected);
  if(audit&&(Object.hasOwn(previewEdits,sample.name)||sample.name==='tcolorbox'))await checkPreview(page,sample,expected);
  if(audit&&['svg','pdfpages'].includes(sample.name))await checkAttachment(page,sample,expected);
  if(audit&&sample.name==='subcaption')await page.locator('[data-package-preview=figure] .package-subcaption').filter({hasText:'(a) Small'}).waitFor();
  if(audit&&Object.hasOwn(objectEdits,sample.name))await checkObjectEdit(page,sample,expected);
  if(audit&&sample.name==='physics')await checkDerivative(page,expected);
}

(async()=>{
  const {specimens,documentFor}=await import('./fixtures/package-extension.mjs');
  const args=process.argv.slice(2);
  const audit=args[0]==='--challenges';
  if(audit)args.shift();
  const boxes=args[0]==='--views';
  if(boxes)args.shift();
  const formulas=args[0]==='--formulas';
  if(formulas)args.shift();
  const prints=args[0]==='--prints';
  if(prints)args.shift();
  const cases=prints?(await import('./fixtures/package-print.mjs')).printExamples:formulas?(await import('./fixtures/package-formulas.mjs')).formulaExamples:boxes?(await import('./fixtures/package-views.mjs')).viewExamples:audit?(await import('./fixtures/package-challenges.mjs')).challenges:specimens;
  const selected=cases.filter(p=>!args.length||args.includes(p.name));
  if(audit&&selected.some(p=>p.name==='minted'))selected.push((await import('./fixtures/package-challenges.mjs')).frozenMinted);
  assert.ok(selected.length,'No matching package specimens');
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const url='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    assert.deepEqual(Buffer.from(await (await fetch(url+'/editor.mjs')).arrayBuffer()),await readFile('apps/web/editor.mjs'));
    browser=await chromium.launch();
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
      page.setDefaultTimeout(10000);
      const errors=[];
      page.on('pageerror',error=>{console.error(error);errors.push(error.message);});
      await page.addInitScript(()=>{window.showSaveFilePicker=undefined;});
      await openEngineReference(page,url,engine);
      await setIndentOnSave(page,false);
      await checkSettings(page,specimens);
      await checkArguments(page);
      for(const sample of selected){
        console.log(engine,sample.name,prints||boxes||formulas?(sample.combined?'combined':'plain'):'');
        try{await check(page,sample,documentFor,audit);}
        catch(error){
          console.error('FAIL',engine,sample.name,error);
          process.exitCode=1;
          await page.reload();
        }
      }
      if(boxes&&selected.some(p=>p.name==='etoolbox'))await checkFlagFallback(page);
      if(prints&&selected.some(p=>p.name==='makeidx'))await checkPrintChapter(page);
      if(formulas&&selected.some(p=>p.name==='faktor'))await checkFormulaChapter(page);
      if(audit&&selected.some(p=>p.name==='forest'))await checkChapter(page);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
