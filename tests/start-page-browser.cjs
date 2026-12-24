const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {resolve}=require('node:path');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

async function verifyRecentSearch(browser,url) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1120,height:750}});
  const start=page.locator('#start-page');
  const search=start.locator('.start-search-box input');
  const rows=start.locator('.desk-row > button.start-recent-row');
  const names=()=>rows.locator('.start-recent-name').allTextContents();
  const reports=[
    {name:'Research Notes.tex',directory:'/tmp/Lineae/Private Notes'},
    {name:'Course Report.tex',directory:'/tmp/Lineae/Thesis'},
  ];
  async function openStart(){
    await(await openFileRibbon(page)).locator('#open-start-page').click();
    await start.waitFor();
  }
  try {
    await page.goto(url);
    await openStart();
    assert.ok(await start.evaluate(el=>{const box=el.getBoundingClientRect();return box.left>0&&Math.abs(box.left-(innerWidth-box.right))<=1;}),'The web start page is centered within the browser');
    const searchBox=start.locator('[data-ui-search=compact] [data-ui-control=search]');
    await search.focus();
    assert.deepEqual(await searchBox.evaluate(box=>{
      const style=getComputedStyle(box);
      return [style.height,style.borderRadius,style.outlineStyle];
    }),['32px','6px','solid']);
    assert.equal(await search.evaluate(input=>getComputedStyle(input).outlineStyle),'none');
    assert.equal(await rows.count(),0);
    for(const report of reports){
      await page.evaluate(({name,directory})=>{
        const content='\\documentclass{article}\n\\begin{document}\n'+name+' sample\n\\end{document}\n';
        const file=new File([content],name,{type:'text/plain'});
        window.showOpenFilePicker=async()=>[{name,nativePath:directory+'/'+name,getFile:async()=>file}];
      },report);
      await start.locator('[data-start-action=file]').click();
      await start.waitFor({state:'hidden'});
      await page.locator('.ProseMirror').getByText(report.name+' sample').waitFor();
      await openStart();
    }
    const expected=reports.map(report=>report.name).reverse();
    assert.deepEqual(await names(),expected);
    assert.match(await rows.first().locator('.start-recent-path').innerText(),/Thesis/);
    await search.fill('  research notes  ');
    assert.deepEqual(await names(),[reports[0].name]);
    await search.fill('THESIS');
    assert.deepEqual(await names(),[reports[1].name]);
    await search.fill('not a real name');
    assert.deepEqual(await names(),[]);
    assert.ok(await start.getByText('No matching documents',{exact:true}).isVisible());
    await search.clear();
    assert.deepEqual(await names(),expected);
  } finally {await page.close();}
}

module.exports=async function verifyStartPage(browser,url) {
  await verifyRecentSearch(browser,url);
  await require('./template-entry-browser.cjs')(browser,url);
  const {TEMPLATE_CATEGORIES,TEMPLATE_SUBCATEGORIES}=await import('../apps/web/src/project/project-templates.mjs');
  const {listTexTemplates}=await import('../apps/web/src/ui/tex-templates.mjs');
  const catalog=JSON.parse(await readFile(resolve(__dirname,'../apps/web/templates/projects/catalog.json'),'utf8'));
  const fileTemplates=listTexTemplates();
  const templates=[...fileTemplates,...catalog.templates];
  const firstRow=['business-plan-zh','formal-letter-en','technical-manual-zh','critical-reading-zh','physics-lab-zh'];
  const recommended=[...firstRow,...templates.map(t=>t.id).filter(id=>!firstRow.includes(id))];
  const page=await browser.newPage({locale:'en-US',viewport:{width:960,height:640}});
  const start=page.locator('#start-page'),tiles=start.locator('[data-template-id]');
  const action=id=>start.locator('[data-start-action="'+id+'"]');
  const category=id=>start.locator('[data-category="'+id+'"]');
  const tile=id=>start.locator('[data-template-id="'+id+'"]');
  const tileIds=()=>tiles.evaluateAll(list=>list.map(node=>node.dataset.templateId));
  const create=start.locator('[data-create-template]');
  async function openStart(){
    await(await openFileRibbon(page)).locator('#open-start-page').click();
  }
  async function returnHome(){
    await start.locator('[data-library-back]').click();
    await action('blank').waitFor();
  }
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    await page.goto(url);
    const catalogUrl='**/templates/projects/catalog.json';
    let releaseCatalog,started;
    const pending=new Promise(resolve=>{started=resolve;});
    const delay=new Promise(resolve=>{releaseCatalog=resolve;});
    await page.route(catalogUrl,async route=>{
      started();await delay;await route.fulfill({status:503,body:'Unavailable'});
    });
    await openStart();await pending;await action('library').click();
    await returnHome();releaseCatalog();
    await page.unrouteAll({behavior:'wait'});
    assert.equal(await start.locator('.start-load').count(),0);
    await page.route('**/templates/projects/catalog.json',r=>r.fulfill({status:503,body:'Unavailable'}));
    await action('library').click();
    await start.getByRole('button',{name:'Retry'}).waitFor();
    assert.deepEqual(await tileIds(),fileTemplates.map(template=>template.id));
    await page.unroute('**/templates/projects/catalog.json');
    await start.getByRole('button',{name:'Retry'}).click();
    await start.locator('.start-load').waitFor({state:'hidden'});
    assert.deepEqual(await tileIds(),recommended);
    const availableCategories=Object.keys(TEMPLATE_CATEGORIES).filter(id=>templates.some(template=>template.category===id));
    assert.deepEqual(await start.locator('[data-category]').evaluateAll(nodes=>nodes.map(n=>n.dataset.category)),
      ['all','recent',...availableCategories]);
    for(const id of availableCategories){
      await category(id).click();
      assert.deepEqual(await tileIds(),templates.filter(template=>template.category===id).map(template=>template.id));
    }
    await category('education').click();
    assert.ok(await tile('math-homework').isVisible());
    await category('all').click();
    const search=start.locator('.start-search input[type=search]');
    for(const query of ['数学作业','  pRoBLeM   SET  ']){
      await search.fill(query);
      assert.ok(await tile('math-homework').isVisible(),query+': searches template names in both languages');
    }
    for(const query of TEMPLATE_SUBCATEGORIES.theses){
      await search.fill(query);
      assert.ok(await tile('thesis-multifile').isVisible(),query+': searches category names in both languages');
    }
    const projectTagMatch=catalog.templates.flatMap(template=>{
      const labels=[template.name.zh,template.name.en,template.category,...TEMPLATE_CATEGORIES[template.category]].join(' ').toLowerCase();
      return (template.tags??[]).filter(tag=>tag.toLowerCase().split(/\s+/).some(term=>!labels.includes(term))).map(tag=>[template.id,tag]);
    })[0];
    assert.ok(projectTagMatch,'A project has a tag that is distinct from its name and category');
    await search.fill(projectTagMatch[1]);
    assert.ok(await tile(projectTagMatch[0]).isVisible(),'Project templates are searchable by their tags');
    await search.fill('lineae-template-search-missing-6cae');
    assert.deepEqual(await tileIds(),[]);
    await start.getByRole('button',{name:'Clear filters'}).click();
    assert.deepEqual(await tileIds(),recommended);
    assert.equal(await start.locator('[data-featured-id]').count(),5);
    await start.locator('[data-featured-id=course-exam-zh]').click();
    assert.match(await start.locator('.start-template-warning').innerText(),/answer/i);
    await page.keyboard.press('Escape');
    assert.equal(await start.locator('[data-featured-id=course-exam-zh]:focus').count(),1);
    await category('education').click();
    await start.locator('[data-facet=exams]').click();
    assert.deepEqual(await tileIds(),catalog.templates.filter(t=>t.subcategory==='exams').map(t=>t.id));
    await search.fill('开会');
    assert.deepEqual(await tileIds(),['meeting-minutes-zh'],'Typing switches to global search');
    await search.clear();
    const filter=start.locator('[data-filter-toggle]');
    const type=start.getByRole('combobox',{name:'Template type'});
    await filter.click();
    await start.locator('select[data-field=scene]').selectOption('competition');
    await start.locator('select[data-field=language]').selectOption('en');
    await search.fill('数模');
    assert.deepEqual(await tileIds(),['modeling-paper-zh','modeling-contest-en']);
    await start.locator('.start-filters button').click();
    await start.locator('.start-filters summary').click();
    for(const [kind,expected] of [['file',fileTemplates.map(t=>t.id)],['project',catalog.templates.map(t=>t.id)],['',recommended]]){
      await type.selectOption({value:kind});
      assert.deepEqual(await tileIds(),expected);
    }
    await filter.click();
    await page.route('**/assets/templates/book-xetex.png',r=>r.fulfill({status:404,body:''}));
    await tile('book-xetex').click();
    await start.locator('.start-preview .start-no-image').waitFor();
    assert.equal(await start.locator('[data-enlarge]').isVisible(),false);
    assert.equal(await create.isEnabled(),true);
    await page.unroute('**/assets/templates/book-xetex.png');
    await page.keyboard.press('Escape');
    await category('reports').click();
    await search.fill('XeLaTeX');
    assert.ok(await tile('report-xetex').isVisible());
    await search.fill(' abstract  占位圖 ');
    assert.ok(await tile('report-xetex').isVisible(),'Single-file templates are searchable by English and Chinese tags');
    await tile('report-xetex').click();
    assert.deepEqual(await start.locator('.start-info dt').allTextContents(),['Type','Engine','Document language','Page','Uses','Files','License']);
    assert.deepEqual(await start.locator('.start-info dd').allTextContents(),['Single-file template','XeLaTeX','ChineseEnglish','Default paper size · Single column','Higher education, Business and office, Engineering','1','Unverified']);
    assert.match(await start.locator('.start-description').innerText(),/figure placeholder/);
    assert.match(await start.locator('.start-template-note').innerText(),/table of contents and cross-references/);
    const name=start.locator('.start-name input');
    for(const invalid of ['../x','CON','bad.','file/part','', '字'.repeat(100)]){
      await name.fill(invalid);await create.click();
      assert.equal(await name.getAttribute('aria-invalid'),'true');
    }
    await name.fill('中文 report');
    const edition=start.getByRole('combobox',{name:'Document language'});
    assert.equal(await edition.inputValue(),'en');
    await edition.selectOption('zh');
    assert.equal(await name.inputValue(),'中文 report');
    await start.locator('[data-enlarge]').click();
    assert.match(await start.locator('.start-large-preview-pages > img').first().getAttribute('src'),/editions\/zh\/report-xetex\.png$/);
    await page.keyboard.press('Escape');
    assert.equal(await name.inputValue(),'中文 report');
    await page.keyboard.press('Escape');
    assert.equal(await search.inputValue(),' abstract  占位圖 ');
    assert.equal(await tile('report-xetex').evaluate(n=>n===document.activeElement),true);
    await search.fill('');
    await category('recent').click();await start.locator('[data-facet=used]').click();assert.equal(await tiles.count(),0);
    await category('all').click();
    await tile('report-xetex').click();
    await page.route('**/templates/bare-report-xetex.tex',r=>r.fulfill({status:404,body:''}));
    await create.click();
    await start.locator('[role=status]').filter({hasText:'404'}).waitFor();
    assert.ok(await name.isVisible());
    await page.unroute('**/templates/bare-report-xetex.tex');
    let calls=0;
    await page.route('**/templates/bare-report-xetex.tex',r=>{calls++;return r.continue();});
    await name.fill('中文 report');
    await create.evaluate(button=>{button.click();button.click();});
    await start.waitFor({state:'hidden'});assert.equal(calls,1);
    await page.evaluate(()=>{window.showSaveFilePicker=async options=>{
      window.suggestion=options.suggestedName;
      return (window.output=await(await navigator.storage.getDirectory()).getFileHandle(options.suggestedName,{create:true}));
    };});
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Saved');
    assert.equal(await page.evaluate(()=>suggestion),'中文 report.tex');
    const actual=await page.evaluate(async()=>Array.from(new Uint8Array(await(await output.getFile()).arrayBuffer())));
    assert.deepEqual(Buffer.from(actual),await readFile(resolve('apps/web/templates/bare-report-xetex.tex')));
    await page.locator('[data-source-mode=source]').click();
    await page.locator('.cm-content').click();await page.keyboard.insertText('% preserve current draft');
    await openStart();await action('library').click();await tile('book-xetex').click();await create.click();
    await page.locator('[data-save-choice=cancel]').click();
    assert.ok(await create.isVisible());await page.keyboard.press('Escape');await category('recent').click();await start.locator('[data-facet=used]').click();
    assert.deepEqual(await tiles.evaluateAll(list=>list.map(n=>n.dataset.templateId)),['report-xetex']);
    await returnHome();await action('back').click();
    assert.match(await page.locator('.cm-content').textContent(),/preserve current draft/);
    await openStart();await action('library').click();
    await page.evaluate(()=>{window.showDirectoryPicker=async()=>{throw new DOMException('Cancelled','AbortError');};});
    await tile('cs-lab-report').click();await create.click();
    await page.waitForFunction(()=>document.querySelector('#start-page').getAttribute('aria-busy')==='false');
    assert.ok(await create.isVisible());await page.keyboard.press('Escape');
    await category('recent').click();await start.locator('[data-facet=used]').click();assert.equal(await tiles.count(),1);
    await category('all').click();
    await page.evaluate(async()=>{const root=await navigator.storage.getDirectory();
      window.target=await root.getDirectoryHandle('partial',{create:true});window.showDirectoryPicker=async()=>target;
      const original=FileSystemDirectoryHandle.prototype.getFileHandle;
      FileSystemDirectoryHandle.prototype.getFileHandle=function(name,options){
        if(name==='refs.bib'&&options?.create)throw new DOMException('Fixture write denied','NotAllowedError');
        return original.call(this,name,options);
      };
    });
    await tile('academic-paper-zh').click();
    const paper=catalog.templates.find(template=>template.id==='academic-paper-zh');
    assert.equal(await edition.inputValue(),'en');
    assert.deepEqual(await start.locator('.start-info dd').allTextContents(),['Project template','LuaLaTeX','ChineseEnglish','A4 · Single column','Academic research, Higher education',String(paper.files.length),paper.license,'Lineae original']);
    assert.equal(await start.locator('.start-description').innerText(),paper.description.en);
    assert.equal(await start.locator('.start-template-note').innerText(),paper.compatibility.note.en);
    page.once('dialog',d=>d.accept());await create.click();
    await start.locator('.start-message').filter({hasText:'Fixture write denied'}).waitFor();
    assert.match(await page.locator('.cm-content').textContent(),/preserve current draft/);
    assert.equal(await page.evaluate(async()=>(await(await target.getFileHandle('main.tex')).getFile()).text()),
      await readFile(resolve('apps/web/templates/editions/en/academic-paper-zh/main.tex'),'utf8'));
    page.once('dialog',d=>d.accept());await create.click();
    await start.locator('.start-message').filter({hasText:'empty folder'}).waitFor();
    await page.keyboard.press('Escape');await category('recent').click();await start.locator('[data-facet=used]').click();assert.equal(await tiles.count(),1);
    await returnHome();await action('back').click();
    for(let i=0;i<50;i++){await openStart();await page.keyboard.press('Escape');}
    assert.equal(await page.locator('#start-page').count(),1);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
};
