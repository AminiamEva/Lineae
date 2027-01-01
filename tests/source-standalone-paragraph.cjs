const assert = require('node:assert/strict');
const {readFile, mkdtemp, writeFile, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {setIndentOnSave} = require('./workspace-ui-helpers.cjs');

module.exports = async (context, url) => {
  const page = await context.browser().newPage();
  const dir = await mkdtemp(join(tmpdir(),'lineae-paragraph-'));
  const lineEnd=process.platform==='darwin'?'Meta+ArrowRight':'End';
  try {
    await page.goto(url);
    await setIndentOnSave(page,false);
    // Editing the title publishes TeX metadata, not a source import. Neither
    // a view-only round trip nor undo should change ownership of the body.
    const title=page.locator('#document-meta .doc-title');
    await title.fill('Generated 50%');
    await title.press('Control+Shift+j');
    const body=page.locator('.ProseMirror').first();
    await body.locator('p').last().click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await title.textContent(),'');
    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await title.textContent(),'Generated 50%');
    await body.locator('p').last().click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('tail');
    assert.equal(await body.locator('p').count(),3);
    await page.locator('[data-source-mode=source]').click();
    await page.locator('[data-source-mode=body]').click();
    await body.locator('p').last().click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('replacement');
    assert.equal(await body.evaluate(el=>el.editor.state.doc.textContent),'replacement');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await body.evaluate(el=>el.editor.state.doc.textContent),'tail');
    await page.keyboard.press('ControlOrMeta+y');
    await page.locator('[data-source-mode=source]').click();
    const authored=await page.locator('.tex-code .cm-content').innerText();
    assert.match(authored,/\\title\{Generated 50\\%\}/);
    assert.match(authored,/\\maketitle\s+replacement\s+\\end\{document\}/);
    const code=page.locator('.tex-code .cm-content');
    await code.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(authored.replace('replacement','Intro'));
    await page.locator('[data-source-mode=body]').click();
    await body.locator('p').last().click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.type('1. first');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('nested');
    for(let i=0;i<3;i++)await page.keyboard.press('Enter');
    await page.keyboard.insertText('Tail');
    assert.equal(await body.locator('ol ol').count(),1);
    assert.equal(await body.locator(':scope > p').nth(-2).textContent(),'');
    assert.equal(await body.locator('p').last().textContent(),'Tail');
    await page.locator('[data-source-mode=source]').click();
    assert.match(await code.innerText(),/\\end\{enumerate\}\s*\\strut\{\}\\par\s*Tail/);
    await code.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(authored.replace('replacement','\\mbox{protected}\n\nEditable'));
    await page.locator('[data-source-mode=body]').click();
    assert.equal(await body.locator('[data-raw]').first().getAttribute('contenteditable'),'false');
    await body.locator('p').last().click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.insertText('!');
    assert.equal(await body.locator('p').last().innerText(),'Editable!');
    for (const [name,first,eol] of [
      ['comment','Before. % keep-note\r\nNext.','\n'],
      ['box','Left \\mbox{fixed span} right.','\r\n'],
      ['raw','\\unknown{keep}','\r\n'],
      ['plain','普通首段。','\n'],
    ]) {
      const target = '重复的末段。';
      const body = [first,target,target].join(eol+' \t'+eol);
      const original = '\\documentclass{article}\r\n\\begin{document}\n'+body+' \t\r\n\\end{document}% tail';
      const last = original.lastIndexOf(target)+target.length;
      const expected = original.slice(0,last)+'Q'+original.slice(last);
      await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
      await page.locator('[data-source-mode=body]').click();
      const paragraphs = page.locator('.ProseMirror p').filter({hasText:target});
      await paragraphs.last().click();await page.keyboard.press(lineEnd);await page.keyboard.insertText('Q');
      assert.equal((await paragraphs.last().innerText()).trimEnd(),target+'Q');
      await page.keyboard.press('ControlOrMeta+z');assert.equal((await paragraphs.last().innerText()).trimEnd(),target);
      await page.keyboard.press('ControlOrMeta+y');assert.equal((await paragraphs.last().innerText()).trimEnd(),target+'Q');
      assert.equal((await paragraphs.first().innerText()).trimEnd(),target);
      await page.evaluate(()=>{
        window.paraSaved=null;
        window.showSaveFilePicker=async()=>({name:'saved.tex',createWritable:async()=>{
          let text;
          return {write:async s=>{text=s;},close:async()=>{window.paraSaved=text;}};
        }});
      });
      await page.keyboard.press('ControlOrMeta+s');
      await page.waitForFunction(()=>window.paraSaved!==null);
      const disk=join(dir,name+'.tex');await writeFile(disk,await page.evaluate(()=>window.paraSaved));
      assert.deepEqual(await readFile(disk),Buffer.from(expected),name+' Document save');
      await page.locator('#file').setInputFiles(disk);
      await page.locator('[data-source-mode=split]').click();
      assert.ok(await page.locator('.ProseMirror').first().evaluate(el=>!!el.closest('[inert]')));
      await page.locator('[data-source-mode=source]').click();
      await page.evaluate(()=>{navigator.clipboard.writeText=async text=>{window.paraCopied=text;};});
      await page.locator('.tex-actions button').nth(2).click();
      assert.equal(await page.evaluate(()=>window.paraCopied),expected,name+' reopened');
    }
    // An accepted structure change must leave the *next* keystroke writable.
    // Check both the live document and the actual source after reopening.
    for(const [body,keys,expected] of [
      ['A\\par\nText',['ControlOrMeta+Shift+7','a','Enter','b','Enter','Enter'],
        /A\\par\n\\begin\{enumerate\}\s+\\item Texta\s+\\item b\s+\\end\{enumerate\}\s+xy/],
      ['A\\par\nText',['ControlOrMeta+Alt+1','a','ControlOrMeta+Alt+0'],/A\\par\nTextaxy/],
      ['Alpha \\emph{word} text',['ControlOrMeta+Shift+7','a','Enter','Enter'],
        /\\item Alpha \\emph\{word\} texta\s+\\end\{enumerate\}\s+xy/],
      ['Alpha \\emph{word} text',['ControlOrMeta+a','Backspace'],/\\begin\{document\}\s+xy\s+\\end\{document\}/],
      ['Text',['Enter','>','Space','a','Enter','Enter'],/\\begin\{quote\}\s+a\s+\\end\{quote\}\s+xy/],
      ['Text',['Enter','ControlOrMeta+Shift+8','a','Enter','b','Tab','c','Enter','Enter'],
        /\\item a\s+\\begin\{itemize\}\s+\\item bc\s+\\end\{itemize\}\s+\\end\{itemize\}\s+xy/],
      ['\\unknown{keep}\n\nText',['Enter'],/\\unknown\{keep\}\s+Text\\par\s+xy/],
      ['Text',['Enter','1','.','Space','a','Enter','Enter'],/\\item a\s+\\end\{enumerate\}\s+xy/],
      ['\\unknown{keep}\n\nText',['Enter','1','.','Space','a','Enter','b','Enter','Enter'],
        /\\unknown\{keep\}[\s\S]*\\item a\s+\\item b\s+\\end\{enumerate\}\s+xy/],
      ['A % keep',['Enter'],/A\s+xy % keep/],
      ['A % keep',['Backspace'],/\nxy % keep/],
      ['A % keep',['ControlOrMeta+b'],/A\\textbf\{xy\} % keep/],
      ['\\section{Title}\nText',['ControlOrMeta+a','q'],/\\begin\{document\}\s+qxy\s+\\end\{document\}/],
    ]){
      const open=async source=>{
        await page.locator('#file').setInputFiles({name:'continue.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
        await page.locator('[data-source-mode=body]').click();
      };
      await open('\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}% tail');
      await page.locator('.ProseMirror p').last().click();
      if(body==='A % keep'){
        // Place the caret immediately before the space, even when the
        // browser's End key includes trailing whitespace.
        await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
        await page.keyboard.press('ArrowRight');
      }else await page.keyboard.press(lineEnd);
      for(const key of keys)await page.keyboard.press(key);
      await page.keyboard.type('xy');
      const content=()=>page.locator('.ProseMirror').first().evaluate(el=>el.editor.state.doc.lastChild.textContent.trim());
      assert.match(await content(),/xy$/,body);
      await page.locator('[data-source-mode=source]').click();
      await page.locator('.tex-actions button').nth(2).click();
      const source=await page.evaluate(()=>window.paraCopied);
      assert.match(source,expected);
      assert.match(source,/\n\\end\{document\}% tail$/);
      await open(source);
      assert.match(await content(),/xy$/,source);
    }
    // Undoing removal of the entire last paragraph must restore its original
    // insertion point between the same separators, including trailing spaces.
    const erased='\\documentclass{article}\n\\begin{document}\nFirst. % keep-note\r\n\nLast. \t\r\n\\end{document}';
    await page.locator('#file').setInputFiles({name:'erased.tex',mimeType:'text/plain',buffer:Buffer.from(erased)});
    await page.locator('[data-source-mode=body]').click();
    const last=page.locator('.ProseMirror p').last();
    await last.click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+ArrowLeft':'Shift+Home');
    await page.keyboard.press('Backspace');
    assert.equal((await last.innerText()).trim(),'');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal((await last.innerText()).trim(),'Last.');
    await page.locator('[data-source-mode=source]').click();
    await page.locator('.tex-actions button').nth(2).click();
    assert.equal(await page.evaluate(()=>window.paraCopied),erased,'undo entire last paragraph');

    const original='\\documentclass{article}\r\n\\begin{document}\nLeft \\mbox{fixed span} right.\r\n\nTarget.\n\\end{document}';
    await page.locator('#file').setInputFiles({name:'pending.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    await page.locator('[data-source-mode=body]').click();
    const first=page.locator('.ProseMirror p').first();
    const fixed=first.locator('[data-raw-inline]');
    assert.equal(await fixed.getAttribute('contenteditable'),'false');
    assert.equal(await fixed.innerText(),'fixed span');
    assert.ok(await fixed.locator('.lua-atom-edit').count());
    await first.click();
    await page.keyboard.press('Home');
    await page.keyboard.insertText('前');
    await page.keyboard.press(lineEnd);
    await page.keyboard.insertText('后');
    assert.equal(await first.innerText(),'前Left fixed span right.后');
    await page.locator('[data-source-mode=source]').click();
    await page.evaluate(()=>{navigator.clipboard.writeText=async text=>{window.paraCopied=text;};});
    await page.locator('.tex-actions button').nth(2).click();
    assert.equal(await page.evaluate(()=>window.paraCopied),original.replace('Left','前Left').replace('right.','right.后'));
    await page.locator('[data-source-mode=body]').click();
    await first.click();
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await first.innerText(),'Left fixed span right.');
    await fixed.dblclick();
    await first.locator('.inline-block-source .cm-content').waitFor();
    assert.equal(await first.locator('.inline-block-source .cm-content').innerText(),'\\mbox{fixed span}');
    // Observe the paragraph after layout with the panel still open. Closing
    // the panel first can hide an erroneous break on the following frame.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await first.locator('.tex-paragraph-break').count(),0);
    await page.keyboard.press('Escape');
    await first.locator('.inline-block-source').waitFor({state:'detached'});
    // A programmatic attempt to overwrite the atom still triggers the
    // existing data-loss protection, even without a DOM editing surface.
    await page.locator('.ProseMirror').evaluate(el=>{
      const {state,view}=el.editor;
      view.dispatch(state.tr.delete(0,state.doc.firstChild.nodeSize));
    });
    assert.equal(await first.innerText(),'Left fixed span right.');
    const refusal=await page.locator('#status').innerText();
    assert.match(refusal,/read-only command|只读命令/i);
    assert.doesNotMatch(refusal,/source|源码/i);
    assert.ok(await first.isVisible());
    // A follow-up document transaction from a plugin is outside the verified
    // edit. It cannot expand the user's one-character patch into a second edit.
    await page.locator('.ProseMirror').evaluate(el=>{
      const editor=el.editor;
      const Plugin=editor.state.plugins[0].constructor;
      editor.registerPlugin(new Plugin({appendTransaction(transactions,_old,current) {
        if(transactions.some(tr=>tr.docChanged) && current.doc.lastChild.textContent==='Target.Q' &&
            current.doc.firstChild.textContent!=='X')
          return current.tr.insert(0,current.schema.nodes.paragraph.create(null,current.schema.text('X')));
      }}));
    });
    const target=page.locator('.ProseMirror p').last();
    await target.click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.insertText('Q');
    assert.equal(await first.innerText(),'Left fixed span right.');
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({name:'pending.tex',createWritable:async()=>({
        write:async text=>{window.paraWritten=text;},
        close:async()=>{throw Error('test: disk unavailable');}
      })});
    });
    const downloads=[];
    page.on('download',file=>downloads.push(file.suggestedFilename()));
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('disk unavailable'));
    const expected=original.replace('Target.','Target.Q');
    assert.equal(await page.evaluate(()=>window.paraWritten),expected);
    assert.equal(await target.innerText(),'Target.Q');
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({name:'pending-copy.tex',createWritable:async()=>({
        write:async text=>{window.paraPending=text;},
        close:()=>new Promise(resolve=>{window.paraRelease=resolve;})
      })});
    });
    await target.click();
    await page.keyboard.press(lineEnd);
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>typeof window.paraRelease==='function');
    await page.keyboard.insertText('新');
    await page.evaluate(()=>window.paraRelease());
    await page.waitForFunction(()=>document.querySelector('#status').textContent.match(/已保存|Saved/i));
    assert.equal(await page.evaluate(()=>window.paraPending),expected);
    assert.equal(await target.innerText(),'Target.Q新');
    await page.locator('[data-source-mode=source]').click();
    await page.locator('.tex-actions button').nth(2).click();
    assert.equal(await page.evaluate(()=>window.paraCopied),expected.replace('Target.Q','Target.Q新'));
    assert.equal(await page.locator('.tex-dirty').isVisible(),true);
    assert.deepEqual(downloads,[],'A failed disk write must not export a ZIP or another copy');
  } finally {
    await page.close();
    await rm(dir,{recursive:true,force:true});
  }
};
