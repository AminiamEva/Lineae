const assert=require('node:assert/strict');
const {chooseEngine,setIndentOnSave,revealToolbar}=require('./workspace-ui-helpers.cjs');
module.exports=async(ctx,url)=>{
 const page=await ctx.newPage();try{
 await page.goto(url);await setIndentOnSave(page,false);
 await page.locator('input[type=file]').setInputFiles({name:'empty.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\n\\end{document}\n')});
 await chooseEngine(page,'xelatex');await page.locator('[data-source-mode=body]').click();
 const paper=page.locator('.ProseMirror');await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='');
 await paper.locator('p').click();await page.keyboard.press('ControlOrMeta+Alt+c');await paper.locator('pre code').waitFor();await page.keyboard.type('return 42');
 assert.equal(await paper.locator('pre code').textContent(),'return 42');
 await revealToolbar(page);await page.locator('[data-group=insert]').click();await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
 await page.locator('.editor-dialog input').fill('Python');await page.locator('.editor-dialog button[type=submit]').click();
 await page.waitForFunction(()=>document.querySelector('.ProseMirror pre code')?.classList.contains('language-Python'));
 await page.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));await page.keyboard.press('Control+j');
 await paper.locator(':scope > p').waitFor();await page.keyboard.type('after');await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='after');
 assert.equal(await paper.locator('pre code').textContent(),'return 42');
 await page.locator('[data-source-mode=source]').click();const source=await page.locator('.tex-code .cm-content').innerText();assert.match(source,/return 42/);assert.match(source,/after/);
 console.log('PASS exit authored code block and retain subsequent paragraph source');
 }finally{await page.close();}
};
