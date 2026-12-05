const assert=require('node:assert/strict');
const {chooseEngine,setIndentOnSave}=require('./workspace-ui-helpers.cjs');
module.exports=async(ctx,url)=>{
const page=await ctx.newPage();try{
await page.goto(url);await setIndentOnSave(page,false);
const body='\\begin{enumerate}\\item 2\\begin{enumerate}\\item 3\\begin{enumerate}\\item 4\\end{enumerate}\\end{enumerate}\\end{enumerate}\n\n\\noindent';
const source='\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n';
await page.locator('input[type=file]').setInputFiles({name:'nested.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
await chooseEngine(page,'xelatex');await page.locator('[data-source-mode=body]').click();
const paper=page.locator('.ProseMirror');await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror li').length===3);
await paper.locator(':scope > p').last().click();await page.keyboard.press('Backspace');
assert.equal(await paper.locator('li').count(),3);assert.equal(await page.evaluate(()=>document.getSelection().focusNode?.textContent),'4');
await page.locator('[data-source-mode=source]').click();await page.evaluate(()=>navigator.clipboard.writeText=async t=>window.lastSource=t);await page.locator('.tex-actions button').nth(2).click();
assert.equal(await page.evaluate(()=>window.lastSource),source.replace('\\noindent',''));console.log('PASS empty paragraph deletion preserves exact nested-list source and caret');
}finally{await page.close();}
};
