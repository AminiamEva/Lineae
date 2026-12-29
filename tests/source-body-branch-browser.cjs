const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const assert=require('node:assert/strict');

const input='\\documentclass{article}\n\\newcommand{\\demo}{Keep} % OK\n\\begin{document}\nAlpha\n\nBeta\n\\end{document}\n';
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await(process.env.WK?webkit:chromium).launch();
  try{
    const p=await browser.newPage({viewport:{width:1480,height:1060}});
    p.setDefaultTimeout(5000);
    await p.goto(process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/',{waitUntil:'networkidle'});
    const root=p.locator('.ProseMirror').first(),cm=p.locator('.tex-code .cm-content').first(),k=p.keyboard;
    const mode=async m=>p.locator('[data-source-mode='+m+']').click();
    const load=async name=>{
      await p.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
      await root.getByText('Alpha',{exact:false}).first().waitFor();
    };
    const add=async c=>{
      await root.evaluate(el=>{
        const e=el.editor;
        e.view.focus();
        e.commands.setTextSelection(e.state.doc.firstChild.nodeSize-1);
      });
      await k.insertText(c);
    };
    const editSource=async c=>{
      await mode('source');
      await cm.evaluate(el=>{
        const v=el.cmView.view;
        v.focus();
        v.dispatch({selection:{anchor:v.state.doc.toString().indexOf('Beta')+4}});
      });
      await k.insertText(c);
    };
    const commit=async c=>{await editSource(c);await mode('body');};
    const history=async forward=>{
      await k.press('ControlOrMeta+'+(forward?'Shift+z':'z'));
      await p.waitForFunction(()=>document.activeElement?.matches('main .ProseMirror'));
    };
    const verify=async(a,b)=>{
      const expected=input.replace('Alpha','Alpha'+a).replace('Beta','Beta'+b);
      await mode('source');
      assert.equal(await cm.evaluate(el=>el.cmView.view.state.doc.toString()),expected);
      await mode('body');
    };
    await load('AC01');
    await commit('A');await history(false);await add('B');await history(false);await history(true);
    await verify('B','');
    await load('AC02');
    await commit('A');await add('C');
    // The second edit must form a distinct ProseMirror undo event.
    await p.waitForTimeout(650);await k.press('Backspace');
    await history(false);await verify('C','A');
    await history(false);await verify('','A');
    await history(false);await verify('','');
    await history(true);await history(true);await verify('C','A');
    await history(true);await verify('','A');
    await load('AC03');
    await add('A');await commit('B');await add('C');await history(false);
    await commit('D');await history(true);await verify('A','DB');
    await history(false);await history(false);await history(false);await verify('','');
    await history(true);await history(true);await history(true);await history(true);
    await verify('A','DB');
    await load('AC04');
    await commit('A');await history(false);await editSource('B');await revealToolbar(p);
    const undo=p.locator('button[data-source-action="↶"]:visible');
    const redo=p.locator('button[data-source-action="↷"]:visible');
    assert.ok(await undo.isEnabled()&&await redo.isDisabled());
    await undo.click();
    assert.ok(await redo.isEnabled());
    await redo.click();
    assert.ok(await redo.isDisabled());
    await mode('body');await verify('','B');
    console.log('PASS AC01–04');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
