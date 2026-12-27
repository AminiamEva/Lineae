const assert=require('node:assert/strict');
const {mkdir,writeFile}=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {chromium,webkit}=require('playwright');
const engine=process.argv.includes('--webkit')?webkit:chromium;
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');
(async()=>{
  const artifacts=join(tmpdir(),'lineae-title-regression',engine.name());
  await mkdir(artifacts,{recursive:true});
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await engine.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1400,height:1000}});
    const textEnd=process.platform==='darwin'?'Meta+ArrowRight':'End';
    const readSource=async()=>(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
    const errors=[];page.on('pageerror',e=>errors.push(e.stack));
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    const title=page.locator('#document-meta .doc-title');
    await title.click();await page.keyboard.type('Lineae ');await page.keyboard.type('\\');
    assert.equal(await page.locator('.command-menu').isVisible(),true,'Title backslash must open command completion');
    const menu=page.locator('.command-menu input');
    await menu.fill('Latex');await menu.press('Enter');
    assert.equal(await title.locator('[data-text-command="LaTeX"]').textContent(),'LaTeX');
    await page.keyboard.type(' ');
    await page.keyboard.type('$\\frac');await menu.press('Enter');
    const field=title.locator('math-field');
    await page.keyboard.type('a');await page.keyboard.press('Tab');await page.keyboard.type('b');
    assert.equal(await field.evaluate(f=>f.value),'\\frac{a}{b}');
    await page.keyboard.press('Control+Shift+j');await page.keyboard.type(' tail');
    assert.ok((await title.textContent()).endsWith(' tail'));
    // The draft history belongs to the title and must not change the body.
    await page.keyboard.press('Control+z');
    assert.ok(!(await title.textContent()).endsWith(' tail'));
    await page.keyboard.press('Control+Shift+z');
    assert.ok((await title.textContent()).endsWith(' tail'));
    await page.screenshot({path:join(artifacts,'title.png')});
    await title.press('Control+Shift+j');
    const pm=page.locator('.document-page .ProseMirror');
    await page.waitForFunction(()=>document.querySelector('.document-page .ProseMirror').contains(document.activeElement));
    await page.keyboard.type('Body sentinel');
    await page.locator('[data-source-mode=source]').click();
    const saved=await readSource();
    await writeFile(join(artifacts,'title.tex'),saved);
    assert.match(saved,/\\title\{Lineae \\LaTeX\{\}[ ~]\$\\frac\{a\}\{b\}\$ tail\}/);
    assert.match(saved,/Body sentinel/);
    assert.doesNotMatch(saved,/textbackslash/);
    await page.locator('[data-source-mode=body]').click();
    await field.waitFor();
    assert.equal(await field.evaluate(f=>f.value),'\\frac{a}{b}');
    // Reopening must keep a command marked as a command, and math editable.
    await page.locator('input[type=file]').setInputFiles({name:'title-roundtrip.tex',mimeType:'text/plain',buffer:Buffer.from(saved.replace('Lineae ','Reopened '))});
    await page.waitForFunction(()=>document.querySelector('.doc-title').textContent.startsWith('Reopened '));
    await field.waitFor();
    assert.equal(await title.locator('[data-text-command="LaTeX"]').textContent(),'LaTeX');
    await field.click();await page.keyboard.press('End');await page.keyboard.type('c');
    await page.waitForFunction(f=>f.value==='\\frac{a}{b}c',await field.elementHandle(),{timeout:3000});
    await page.keyboard.press('Control+Shift+j');
    await page.keyboard.type(' end');
    await title.press('Control+Shift+j');
    await page.locator('[data-source-mode=source]').click();
    assert.match(await readSource(),/\\frac\{a\}\{b\}c\$ tail end|\\frac\{a\}\{b\}c\$ end tail/);
    await page.locator('[data-source-mode=body]').click();
    // Unknown source must survive focus, blur and a source-mode round trip.
    const unsupported='\\documentclass{article}\n\\title{Keep \\custom{X}}\n\\begin{document}\n\\maketitle\nBody.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({name:'unknown-title.tex',mimeType:'text/plain',buffer:Buffer.from(unsupported)});
    await page.waitForFunction(()=>document.querySelector('.doc-title').textContent.includes('custom'));
    await title.click();await pm.click();
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(),unsupported);
    await page.locator('[data-source-mode=body]').click();
    const ordinary='\\documentclass{article}\n% keep this preamble\n\\title{Original}\n\\author{Author}\n\\date{Fixed}\n\\begin{document}\n\\maketitle\n\nBody sentinel.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({name:'ordinary.tex',mimeType:'text/plain',buffer:Buffer.from(ordinary)});
    await page.waitForFunction(()=>document.querySelector('.doc-title').textContent==='Original');
    await title.click();await title.press(textEnd);await page.keyboard.type('\\unknownTitleCommand');
    await menu.press('Escape');assert.equal(await title.textContent(),'Original');
    await page.keyboard.type(' changed');await title.press('Control+Shift+j');
    await pm.evaluate(el=>el.editor.commands.undo());
    assert.equal(await title.textContent(),'Original');
    await pm.evaluate(el=>el.editor.commands.redo());
    assert.equal(await title.textContent(),'Original changed');
    await title.fill('');
    if(engine===chromium){
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition',{text:'biao',selectionStart:4,selectionEnd:4});
      await page.keyboard.press('Enter');
      assert.equal(await title.evaluate(el=>el===document.activeElement),true,'IME confirmation stays in the title');
      await cdp.send('Input.insertText',{text:'标题'});await cdp.detach();
    }else await page.keyboard.insertText('标题');
    await page.keyboard.type(' 50% & ');await page.keyboard.type('\\\\');
    await title.press('Control+Shift+j');
    const author=page.locator('.doc-author');await author.click();await author.press(textEnd);
    await page.keyboard.type('\\TeX');await menu.press('Enter');await author.press('Control+Shift+j');
    await page.locator('[data-source-mode=source]').click();
    const edited=await readSource();
    assert.match(edited,/\\title\{标题 50\\% \\& \\textbackslash\{\}\}/);
    assert.match(edited,/\\author\{Author\\TeX\{\}\}/);
    assert.equal(edited.replace(/\\title\{[^\n]*\}/,'\\title{Original}').replace('Author\\TeX{}','Author'),ordinary);
    await page.locator('[data-source-mode=body]').click();
    // A body command still edits the body and never enters the title editor.
    await pm.locator('p').last().click();await page.keyboard.press('End');
    await page.keyboard.type('$\\frac');await menu.press('Enter');
    await page.keyboard.type('n');await page.keyboard.press('Tab');await page.keyboard.type('d');
    assert.match(await pm.locator('math-field').evaluate(f=>f.value),/^(?:\\displaystyle)?\\frac\{n\}\{d\}$/);
    await page.keyboard.press('Control+Shift+j');
    const spaced='\\documentclass{article}\n\\title{A\\quad B $x\\quad y$}\n\\begin{document}\n\\maketitle\nBody.\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({name:'spacing.tex',mimeType:'text/plain',buffer:Buffer.from(spaced)});
    await page.waitForFunction(()=>document.querySelector('.doc-title').textContent.startsWith('A\u2003B'));
    assert.equal(await field.evaluate(f=>f.value),'x\\quad y');
    await title.click({position:{x:1,y:1}});await title.press(textEnd);await page.keyboard.type(' end');
    await title.press('Control+Shift+j');await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(),spaced.replace('$x\\quad y$','$x\\quad y$ end'));
    await page.locator('[data-source-mode=body]').click();
    const ams=[
      '\\documentclass[11pt,a4paper]{amsart}','\\usepackage[margin=2.5cm]{geometry}',
      '\\usepackage[T1]{fontenc}','\\usepackage{lmodern}',
      '\\title[Brief]{A model with a stable title}','\\author[A. B.]{Ada Byron}',
      '\\begin{document}','\\begin{abstract}','This is a short abstract.','\\end{abstract}',
      '\\maketitle','\\section{Introduction}','Body text.','\\end{document}','',
    ].join('\n');
    await page.locator('input[type=file]').setInputFiles({name:'ams-short-title.tex',mimeType:'text/plain',buffer:Buffer.from(ams)});
    await page.waitForFunction(()=>document.querySelector('.doc-title').textContent==='A model with a stable title'&&
      document.querySelector('p[data-tex-ams-abstract-label]')&&document.fonts.status==='loaded');
    assert.equal(await author.textContent(),'Ada Byron');
    assert.equal(await page.locator('.doc-date').isVisible(),false);
    const baselines=await page.evaluate(async()=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const sheet=document.querySelector('.document-sheet').getBoundingClientRect();
      return ['.doc-title','.doc-author','p[data-tex-ams-abstract-label]','.ProseMirror h1',
        '.ProseMirror > p'].map(selector=>{
        const target=document.querySelector(selector),style=getComputedStyle(target);
        const line=document.createElement('span'),marker=document.createElement('i');
        line.style.cssText='position:fixed;visibility:hidden;white-space:pre;top:0;left:0';
        for(const key of ['fontFamily','fontWeight','fontSize','fontStyle','lineHeight','textTransform'])line.style[key]=style[key];
        marker.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
        line.append(document.createTextNode(target.textContent),marker);
        document.body.append(line);
        const ascent=marker.getBoundingClientRect().top-line.getBoundingClientRect().top;
        line.remove();
        return (target.getBoundingClientRect().top+ascent-sheet.top)*.75;
      });
    });
    // Independently compiled XeLaTeX and LuaLaTeX yield these baselines in bp.
    for(const [index,expected] of [112.709,142.597,170.617,215.474,234.901].entries()){
      assert.ok(Math.abs(baselines[index]-expected)<.8,`AMS baseline ${baselines[index]} instead of ${expected} bp`);
    }
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await readSource(),ams);
    console.log('PASS '+engine.name()+': title/author commands, math reediting, IME/text, literal characters, undo/redo, source preservation and body commands');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
