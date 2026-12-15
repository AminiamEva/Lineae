const assert = require('node:assert/strict');
const {chooseEngine, revealToolbar} = require('./workspace-ui-helpers.cjs');

const header = String.raw`\begin{lstlisting}[caption={Example, 1},language=Python,label={alg:test},numbers=left]`;
const documentText = ['\\documentclass{article}', '\\usepackage{listings}', '\\begin{document}', 'Before.', '',
  header, 'original', '\\end{lstlisting}', '', '\\begin{verbatim}', '\\end{verbatim}', '', 'After.', '\\end{document}', ''].join('\n');

async function openFixture(page) {
  await page.locator('input#file').setInputFiles({name:'example.tex',mimeType:'text/plain',buffer:Buffer.from(documentText)});
  await page.locator('.ProseMirror pre code').first().waitFor({state:'attached'});
}

exports.rich = async function rich(context, url) {
  const page = await context.newPage();
  try {
    await page.goto(url);
    await openFixture(page);
    await chooseEngine(page,'xelatex');
    await page.locator('[data-source-mode=body]').click();
    const blocks = page.locator('.ProseMirror pre code');
    const paper=page.locator('.ProseMirror');
    const before=await paper.evaluate(el=>el.editor.getJSON());
    for(const key of ['Tab','Shift+Tab','ControlOrMeta+/']){
      await paper.evaluate(el=>{
        const editor=el.editor;
        let end;
        editor.state.doc.descendants((node,pos)=>{if(node.textContent==='original'&&node.type.name==='codeBlock')end=pos+3;});
        editor.commands.setTextSelection({from:2,to:end});
        editor.view.focus();
      });
      await page.keyboard.press(key);
      assert.deepEqual(await paper.evaluate(el=>el.editor.getJSON()),before,'mixed prose/code selection survives '+key);
    }
    for(const key of ['Backspace','Delete']){
      await paper.evaluate((el,key)=>{
        const editor=el.editor;
        editor.state.doc.descendants((node,pos)=>{
          if(node.type.name==='codeBlock'&&node.textContent==='original')
            editor.commands.setTextSelection(pos+1+(key==='Delete'?node.content.size:0));
        });
        editor.view.focus();
      },key);
      await page.keyboard.press(key);
      assert.deepEqual(await paper.evaluate(el=>el.editor.getJSON()),before,key+' must stay inside a nonempty listing');
    }
    await require('./code-braces-browser.cjs').rich(page);
    await blocks.first().click();
    await revealToolbar(page);
    await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
    await page.locator('.editor-dialog input').fill('Java');
    await page.locator('.editor-dialog button[type=submit]').click();
    const mod = process.platform==='darwin'?'Meta':'Control';
    const firstBlock = page.locator('.ProseMirror pre').first();
    await blocks.first().click();
    await page.keyboard.press(mod+'+z');
    assert.equal(await firstBlock.getAttribute('data-language'),'Python');
    await page.keyboard.press(mod+'+Shift+z');
    assert.equal(await firstBlock.getAttribute('data-language'),'Java');
    await blocks.first().click();
    await page.keyboard.press('ControlOrMeta+/');
    assert.equal(await blocks.first().textContent(),'// original','comment style follows the changed language');
    await page.locator('.ProseMirror pre').last().click({position:{x:6,y:6}});
    await page.keyboard.type('python');
    await page.keyboard.press('Enter');
    await page.keyboard.type('50%');
    assert.equal(await blocks.last().textContent(),'python\n50%');
    await page.locator('[data-source-mode=source]').click();
    const source = await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.equal(source.trimEnd(),documentText.replace('language=Python','language=Java').replace('original','// original')
      .replace('\\begin{verbatim}\n','\\begin{verbatim}\npython\n50%\n').trimEnd());
  } finally { await page.close(); }
};

exports.native = async function native(browser, url) {
  const page = await browser.newPage({locale:'en-US',viewport:{width:1600,height:1100}});
  try {
    await page.addInitScript(require('./native-math/mock-bridge.cjs'));
    await editNativeListings(page,url);
    for(const eol of ['\n','\r\n']) {
      const blank=['\\documentclass{article}','\\begin{document}','','\\end{document}',''].join(eol);
      await page.locator('input#file').setInputFiles({name:'empty-listing.tex',mimeType:'text/plain',buffer:Buffer.from(blank)});
      await page.getByRole('button',{name:'Start typing',exact:true}).click();
      await revealToolbar(page);
      await page.locator('[data-group=insert]').click();
      await page.getByRole('button',{name:/^(代码块|Code block)$/}).click();
      await page.locator('.editor-dialog input').fill('Python');
      await page.locator('.editor-dialog button[type=submit]').click();
      const expected=['\\documentclass{article}','\\usepackage{listings}','\\begin{document}',
        '\\begin{lstlisting}[language=Python]','','\\end{lstlisting}','','\\end{document}',''].join(eol);
      await page.waitForFunction(value=>nativeProbe.source===value,expected);
      await page.keyboard.press('ControlOrMeta+z');
      await page.waitForFunction(()=>!document.querySelector('.ProseMirror pre'));
      await page.getByRole('button',{name:'Start typing',exact:true}).waitFor();
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await page.waitForFunction(value=>nativeProbe.source===value&&Boolean(document.querySelector('.ProseMirror pre')),expected);
    }
  } finally { await page.close(); }
};

async function editNativeListings(page, url) {
  await page.goto(url+'/?native-workspace=1');
  await openFixture(page);
  await page.evaluate(()=>{nativeProbe.collection=true;});
  await page.locator('#native-tex-toggle').click();
  const selector = page.getByRole('combobox',{name:'LaTeX source block',exact:true});
  const mod = process.platform==='darwin'?'Meta':'Control';
  await require('./code-braces-browser.cjs').native(page);
  let expected = documentText;
  for (const [opening,original,replacement] of [[header,'original','  a % b'],['\\begin{verbatim}','','literal $x$']]) {
    await selector.selectOption({label:'example.tex · '+opening});
    await page.getByRole('button',{name:'Edit code block',exact:true}).click();
    const dialog = page.locator('.editor-dialog');
    const input = dialog.getByRole('textbox',{name:'Code block',exact:true});
    assert.equal(await input.inputValue(),original);
    await input.fill(replacement);
    await page.keyboard.press('ControlOrMeta+/');
    const edited=opening===header?'  # a % b':replacement;
    assert.equal(await input.inputValue(),edited,'only a listing with a line-comment syntax is changed');
    if(opening===header)await page.keyboard.press('ControlOrMeta+Enter');
    else await dialog.getByRole('button',{name:'OK',exact:true}).click();
    const before = expected;
    expected = expected.replace(opening+'\n'+original,opening+'\n'+edited+(original?'':'\n'));
    await page.waitForFunction(value=>nativeProbe.source===value,expected);
    await page.keyboard.press(mod+'+z');
    await page.waitForFunction(value=>nativeProbe.source===value,before);
    await page.keyboard.press(mod+'+Shift+z');
    await page.waitForFunction(value=>nativeProbe.source===value,expected);
  }
}
