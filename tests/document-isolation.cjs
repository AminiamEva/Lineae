const assert = require('node:assert/strict');

// Reuse the editor browser suite's real server and file picker. Repeated
// calls deliberately have the same spelling, even in different owners.
const cases = [
  ['paragraph', 'First \\opaque{a} right.|'],
  ['heading', '\\section{Title \\opaque{a} end|}'],
  ['center', '\\begin{center}\nCentered \\opaque{a} end.|\n\\end{center}'],
  ['quote', '\\begin{quote}\nQuote \\opaque{a} end.|\n\\end{quote}'],
  ['list', '\\begin{itemize}\n\\item First \\opaque{a} end.\n\\item Second \\opaque{a} end.|\n\\end{itemize}'],
  ['table', '\\begin{tabular}{ll}\nA & B \\\\\nC & Cell \\opaque{a} end.| \\\\\n\\end{tabular}'],
  ['shared', 'One \\opaque{a} end.\\par Two \\opaque{a} end.|'],
  ['mixed', 'Math $x^2$ and \\opaque{a} then \\opaque{a} end.|'],
];

module.exports = async (context,url) => {
  const page=await context.browser().newPage({locale:'en-US'});
  const paper=page.locator('.ProseMirror').first(), keys=page.keyboard;
  const load=async body=>{
    const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name:'isolation.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await paper.locator('[data-raw-inline]').first().waitFor({timeout:4000});
    return source;
  };
  try{
    await page.goto(url,{waitUntil:'networkidle'});
    await require('./workspace-ui-helpers.cjs').setIndentOnSave(page,false);
    // Rendering: every occurrence has a visible, independently hittable
    // label and the surrounding text remains in the editable DOM.
    await load(cases.map(([,body])=>body.replace('|','')).join('\n\n'));
    const atoms=paper.locator('[data-raw-inline]');
    const count=cases.reduce((n,[,body])=>n+body.split('\\opaque{a}').length-1,0);
    assert.equal(await atoms.count(),count,'one protected atom per call');
    assert.equal(await paper.locator('td').count(),4);
    assert.equal(await paper.locator('math-field').count(),1);
    for(const width of [1160,740]){
      await page.setViewportSize({width,height:800});
      for(const atom of await atoms.all()){
        await atom.evaluate(el=>el.scrollIntoView({block:'center'}));
        assert.ok(await atom.evaluate(el=>{
          const label=el.querySelector('[data-raw-inline-label]');
          const rect=label?.getBoundingClientRect();
          return el.contentEditable==='false'&&el.parentNode.isContentEditable&&
            rect?.width>0&&rect.height>0&&el.contains(document.elementFromPoint(
              rect.left+rect.width/2,rect.top+rect.height/2));
        }),'visible command under pointer at '+width);
      }
    }
    // Editing: type in the last owner, undo / redo, then locate the
    // exact occurrence through the inline editor after the offsets moved.
    await page.setViewportSize({width:1160,height:800});
    for(const [name,body] of cases){
      const source=await load(body.replace('|',''));
      const last=atoms.last();
      const parent=last.locator('..');
      const original=await parent.innerText();
      await parent.click({position:{x:3,y:6}});
      await keys.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
      await keys.insertText('Z');
      assert.equal(await parent.innerText(),original+'Z',name);
      await keys.press('ControlOrMeta+z');
      assert.equal(await parent.innerText(),original,name+' undo');
      await keys.press('ControlOrMeta+y');
      assert.equal(await parent.innerText(),original+'Z',name+' redo');
      await last.dblclick();
      const panel=paper.locator('.inline-block-source .cm-content');
      await panel.waitFor({timeout:3000});
      assert.equal(await panel.innerText(),'\\opaque{a}',name);
      await keys.press('ControlOrMeta+a');
      await keys.insertText('\\opaque{edited}');
      await keys.press('ControlOrMeta+Enter');
      await panel.waitFor({state:'detached',timeout:3000});
      // Source round trip: compare the entire file, then rebuild Document
      // from these bytes. Only the last repeated command may have changed.
      await page.locator('[data-source-mode=source]').click();
      const pos=source.indexOf(body.replace('|',''))+body.indexOf('|');
      const edited=source.slice(0,pos)+'Z'+source.slice(pos);
      const start=edited.lastIndexOf('\\opaque{a}');
      const expected=edited.slice(0,start)+'\\opaque{edited}'+edited.slice(start+'\\opaque{a}'.length);
      const actual=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      assert.equal(actual,expected,name+' source');
      await page.locator('[data-source-mode=body]').click();
      await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(actual)});
      await paper.locator('[data-raw-inline]').filter({hasText:'edited'}).waitFor({timeout:3000});
      assert.equal(await atoms.count(),body.split('\\opaque{a}').length-1,name+' reimport');
    }

    // Bulk input and plain paste must survive actual TeX space collapsing.
    const batch=await load('AB and \\opaque{a} tail. % keep  this');
    await paper.evaluate(el=>{
      el.editor.view.focus();
      el.editor.commands.setTextSelection(2);
    });
    await keys.insertText('X  Y');
    await paper.evaluate(el=>el.editor.view.pasteText('a   b'));
    const content=()=>paper.evaluate(el=>el.editor.state.doc.textContent);
    assert.ok((await content()).startsWith('AX  Ya   bB'));
    await keys.press('ControlOrMeta+z');
    assert.ok((await content()).startsWith('AX  YB'));
    await keys.press('ControlOrMeta+y');
    await page.locator('[data-source-mode=source]').click();
    const batchSource=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.equal(batchSource,batch.replace('AB','AX\\space{}\\space{}Ya\\space{}\\space{}\\space{}bB'));
    await page.locator('[data-source-mode=body]').click();
    await page.locator('#file').setInputFiles({name:'batch.tex',mimeType:'text/plain',buffer:Buffer.from(batchSource)});
    await paper.locator('[data-raw-inline]').first().waitFor();
    assert.ok((await content()).startsWith('AX  Ya   bB'));

    // #259: a swallowed CJK line end must not reappear as a space when
    // the neighbouring text becomes an explicit TeX space command.
    const file=async text=>page.locator('#file').setInputFiles({
      name:'join.tex',mimeType:'text/plain',buffer:Buffer.from(text)
    });
    const source='\\documentclass{ctexart}\n\\begin{document}\n哈\n哈\n\\end{document}\n';
    await file(source);
    const text=()=>paper.evaluate(el=>el.editor.state.doc.textContent);
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.textContent==='哈哈');
    await paper.locator('p').first().click();
    await keys.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
    await keys.press('ArrowRight');
    const width=()=>paper.locator('p').first().evaluate(el=>{
      const r=document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect().width;
    });
    let w=await width();
    for(let n=1;n<=3;n++){
      await keys.press('Space');
      assert.equal(await text(),'哈'+' '.repeat(n)+'哈');
      const next=await width();
      assert.ok(next>w,'each typed space takes visible width');
      w=next;
    }
    await keys.press('ControlOrMeta+z');
    assert.equal(await text(),'哈哈');
    await keys.press('ControlOrMeta+y');
    assert.equal(await text(),'哈   哈');
    await keys.press('Backspace');
    assert.equal(await text(),'哈  哈');
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({name:'join.tex',createWritable:async()=>({
        write:async data=>{window.joinFile=data;},close:async()=>{}
      })});
    });
    await keys.press('ControlOrMeta+s');
    await page.waitForFunction(()=>!!window.joinFile);
    const saved=await page.evaluate(()=>window.joinFile);
    assert.equal(saved,source.replace('哈\n哈','哈%\n\\ \\ 哈'));
    await file(saved);
    await page.waitForFunction(()=>document.querySelector('.ProseMirror').editor.state.doc.firstChild.childCount===4);
    assert.equal(await text(),'哈  哈');
  }finally{await page.close();}
};
