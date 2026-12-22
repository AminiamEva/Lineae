const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(request,response)=>{
  const path=resolve(root,'.'+new URL(request.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return response.writeHead(403).end();
  try{response.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml'}[extname(path)]??'application/octet-stream');response.end(await readFile(path));}catch{response.writeHead(404).end();}
});
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1400,height:1000},locale:'en-US'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await page.waitForTimeout(500);
    await page.locator('input[type=file]').first().setInputFiles({name:'frac.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n$ $\n\\end{document}\n')});
    await page.waitForFunction(()=>document.querySelector('math-field'),{timeout:30000});
    const field=page.locator('math-field').first();
    await field.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.locator('[data-group=math]').click();
    await page.locator('[data-shortcut="math.sqrt"]').click();
    await page.waitForTimeout(100);
    await page.locator('[data-shortcut="math.frac"]').click();
    await page.waitForTimeout(200);
    const value=await field.evaluate(node=>node.value);
    const structure=value.replace(/^\\displaystyle\s*/,'');
    assert.ok(structure.startsWith('\\sqrt{\\frac'),'fraction must be inside the radical: '+value);
    assert.doesNotMatch(structure,/\\sqrt\{\}[^]*\\frac/,'fraction must not be inserted outside the radical');
    assert.deepEqual(errors,[]);
    console.log('PASS toolbar frac nests inside sqrt');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
