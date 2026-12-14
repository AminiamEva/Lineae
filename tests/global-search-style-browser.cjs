const {chromium}=require('playwright');
const {createServer}=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');
const web=path.resolve('apps/web');
const server=createServer(async(req,res)=>{
  const target=path.resolve(web,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html')));
  if(!target.startsWith(web+path.sep))return res.writeHead(403).end();
  try{res.setHeader('Content-Type',{'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css'}[path.extname(target)]||'application/octet-stream');res.end(await fs.readFile(target));}
  catch{res.writeHead(404).end();}
});
const files={
  'main.tex':'\\documentclass{article}\n\\begin{document}\nSearch target line.\n\\end{document}\n',
  'other.tex':'Other target line.\n',
  'chapters/one.tex':'Chapter target.\n',
};
const style=node=>{
  const s=getComputedStyle(node),r=node.getBoundingClientRect();
  return {height:r.height,padding:s.padding,borderRadius:s.borderRadius,fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,backgroundColor:s.backgroundColor,borderTopWidth:s.borderTopWidth,borderBottomWidth:s.borderBottomWidth,outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth};
};
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({viewport:{width:1200,height:900},locale:'en-US'});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.addInitScript(({files})=>{
      Object.defineProperty(navigator,'platform',{value:'MacIntel'});
      const bytes=Object.fromEntries(Object.entries(files).map(([name,text])=>[name,Array.from(new TextEncoder().encode(text))]));
      window.lineaeProject={async open(){return {name:'Global Search Style',root:'global-search-style',
        list:async()=>[{path:'main.tex',kind:'file'},{path:'other.tex',kind:'file'},{path:'chapters',kind:'directory'},{path:'chapters/one.tex',kind:'file'}],
        read:async name=>new Uint8Array(bytes[name]),
        write:async()=>{},create:async()=>{},mkdir:async()=>{},remove:async()=>{},move:async()=>{}};}};
    },{files});
    await page.goto('http://127.0.0.1:'+server.address().port);
    const ribbon=await openFileRibbon(page);
    await ribbon.locator('#project-open').click();
    await page.locator('.project-file[data-path="main.tex"]').waitFor();
    const treeRow=page.locator('.project-file[data-path="other.tex"]');
    const treeSection=page.locator('#sidebar-files');
    const tree=await treeRow.evaluate(style);
    const treeHeader=await treeSection.locator('>summary').evaluate(style);
    const treeSectionStyle=await treeSection.evaluate(style);
    const hoverColor=async locator=>{
      await locator.hover();
      return locator.evaluate(async node=>{
        const style=getComputedStyle(node);
        const background=()=>style.backgroundColor;
        background();
        await Promise.all(node.getAnimations().map(animation=>animation.finished));
        return background();
      });
    };
    const treeHover=await hoverColor(treeRow);

    await page.locator('#project-search-toggle').click();
    assert.equal(await page.locator('#project-explorer').isVisible(),false);
    assert.equal(await page.locator('#project-search').evaluate(el=>getComputedStyle(el).animationName),'workspace-panel-enter');
    await page.locator('.project-search-input').fill('target');
    await page.locator('.project-search-form').evaluate(form=>form.requestSubmit());
    const searchHit=page.locator('.project-search-hit').first();
    await searchHit.waitFor();
    const panel=await page.locator('#project-search').evaluate(style);
    const group=await page.locator('.project-search-group').first().evaluate(style);
    const groupHeader=await page.locator('.project-search-file').first().evaluate(style);
    const hit=await searchHit.evaluate(style);

    assert.equal(panel.padding,await page.locator('#project-explorer').evaluate(el=>getComputedStyle(el).padding),'Search rail uses the file-tree padding');
    async function verifyRailBounds(selector) {
      await page.locator(selector).evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished)));
      const rail=await page.locator(selector).boundingBox();
      const toolbar=await page.locator('.floating-toolbar').boundingBox();
      const status=await page.locator('.document-status').boundingBox();
      const top=rail.y-toolbar.y-toolbar.height;
      const bottom=status.y-rail.y-rail.height;
      assert.ok(top>=2&&top<3,`Rail starts just below the toolbar (${top}px)`);
      assert.ok(bottom>=0&&bottom<=3,`Rail ends just above the status bar (${bottom}px)`);
      const clip={x:rail.x+20,y:Math.ceil(rail.y),width:64,height:5};
      const edge=await page.screenshot({clip});
      const override=await page.addStyleTag({content:'header .floating-toolbar { box-shadow:none!important }'});
      try{
        assert.ok(edge.equals(await page.screenshot({clip})),`Toolbar shadow stays off ${selector}`);
      }finally{await override.evaluate(style=>style.remove());}
    }
    await verifyRailBounds('#project-search');
    assert.equal(await page.locator('#project-search strong').count(),0,'Search omits the redundant heading');
    const close=page.locator('.project-search-form > .mac-window-close');
    assert.deepEqual(await close.evaluate(el=>[el,getComputedStyle(el,'::before')].map(item=>{
      const style=item===el?getComputedStyle(el):item;
      return [style.boxShadow,style.borderTopWidth];
    })),[['none','0px'],['none','0px']]);
    const closeBounds=await close.boundingBox();
    const inputBounds=await page.locator('.project-search-input').boundingBox();
    assert.ok(closeBounds.x<inputBounds.x&&Math.abs(closeBounds.y+closeBounds.height/2-inputBounds.y-inputBounds.height/2)<1,
      'The red close button and search field share one row');
    assert.deepEqual({fontSize:groupHeader.fontSize,fontWeight:groupHeader.fontWeight,padding:groupHeader.padding},
      {fontSize:treeHeader.fontSize,fontWeight:treeHeader.fontWeight,padding:treeHeader.padding},'Search file headers match sidebar section summaries');
    assert.equal(group.borderTopWidth,treeSectionStyle.borderTopWidth,'Search groups use the sidebar section top rule');
    assert.equal(group.borderBottomWidth,'0px','Search groups do not add a bottom rule');
    assert.equal(groupHeader.borderBottomWidth,'0px','Search file headers do not add a bottom rule');
    assert.deepEqual({fontFamily:hit.fontFamily,fontSize:hit.fontSize,lineHeight:hit.lineHeight,padding:hit.padding,borderRadius:hit.borderRadius},
      {fontFamily:tree.fontFamily,fontSize:tree.fontSize,lineHeight:tree.lineHeight,padding:tree.padding,borderRadius:tree.borderRadius},'Search rows reuse the file-tree row typography and spacing');
    assert.ok(Math.abs(hit.height-tree.height)<0.5,`Search row height ${hit.height} matches file row height ${tree.height}`);

    const rgba=value=>String(value).match(/[\d.]+/g)?.map(Number)??[];
    const searchHover=await hoverColor(searchHit);
    const actualHover=rgba(searchHover),expectedHover=rgba(treeHover);
    assert.ok(actualHover.length>=3&&expectedHover.length>=3&&
      actualHover.slice(0,3).every((value,index)=>Math.abs(value-expectedHover[index])<1)&&
      Math.abs((actualHover[3]??1)-(expectedHover[3]??1))<.01,
      `Search rows use the file-tree hover token (${searchHover} vs ${treeHover})`);

    await page.locator('.project-search-input').focus();
    for(let index=0;index<8&&!await page.evaluate(()=>document.activeElement?.classList.contains('project-search-hit'));index++)await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('project-search-hit')),true,'Tab reaches search rows');
    const focused=await searchHit.evaluate(style);
    assert.notEqual(focused.outlineStyle,'none','Search rows keep the keyboard focus outline');
    assert.equal(focused.outlineWidth,'2px','Search rows use the shared focus outline width');
    await page.locator('#project-toggle').click();
    assert.equal(await page.locator('#project-search').isVisible(),false);
    assert.equal(await page.locator('#project-explorer').isVisible(),true);
    await verifyRailBounds('#project-explorer');
    for (const width of [1200, 480]) {
      await page.setViewportSize({width,height:900});
      const railGeometry=(selector)=>page.locator(selector).evaluate(async panel=>{
        const editor=document.querySelector('main');
        await Promise.allSettled([...panel.getAnimations(),...editor.getAnimations()].map(animation=>animation.finished));
        return [panel.getBoundingClientRect().width,getComputedStyle(editor).marginLeft];
      });
      const treeGeometry=await railGeometry('#project-explorer');
      await page.locator('#project-search-toggle').click();
      assert.deepEqual(await railGeometry('#project-search'),treeGeometry,'Both rails reserve the same space');
      await page.locator('#project-toggle').click();
    }
    assert.deepEqual(errors,[],'No page errors');
    console.log('PASS global search sidebar styles match the file tree');
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
