const assert = require('node:assert/strict');

module.exports = async function checkSourceReconciliation(context,url) {
  // Playwright's clock also affects future pages in the same browser context.
  const isolated = await context.browser().newContext({locale:'en-US',viewport:{width:1280,height:1400}});
  try {
    const page = await isolated.newPage();
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:59Z'));
    await page.goto(url);
    const original='\\documentclass{article}\r\n\\begin{document}\nFirst  paragraph. % first\r\n\r\n'+
      'Stable $\\frac12$ formula.\n\nRepeated text.\r\n\r\nRepeated text.\n\\end{document}% tail';
    await page.locator('#file').setInputFiles({name:'source-reconciliation.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    const paper=page.locator('main .ProseMirror');
    const mode=name=>page.locator('[data-source-mode='+name+']').click();
    const clipboard=async()=>{await page.locator('.tex-actions button').nth(2).click();return page.evaluate(()=>window.texForTest);};
    const codeReplace=async(from,to)=>page.locator('.cm-content').evaluate((node,[old,newText])=>{
      const view=node.cmView.view,index=view.state.doc.toString().indexOf(old);
      if(index<0)throw Error('Missing source: '+old);
      view.dispatch({changes:{from:index,to:index+old.length,insert:newText}});
    },[from,to]);
    await paper.getByText('Repeated text.',{exact:true}).last().waitFor();
    await mode('split');
    await paper.evaluate(el=>{
      navigator.clipboard.writeText=async value=>{window.texForTest=value;};
      const editor=el.editor,{state}=editor;
      const last=state.doc.content.size-state.doc.lastChild.nodeSize+1;
      editor.commands.setTextSelection({from:last+2,to:last+6});
      window.savedMathField=el.querySelector('math-field');
      window.lastAuthoredNode=state.doc.lastChild;
      window.sourceStepSizes=[];
      editor.on('transaction',({transaction:tr})=>{
        for(const step of tr.steps){
          if(Number.isInteger(step.from)&&Number.isInteger(step.to)) window.sourceStepSizes.push(step.to-step.from);
        }
      });
    });
    // A minute boundary must not turn a body edit into a document attribute change.
    await page.clock.setFixedTime(new Date('2026-12-16T12:01:00Z'));
    await codeReplace('First','Much longer first');
    await paper.getByText('Much longer first  paragraph.',{exact:true}).waitFor();
    await paper.evaluate(el=>{
      const {doc,selection}=el.editor.state;
      if(selection.$from.parent!==doc.lastChild || selection.$from.parentOffset!==2 ||
        selection.$to.parentOffset!==6)throw Error('source edit moved the selection into a different owner');
      if(el.querySelector('math-field')!==window.savedMathField||doc.lastChild!==window.lastAuthoredNode)
        throw Error('an unrelated field or paragraph was rebuilt');
      if(window.sourceStepSizes.length!==1||window.sourceStepSizes[0]>8)
        throw Error('source update was not confined to its changed range');
    });
    await codeReplace('\\end{document}','');
    await page.locator('.tex-message').filter({hasText:/Invalid document|无法识别文档/}).waitFor({timeout:4000});
    await mode('body');
    assert.ok(await page.locator('.tex-workspace').isVisible(),'an incomplete source draft cannot become a new rich revision');
    await paper.getByText('Much longer first  paragraph.',{exact:true}).waitFor();
    await codeReplace('% tail','\\end{document}% tail');
    await mode('body');
    const tail=paper.getByText('Repeated text.',{exact:true}).last();
    await tail.waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    await paper.getByText('First  paragraph.',{exact:true}).waitFor();
    await mode('source');
    assert.equal(await clipboard(),original,'undo restores every byte after split recovery');
    await mode('body');
    await page.keyboard.press('ControlOrMeta+y');
    await mode('source');
    assert.equal(await clipboard(),original.replace('First','Much longer first'),'redo restores only the author edit');

    // A source-only change is a real history event even when its projected
    // document is the very same ProseMirror node.
    await mode('body');
    await paper.evaluate(el=>{window.richRevision=el.editor.state.doc;});
    await mode('source');
    await codeReplace('% first','% edited comment');
    await mode('body');
    assert.ok(await paper.evaluate(el=>el.editor.state.doc===window.richRevision));
    await page.keyboard.press('ControlOrMeta+z');
    await mode('source');
    assert.equal(await clipboard(),original.replace('First','Much longer first'));
    await mode('body');
    await page.keyboard.press('ControlOrMeta+y');
    await mode('source');
    assert.equal(await clipboard(),original.replace('First','Much longer first').replace('% first','% edited comment'));

    // A dirty preview that returns to the entry bytes does not consume an
    // earlier Document undo event, even if its owning paragraph was replaced.
    await mode('body');
    await paper.getByText('Repeated text.',{exact:true}).last().click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.insertText('V');
    await paper.getByText('Repeated text.V',{exact:true}).waitFor();
    await mode('split');
    await codeReplace('Repeated text.V','Temporary source text.');
    await paper.getByText('Temporary source text.',{exact:true}).waitFor();
    await codeReplace('Temporary source text.','Repeated text.V');
    await paper.getByText('Repeated text.V',{exact:true}).waitFor();
    await mode('body');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await paper.getByText('Repeated text.V',{exact:true}).count(),0,
      'discarded Source preview did not evict an earlier Document undo event');
  } finally {await isolated.close();}
};
