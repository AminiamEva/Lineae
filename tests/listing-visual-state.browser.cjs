const assert=require('node:assert/strict');
const {openEngineReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const tex=String.raw;
const source=tex`\documentclass{article}
\usepackage{xcolor,listings,fancyvrb}
\begin{document}
\begin{lstlisting}[language=Python,basicstyle=\ttfamily,keywordstyle=\rmfamily\bfseries\color{red},caption={Example},captionpos=tb,linewidth=125pt]
if True:
    pass
\end{lstlisting}

\begin{lstlisting}[caption={Hidden},captionpos={},mathescape=true]
one $x^2$ two
\end{lstlisting}

\begin{lstlisting}[caption={Example},captionpos=b,escapeinside={(*@}{@*)}]
v = 2 (*@\textbf{two}@*) end
\end{lstlisting}

\begin{Verbatim}[numbers=left,numberblanklines=false,firstnumber=32]
one

two

three
\end{Verbatim}
\end{document}`;

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await require('playwright')[process.env.BROWSER||'chromium'].launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({locale:'en-US',viewport:{width:1400,height:1200}});
      page.setDefaultTimeout(5500);
      await openEngineReference(page,'http://127.0.0.1:'+server.address().port+'/',engine);
      await page.locator('#file').setInputFiles({name:'Listings.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      const root=page.locator('.ProseMirror').first();
      await page.locator('.page-literal-caption').first().waitFor();
      const settle=()=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
      await settle();
      const caps=await page.locator('.page-literal-caption').evaluateAll(nodes=>nodes.map(el=>{
        const rect=el.getBoundingClientRect();
        return {title:el.textContent,center:rect.left+rect.width/2,y:rect.top};
      }));
      assert.deepEqual(caps.map(c=>c.title),['Listing 1: Example','Listing 1: Example','Listing 3: Example']);
      assert.ok(caps[0].y<caps[1].y&&Math.abs(caps[0].center-caps[2].center)<2);
      assert.deepEqual(await page.locator('.page-literal-line-number').allTextContents(),['32','33','34']);
      const keyword=root.locator('.code-token-keyword').first();
      assert.match(await keyword.evaluate(el=>getComputedStyle(el).fontFamily),/Roman/);
      assert.match(await root.locator('pre').first().evaluate(el=>getComputedStyle(el).fontFamily),/Mono/);
      const math=root.locator('.tex-listing-escape-math');
      assert.ok(await math.evaluate(el=>{
        const x=el.querySelector('mi'),power=el.querySelector('mn');
        return x.namespaceURI==='http://www.w3.org/1998/Math/MathML'&&
          power.getBoundingClientRect().top<x.getBoundingClientRect().top&&
          parseFloat(getComputedStyle(power).fontSize)<parseFloat(getComputedStyle(x).fontSize);
      }));
      const replace=async(find,text)=>{
        await root.evaluate((root,[find,text])=>{
          const {state,view}=root.editor;
          state.doc.descendants((node,pos)=>{
            if(node.type.name!=='codeBlock'||!node.textContent.includes(find))return;
            const start=pos+1+node.textContent.indexOf(find);
            view.dispatch(state.tr.insertText(text,start,start+find.length));
          });
          view.focus();
        },[find,text]);
        await settle();
      };
      await replace('if True','value = 345\nif True');
      const keywords=()=>root.locator('.code-token-keyword').allTextContents();
      assert.deepEqual(await keywords(),['if','pass']);
      await page.keyboard.press('ControlOrMeta+z');
      await settle();
      assert.ok(!(await root.innerText()).includes('345'));
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await settle();
      assert.ok((await root.innerText()).includes('345'));
      assert.deepEqual(await keywords(),['if','pass']);
      await replace('x^2','x^5');
      await replace('two}@','new}@');
      const rendered=()=>root.locator('.tex-listing-escape-rendered').allTextContents();
      assert.deepEqual(await rendered(),['x5','new']);
      await page.keyboard.press('ControlOrMeta+z');
      await settle();
      assert.deepEqual(await rendered(),['x5','two']);
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await settle();
      assert.deepEqual(await rendered(),['x5','new']);
      await page.locator('[data-source-mode=source]').click();
      const actual=await page.locator('.tex-code .cm-content').evaluate(e=>e.cmView.view.state.doc.toString());
      assert.equal(actual.trimEnd(),source.replace('if True','value = 345\nif True').replace('x^2','x^5').replace('two}@','new}@'));
      await page.close();
      console.log('PASS',engine);
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
