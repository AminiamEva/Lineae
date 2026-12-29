// Mixed layout, edit and source round trip. Compare combined.tex in the native audit.
const assert=require('node:assert/strict');
const {createXeReferenceServer,openEngineReference}=require('./xe-reference-page.cjs');
const source=String.raw`\documentclass{article}
% \geometry{left=9mm}
\usepackage[margin=2cm]{geometry}
\usepackage{xcolor,amsmath,listings}
\newcommand{\unused}{\setlength{\mathindent}{0pt}}
\parskip=8pt \parindent=27pt
\begin{document}
\section{Combined}
\setcounter{enumi}{0}
\begin{enumerate}
\item First
\item Second\label{item:two}
\end{enumerate}

Sentinel Alpha \textbf{word \textmd{Normal} word}.

\begin{equation*}a=b\tag{AA}\label{eq:a}\end{equation*}

\begin{lstlisting}[language=Python,keywordstyle=\color{red},caption={Steps},captionpos=tb]
if True:
    pass
\end{lstlisting}

\begin{table}[h]
\centering
\begin{tabular}{*{2}{c}r}
\multicolumn{2}{|l|}{Pair} & Value\\
A & B & C\\
\end{tabular}
\caption{Result}\label{tab:result}
\end{table}

See \ref{item:two}, \ref{eq:a} and \ref{tab:result}.
\end{document}
`;
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await require('playwright')[process.env.BROWSER||'chromium'].launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({locale:'en-US',viewport:{width:1370,height:1200}});
      page.setDefaultTimeout(6500);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await openEngineReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/',engine);
      await page.locator('#file').setInputFiles({name:'combined.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      const root=page.locator('.ProseMirror').first();
      // The nested mark group is a protected preview. Edit the ordinary
      // reference paragraph, then verify every byte of the protected group.
      const control=root.locator('p').filter({hasText:'See '}).first();
      await control.waitFor();
      const check=async label=>{
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
        const result=await root.evaluate(el=>{
          const select=s=>Array.from(el.querySelectorAll(s));
          const bounds=e=>{const r=e.getBoundingClientRect();return [r.top,r.bottom];};
          const caption=el.querySelector('.table-caption-widget');
          const tail=select('p').find(p=>p.textContent.startsWith('See '));
          return {
            refs:select('.ref-node').map(e=>e.textContent),
            titles:Array.from(document.querySelectorAll('.page-literal-caption')).map(e=>e.textContent),
            rows:select('tr').length, caption:caption.dataset.captionPosition,
            boxes:[el.querySelector('table'),caption,tail].map(bounds)
          };
        });
        console.log(engine,label,JSON.stringify(result));
        assert.deepEqual(result.refs,['2','AA','1']);
        assert.deepEqual(result.titles,['Listing 1: Steps','Listing 1: Steps']);
        assert.equal(result.rows,2);
        assert.equal(result.caption,'below');
        const [table,caption,tail]=result.boxes;
        assert.ok(caption[0]>=table[1]-1 && tail[0]>=caption[1]-1,'table, caption, prose in source order without overlap');
      };
      await check('import');
      await control.evaluate(p=>{
        const e=p.closest('.ProseMirror').editor;
        e.view.focus();
        e.commands.setTextSelection(e.view.posAtDOM(p,p.childNodes.length));
      });
      await page.keyboard.insertText(' Checked.');
      assert.match(await control.innerText(),/Checked\./);
      await check('type');
      await root.evaluate(e=>e.editor.commands.undo());
      assert.doesNotMatch(await control.innerText(),/Checked\./);
      await check('undo');
      await root.evaluate(e=>e.editor.commands.redo());
      await check('redo');
      await page.locator('[data-source-mode=source]').click();
      const edited=await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString());
      assert.equal(edited,source.replace('result}.','result}. Checked.'));
      await page.close();
      assert.deepEqual(errors,[]);
    }
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
