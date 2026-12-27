const assert=require('node:assert/strict');
const {chooseEngine,setIndentOnSave}=require('./workspace-ui-helpers.cjs');
module.exports=async(ctx,url)=>{
 const page=await ctx.newPage();try{
 await page.goto(url);await setIndentOnSave(page,false);
 await page.locator('input[type=file]').setInputFiles({name:'commands.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\nCommands\n\\end{document}\n')});
 await chooseEngine(page,'xelatex');await page.locator('[data-source-mode=body]').click();
 await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent==='Commands');
 await page.locator('.ProseMirror p').click();await page.keyboard.press('End');await page.keyboard.type('$\\');
 await page.locator('.command-menu input').fill('frac');await page.keyboard.press('Enter');
 await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');await page.keyboard.type('1');
 assert.match(await page.locator('math-field').evaluate(f=>f.value),/^\\displaystyle\\frac\{1\}\{\\placeholder\{\}\}$/);
 await page.locator('[data-source-mode=source]').click();const source=await page.locator('.tex-code .cm-content').innerText();
 assert.match(source,/\\displaystyle\\frac\{1\}\{\}/);assert.ok(!source.includes('\\placeholder{}'));console.log('PASS formula command uses existing placeholder-free source export');
 }finally{await page.close();}
};
