const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
      '.css':'text/css','.otf':'font/otf','.woff2':'font/woff2'})[extname(path)]??'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.writeHead(404).end();}
});
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    for(const mac of [false,true]){
      const context=await browser.newContext({locale:'en-US',viewport:{width:1440,height:1100},
        permissions:['clipboard-read','clipboard-write']});
      await context.addInitScript(isMac=>Object.defineProperty(navigator,'platform',{get:()=>isMac?'MacIntel':'Win32'}),mac);
      const page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto('http://127.0.0.1:'+server.address().port);
      const paper=page.locator('.ProseMirror'),mod=mac?'Meta':'Control';
      await paper.click();
      const chord=async key=>{await page.keyboard.press(mod+'+e');await page.keyboard.press(key);};
      const load=async body=>{
        await page.locator('input#file').setInputFiles({name:'shortcuts.tex',mimeType:'text/plain',
          buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n')});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        if(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed')!=='true')
          await page.locator('[data-source-mode=body]').click();
      };
      const mathReady=async()=>{
        const field=paper.locator('math-field').first();await field.click();
        await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD'&&
          !document.activeElement._mathfield?.focusBlurInProgress);
        return field;
      };
      const importYaml=async text=>{
        await page.locator('#settings-open').click();
        await page.locator('[data-settings-yaml]').evaluate(node=>{node.closest('details').open=true;});
        await page.locator('[data-settings-yaml]').fill(text);
        await page.locator('#settings-apply').click();
        await page.waitForFunction(()=>localStorage.getItem('lineae.config')?.includes('alt+f9'));
        await page.locator('#settings-close').click();
      };
      const settings=page.locator('#settings-panel'), fields=settings.locator('.settings-fields');
      await page.locator('#settings-open').click();
      await settings.locator('.settings-nav').getByRole('button',{name:'Keyboard shortcuts',exact:true}).click();
      assert.equal(await settings.locator('[data-settings-group=keybindings]').getAttribute('open'),'');
      assert.equal(await settings.locator('[data-settings-group="keybindings.global"]').getAttribute('open'),'');
      const beforeFooter=await settings.locator('.settings-actions').boundingBox();
      await fields.evaluate(node=>{node.scrollTop=node.scrollHeight});
      assert.deepEqual(await settings.locator('.settings-actions').boundingBox(),beforeFooter,'settings actions remain fixed while fields scroll');
      assert.equal(await settings.locator('.settings-actions button:visible').count(),4);
      await settings.locator('.settings-nav').getByRole('button',{name:'Keyboard shortcuts',exact:true}).click();

      const save=settings.locator('[data-setting="keybindings.global.save"]');
      assert.ok((await save.locator('kbd').allTextContents()).includes(mac?'⌘':'Ctrl'));
      assert.equal(await save.locator('kbd').filter({hasText:/^Mod$/i}).count(),0);
      const alternatives=settings.locator('[data-setting="keybindings.global.saveAs"]');
      assert.equal(await alternatives.locator('.shortcut-separator').count(),
        await alternatives.locator('[data-shortcut-edit]').count()-1);
      assert.ok((await alternatives.locator('.shortcut-separator').allTextContents()).every(text=>text==='/'));
      assert.equal(await alternatives.locator('[data-shortcut-edit] svg').count(),0,'A binding is represented by its keycaps');
      const lastBinding=await alternatives.locator('.shortcut-option').last().boundingBox();
      const addButton=await alternatives.locator('[data-shortcut-add]').boundingBox();
      assert.ok(lastBinding.x+lastBinding.width<=addButton.x,'Add is placed to the right of the bindings');
      const outline=settings.locator('[data-setting="keybindings.global.showOutline"]');
      await outline.locator('[data-shortcut-add]').click();
      await page.keyboard.press(mod+'+p');
      assert.match(await outline.locator('.shortcut-status').textContent(),/Conflicts with Toggle file tree/);
      assert.equal(await outline.locator('[data-shortcut-capture]').getAttribute('aria-invalid'),'true');
      await page.keyboard.press('Escape');
      assert.equal(await settings.isVisible(),true,'Cancel recording leaves settings open');
      assert.equal(await page.locator('#project-explorer').isVisible(),false,'Recording does not trigger the incumbent shortcut');

      await outline.locator('[data-shortcut-add]').click();
      await page.keyboard.press(mod+'+e');
      await page.keyboard.press('k');
      assert.equal(await outline.locator('[data-shortcut-capture]').getAttribute('aria-invalid'),'false');
      await page.keyboard.press('Enter');
      assert.match(await settings.locator('[data-settings-yaml]').inputValue(),/showOutline: mod\+e k/);
      await page.locator('#settings-apply').click();
      await page.locator('#settings-close').click();
      await paper.click();
      await chord('k');
      assert.equal(await page.locator('#project-explorer').isVisible(),true,'A newly exposed shortcut runs the existing outline action');
      await page.locator('#project-toggle').click();
      await page.locator('#settings-open').click();
      await settings.locator('.settings-nav').getByRole('button',{name:'Keyboard shortcuts',exact:true}).click();
      const binding=outline.locator('[data-shortcut-edit]');
      const remove=outline.locator('.shortcut-remove');
      assert.equal(await remove.evaluate(node=>getComputedStyle(node).opacity),'0');
      await binding.locator('kbd').first().click();
      assert.equal(await outline.locator('[data-shortcut-capture]').isVisible(),true);
      await page.keyboard.press('Escape');
      await binding.hover();
      assert.equal(await remove.evaluate(node=>getComputedStyle(node).opacity),'1');
      const keyBounds=await binding.boundingBox(), removeBounds=await remove.boundingBox();
      assert.ok(removeBounds.y<keyBounds.y);
      assert.equal(removeBounds.x<keyBounds.x,mac,'Delete appears in the platform corner');
      await remove.click();
      assert.equal(await outline.locator('[data-shortcut-edit]').count(),0);
      assert.match(await settings.locator('[data-settings-yaml]').inputValue(),/showOutline: null/);
      await page.locator('#settings-apply').click();
      await page.locator('#settings-close').click();

      await load('Backtick');
      await paper.click();await page.keyboard.press('End');
      await page.keyboard.type('`');
      assert.equal(await paper.evaluate(node=>node.editor.isActive('code')),true,'One backtick still toggles inline code');
      await page.waitForTimeout(100);
      await page.keyboard.press('Backquote');
      assert.equal(await paper.textContent(),'Backtick`','A rapid double backtick inserts one literal backtick');
      assert.equal(await paper.locator('code').count(),0,'The literal backtick is outside inline code');
      assert.equal(await paper.evaluate(node=>node.editor.isActive('code')),false,'Double backtick leaves code mode off');
      assert.equal(await paper.locator('math-field').count(),0,'Double backtick does not insert a formula');
      await page.keyboard.press('Backquote');
      await paper.locator('pre code').waitFor();
      assert.equal(await paper.locator('math-field').count(),0,'Code fences do not create math fields');
      assert.equal(await paper.locator('pre code').count(),1,'Triple backtick opens one code block');
      assert.equal((await paper.textContent()).includes('`'),false,'Triple backtick consumes the literal from the second press');
      assert.match(await paper.textContent(),/Backtick/,'Triple backtick preserves surrounding text');
      await page.keyboard.type("```a''");
      await page.keyboard.press('Alt+Backquote');
      assert.equal(await paper.locator('pre code').textContent(),"```a''`");

      await load('Literal');await paper.click();await page.keyboard.press(mod+'+a');
      for(let i=0;i<3;i++)await page.keyboard.press('Alt+Backquote');
      await page.keyboard.type('rust quoted');
      assert.equal(await paper.textContent(),'```rust quoted','Explicit openers must not trigger a Markdown fence on space');
      assert.equal(await paper.locator('pre').count(),0);

      await load('Quotes');await paper.click();await page.keyboard.press('End');
      const quoted="Quotes `one' and `two' then ``three''";
      for(const char of quoted.slice('Quotes'.length)){
        if(char==='`')await page.keyboard.press('Alt+Backquote');
        else await page.keyboard.type(char);
      }
      assert.equal(await paper.textContent(),quoted,'Literal TeX openers must not become Markdown code delimiters');
      assert.equal(await paper.locator('code').count(),0);
      await page.keyboard.press(mod+'+z');
      assert.notEqual(await paper.textContent(),quoted);
      await page.keyboard.press(mod+'+Shift+z');
      assert.equal(await paper.textContent(),quoted);
      await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror .tex-quote-ligature').length===6);
      assert.deepEqual(await paper.locator('.tex-quote-ligature').evaluateAll(nodes=>nodes.map(n=>n.dataset.texLigature)),['‘','’','‘','’','“','”']);
      await page.locator('[data-source-mode=source]').click();
      assert.ok((await page.locator('.tex-workspace .cm-content').innerText()).includes(quoted));
      await page.locator('[data-source-mode=body]').click();
      assert.equal(await paper.textContent(),quoted);

      await load('Inline');await paper.click();await page.keyboard.press('End');
      await page.keyboard.press('Backquote');await page.keyboard.type('code');
      assert.equal(await paper.locator('code').textContent(),'code','Typing after one backtick stays in inline code');
      await page.keyboard.press('Backquote');await page.keyboard.type('plain');
      assert.equal(await paper.locator('code').textContent(),'code','A later backtick exits inline code without inserting a literal');
      assert.equal(await paper.textContent(),'Inlinecodeplain');

      await load('Window');await paper.click();await page.keyboard.press('End');
      await page.keyboard.press('Backquote');
      await page.waitForTimeout(720);
      await page.keyboard.press('Backquote');
      assert.equal(await paper.textContent(),'Window','Presses more than 650ms apart toggle code, not insert a literal');
      assert.equal(await paper.evaluate(node=>node.editor.isActive('code')),false);

      await load('Typing');await paper.click();await page.keyboard.press('End');
      await page.keyboard.type('``plain');
      assert.equal(await paper.textContent(),'Typing`plain','Fast consecutive text input produces a literal and following plain text');
      assert.equal(await paper.locator('code').count(),0,'Following text does not inherit a stale code mark');

      await load('Alpha');
      await paper.click();await page.keyboard.press('End');await page.keyboard.type('$');
      await page.waitForFunction(()=>Boolean(document.querySelector('.math-inline math-field')));
      assert.equal(await paper.locator('math-field').count(),1,'$ input remains enabled');
      await load('Alpha');await paper.click();await page.keyboard.press('End');
      await page.keyboard.press(mod+'+f');
      await paper.locator('.math-display math-field').waitFor();
      await load('Alpha');await paper.click();await page.keyboard.press('End');
      await page.keyboard.press(mod+'+Shift+f');
      await paper.locator('.math-inline math-field').waitFor();
      let field=await mathReady();
      await page.keyboard.press(mod+'+m');
      await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\begin{pmatrix}'));
      await load('$x$');field=await mathReady();await field.evaluate(node=>{node.position=node.lastOffset;});
      let downloads=0;page.on('download',()=>downloads++);
      await page.keyboard.press(mod+'+Shift+s');
      await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\sum'));
      assert.equal(downloads,0,'Math summation wins over global Save As');
      await load('Alpha');await paper.click();
      await page.keyboard.press(mod+'+Shift+6');
      await paper.locator('table').waitFor();
      await paper.locator('td').first().click();
      const beforeRows=await paper.locator('tr').count();
      await chord('Shift+r');
      assert.equal(await paper.locator('tr').count(),beforeRows+1);
      await chord('x');
      assert.equal(await paper.locator('tr').count(),beforeRows);
      await paper.locator('td').first().click();await chord('r');
      assert.equal(await paper.locator('td').first().getAttribute('data-align'),'right','Table cells reuse paragraph alignment shortcuts');
      await load('Alpha');await paper.click();await chord('2');
      await page.locator('.tex-code .cm-content').waitFor({state:'visible'});
      await page.locator('.tex-code .cm-content').click();await page.keyboard.press(mod+'+f');
      await page.locator('.cm-search').waitFor({state:'visible'});
      await page.keyboard.press('Escape');
      const overrides=`keybindings:
  editor:
    dollar: null
  source:
    find: alt+f9
    replace: alt+h
    indent: alt+i
    outdent: null
    undo: alt+z
    redo: alt+y
    complete: alt+space
  math:
    palette: alt+b
    nextSlot: alt+n
    previousSlot: alt+p
    enterLine: alt+enter
    eraseObject: alt+d
  system:
    selectAll: alt+a
    copy: alt+c
    cut: alt+x
    paste: alt+v
`;
      await importYaml(overrides);
      const code=page.locator('.tex-code .cm-content');await code.click();
      await page.keyboard.press(mod+'+f');
      assert.equal(await page.locator('.cm-search').count(),0,'Disabled original source shortcut does not fall through');
      await page.keyboard.press('Alt+F9');await page.locator('.cm-search').waitFor();
      await page.keyboard.press('Escape');await code.click();await page.keyboard.press('Alt+a');
      await page.keyboard.insertText('x');const beforeTab=await code.innerText();
      await page.keyboard.press('Tab');assert.equal(await code.innerText(),beforeTab,'Remapped Tab does not retain native indentation');
      await page.keyboard.press('Alt+i');assert.match(await code.innerText(),/^ {4}x/);
      await page.keyboard.press('Alt+a');await page.keyboard.press('Alt+c');
      await page.waitForFunction(async()=>/x/.test(await navigator.clipboard.readText()));
      await page.keyboard.press('End');await page.keyboard.press('Alt+v');
      await page.waitForFunction(()=>document.querySelector('.cm-content').textContent.match(/x/g)?.length===2);
      await load('Alpha');await paper.click();await page.keyboard.press('End');await page.keyboard.type('$');
      assert.equal(await paper.locator('math-field').count(),0,'YAML null disables $ input rule');
      assert.match(await paper.textContent(),/Alpha\$/);
      await load('$\\frac{\\placeholder{}}{\\placeholder{}}$');field=await mathReady();
      await field.evaluate(node=>{
        const model=node._mathfield.model;
        for(let i=0;i<=node.lastOffset;i++)if(model.at(i)?.type==='placeholder'){
          node.selection={ranges:[[i-1,i]]};break;
        }
      });
      const selection=await field.evaluate(node=>node.selection.ranges);
      await page.keyboard.press('Tab');
      assert.deepEqual(await field.evaluate(node=>node.selection.ranges),selection,'Native MathLive Tab is suppressed after remapping');
      await page.keyboard.press('Alt+n');
      assert.notDeepEqual(await field.evaluate(node=>node.selection.ranges),selection);
      await page.keyboard.press('Alt+p');
      assert.deepEqual(await field.evaluate(node=>node.selection.ranges),selection);
      await load('$x$');field=await mathReady();await page.keyboard.press('Backslash');
      assert.equal(await page.locator('.command-menu').isVisible(),false,'Old palette key is not retained');
      await page.keyboard.press('Alt+b');
      await page.locator('.command-menu').waitFor({state:'visible'});
      await page.keyboard.press('Escape');
      await load('$\\int\\mathord{\\placeholder{}}$');field=await mathReady();
      await field.evaluate(node=>{
        const model=node._mathfield.model;
        for(let i=0;i<=node.lastOffset;i++)if(model.at(i)?.command==='\\int'){node.position=i;break;}
      });
      await page.keyboard.press('Alt+d');
      assert.ok(await field.evaluate(node=>node.selection.ranges.some(([a,b])=>a!==b)));
      await page.keyboard.press('Alt+d');
      assert.equal(await field.evaluate(node=>node.value),'','Remapped structural deletion keeps two-press behavior');
      await load('\\[x\\]');field=await mathReady();await field.evaluate(node=>{node.position=node.lastOffset;});
      await page.keyboard.press('Alt+Enter');
      await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\begin{gathered}'));
      assert.deepEqual(errors,[]);
      console.log((mac?'macOS':'Windows')+' shortcuts passed: defaults, scopes, source YAML, clipboard aliases, math native remapping and null.');
      await context.close();
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
