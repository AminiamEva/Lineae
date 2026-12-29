const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const server=createXeReferenceServer();
const source=String.raw`\documentclass{article}
\usepackage[intlimits]{amsmath}
\usepackage{amsthm,aliascnt}
\newtheorem{thm}{Theorem}[section]
\newaliascnt{lem}{thm}
\newtheorem{lem}[lem]{Lemma}
\aliascntresetthe{lem}
\renewcommand{\theequation}{{\thesection}{}.\Roman{equation}}
\begin{document}
\section{One}
\begin{thm}Statement\end{thm}
\begin{lem}\label{lemma}Claim\end{lem}

\[a=b\tag{AB}\label{bracket}\]
\begin{equation}\begin{split}a&=b\label{inner}\\c&=d\end{split}\end{equation}
\begin{multline}a=b\\c=d\label{multi}\end{multline}
\[\int\displaylimits_0^1 x+\int_2^3 f\]
\begin{align*}a&=b\tag{CD}\label{star}\\c&=d\end{align*}
See \ref{bracket}, \ref{inner}, \ref{multi}, \ref{star}, \ref{lemma}.
\end{document}`;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1020}});
    page.setDefaultTimeout(6000);
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    for(const left of [false,true]){
      const input=left?source.replace('{article}','[leqno]{article}'):source;
      await page.locator('#file').setInputFiles({name:'owner'+left+'.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
      await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror .math-display math-field').length===5);
      const fields=page.locator('.ProseMirror .math-display math-field');
      const metrics=await fields.evaluateAll(async ([bracket,split,multi,integrals])=>{
        await document.fonts.ready;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const center=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2;};
        const pos=(field,text)=>center([...field.shadowRoot.querySelectorAll('.ML__latex span')]
          .find(n=>!n.childElementCount&&n.textContent===text));
        const tag=field=>center(field.parentElement.querySelector('.math-equation-numbers>span'));
        return {a:pos(multi,'a'),c:pos(multi,'c'),tag:tag(multi),split:tag(split)-(pos(split,'a')+pos(split,'c'))/2,
          integral:pos(integrals,'0')-pos(integrals,'2'),projection:bracket.value+split.value,
          refs:[...document.querySelectorAll('.ProseMirror .ref-node')].map(n=>n.textContent)};
      });
      console.log(left,metrics);
      assert.deepEqual(metrics.refs,['AB','1.I','1.II','CD','1.2']);
      assert.doesNotMatch(metrics.projection,/\\(?:tag|label)/);
      assert.ok(Math.abs(metrics.tag-(left?metrics.a:metrics.c))<4);
      assert.ok(Math.abs(metrics.split)<4&&Math.abs(metrics.integral)<1);
      await revealToolbar(page);
      await page.locator('[data-group=math]').click();
      const focus=async field=>{
        await page.locator('.ProseMirror p').filter({hasText:'See'}).click();
        await field.click();
        await field.evaluate(el=>el.shadowRoot.querySelector('[part~="keyboard-sink"]').focus());
        await page.waitForFunction(field=>document.activeElement===field&&!field._mathfield.focusBlurInProgress,await field.elementHandle());
      };
      await focus(fields.nth(1));
      await page.locator('[data-source-action="equation label"]').evaluate(el=>el.click());
      const dialog=page.locator('.editor-dialog');
      await dialog.waitFor();
      assert.equal(await dialog.locator('input').inputValue(),'inner');
      await dialog.locator('input').fill('new');
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({state:'hidden'});
      await focus(fields.last());
      await fields.last().evaluate(f=>{f.position=f.lastOffset;});
      await page.keyboard.type('g');
      await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror .math-display')].at(-1).dataset.latex.includes('dg'));
      // End can place the glyph after the aligned atom. Keep its live caret
      // path through the source update so Backspace deletes that exact glyph.
      await page.keyboard.press('Backspace');
      await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror .math-display')].at(-1).dataset.latex.endsWith('=d\\end{align*}'));
      assert.equal(await fields.last().evaluate(f=>f.closest('.math-display').dataset.latex),
        input.match(/\\begin\{align\*\}.*?\\end\{align\*\}/)[0]);
      await page.keyboard.type('g');
      await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror .math-display')].at(-1).dataset.latex.includes('dg'));
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString()),
        input.replace('label{inner}','label{new}').replace('=d\\end{align*}','=dg\\end{align*}'));
      await page.locator('[data-source-mode=body]').click();
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
