const assert=require('node:assert/strict');

module.exports=async function checkTabularMerge(context,url){
  const page=await context.newPage();
  try {
    await page.goto(url);
    const original=['\\documentclass{article}','\\begin{document}','Before.','','\\begin{table}[ht]',
      '\\centering','\\begin{tabular}{lcr}','   A  & % keep\r\n  B & C \\\\ ',
      '  D & E  & F  \\\\','\\end{tabular}','\\caption{Preserve}\\label{old}',
      '\\end{table}','','After.','\\end{document}',''].join('\r\n');
    await page.locator('input[type=file]').setInputFiles({name:'merge.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    await page.locator('[data-source-mode=body]').click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.editor?.getText().includes('After.'));
    const states=await page.locator('.ProseMirror').evaluate(el=>{
      const editor=el.editor,states=[];
      function cells(){
        const positions=[];
        editor.state.doc.descendants((node,pos)=>{if(node.type.name==='tableCell')positions.push(pos);});
        return positions;
      }
      function merge(index){
        const at=cells();
        editor.commands.setCellSelection({anchorCell:at[index],headCell:at[index+1]});
        editor.commands.mergeCells();
      }
      const record=()=>states.push(cells().slice(0,2).map(pos=>editor.state.doc.nodeAt(pos).attrs.colspan));
      merge(0);record();
      const pos=cells()[0]+2;
      editor.commands.setTextSelection(pos);
      editor.view.dispatch(editor.state.tr.insertText('Longer',pos,pos+1));
      editor.commands.splitCell();record();
      editor.commands.undo();record();
      editor.commands.redo();record();
      merge(0);record();
      editor.commands.splitCell();
      merge(1);record();
      return states;
    });
    assert.deepEqual(states,[[2,1],[1,1],[2,1],[1,1],[2,1],[1,2]]);
    await page.locator('[data-source-mode=source]').click();
    await page.evaluate(()=>{navigator.clipboard.writeText=async text=>{window.savedTable=text;};});
    await page.locator('.tex-actions button').nth(2).click();
    assert.equal(await page.evaluate(()=>window.savedTable),original.replace('A  & % keep\r\n  B & C',
      '\\multicolumn{1}{l}{Longer % keep\r\n  B} &  \\multicolumn{2}{c}{C}'));
  }finally{await page.close();}
};
