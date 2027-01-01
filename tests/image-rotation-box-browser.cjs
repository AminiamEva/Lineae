const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});
    await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port);
    const options=['angle=90','angle=90,width=60bp','width=60bp,angle=90','angle=30','angle=-90','angle=90,angle=90'];
    const sources=options.map(value=>'\\includegraphics['+value+']{test.png}');
    sources.push('\\reflectbox{\\includegraphics{test.png}}','\\scalebox{1}[-1]{\\includegraphics{test.png}}');
    await page.evaluate(async sources=>{
      const folder=await(await navigator.storage.getDirectory()).getDirectoryHandle('rotations',{create:true});
      const write=async(name,content)=>{
        const stream=await(await folder.getFileHandle(name,{create:true})).createWritable();
        await stream.write(content);
        await stream.close();
      };
      const canvas=document.createElement('canvas');
      canvas.width=200;canvas.height=100;
      canvas.getContext('2d').fillRect(0,0,200,100);
      await write('test.png',await new Promise(resolve=>canvas.toBlob(resolve)));
      await write('main.tex',['\\documentclass{article}','\\usepackage{graphicx}','\\begin{document}',
        ...sources,'\\end{document}'].join('\n\n'));
      window.showDirectoryPicker=async()=>folder;
    },sources);
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    await page.locator('#project-open').click();
    const figures=page.locator('.ProseMirror .document-image[data-image-geometry=complete]');
    await figures.nth(sources.length-1).waitFor({state:'attached',timeout:10000});
    const boxes=await figures.evaluateAll(nodes=>nodes.map(node=>{
      const frame=node.querySelector('.document-image-frame').getBoundingClientRect();
      const ink=node.querySelector('img').getBoundingClientRect();
      return ['width','height','left','top'].map(key=>ink[key]-frame[key]);
    }));
    console.log(sources,boxes);
    assert.equal(boxes.length,sources.length);
    boxes.forEach((deltas,i)=>assert.ok(deltas.every(value=>Math.abs(value)<1),sources[i]));
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
