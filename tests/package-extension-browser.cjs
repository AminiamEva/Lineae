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
  if(audit&&Object.hasOwn(objectEdits,sample.name))await checkObjectEdit(page,sample,expected);
  if(audit&&sample.name==='physics')await checkDerivative(page,expected);
}

(async()=>{
  const {specimens,documentFor}=await import('./fixtures/package-extension.mjs');
  const args=process.argv.slice(2);
  const audit=args[0]==='--challenges';
  if(audit)args.shift();
  const cases=audit?(await import('./fixtures/package-challenges.mjs')).challenges:specimens;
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
        console.log(engine,sample.name);
        try{await check(page,sample,documentFor,audit);}
        catch(error){
          console.error('FAIL',engine,sample.name,error);
          process.exitCode=1;
          await page.reload();
        }
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
