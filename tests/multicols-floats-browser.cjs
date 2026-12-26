const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

const source=String.raw`\documentclass[a4paper,twoside,10.5pt]{article}
\usepackage{ctex,multicol,float,graphicx,booktabs,hyperref}
\makeatletter
\def\section{\@startsection{section}{1}{\z@}
  {-0.3em}{0.3em}{\normalfont\bfseries\fontsize{12pt}{24pt}\selectfont}}
\def\subsection{\@startsection{subsection}{2}{\z@}
  {\dimexpr 3pt}{\dimexpr 3pt}{\normalfont\bfseries\fontsize{10.5pt}{15pt}\selectfont}}
\def\subsubsection{\@startsection{subsubsection}{3}{\z@}
  {-0.2em}{0.1em}{\normalfont\kaishu\fontsize{10.5pt}{12.6pt}\selectfont}}
\renewcommand{\fnum@figure}{\fontsize{9pt}{10.8pt}\selectfont Fig.\thefigure}
\renewcommand{\fnum@table}{\fontsize{9pt}{10.8pt}\selectfont Tab.\thetable}
\makeatother
\Urlmuskip=0mu plus 1mu\relax
\def\UrlBreaks{\do/\do.\do_\do-\do=\do?\do\&}
\begin{document}
\begin{multicols}{2}
  \section{Results}
  Sample text.

  \begin{figure}[H]
  \centering
  \small
  \includegraphics[width=1.0\linewidth]{curve.png}
  \caption{\small Curve}
  \end{figure}

  \subsection{Values}
  \begin{table}[H]
  \centering
  \small
  \setlength{\tabcolsep}{4pt}
  \caption{\small Values}
  \begin{tabular}{cc}
  \toprule
  A & B \\
  \midrule
  1 & 2 \\
  \bottomrule
  \end{tabular}
  \end{table}

  \subsubsection{Notes}
  See \url{https://example.org/data-set}.

  \begin{unrecognized}
  \unchanged{opaque}
  \end{unrecognized}

  Final text.

\vspace{1em}{\normalfont\bfseries\fontsize{12pt}{24pt}\selectfont \noindent References\par}
\vspace{2pt}{\fontsize{9pt}{18pt}\selectfont\parindent0pt
[1] Source.\par
[2] \url{https://example.org/data-set}.\par}
\end{multicols}
\end{document}`;

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1450,height:1050}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const bundle=page.waitForResponse(r=>new URL(r.url()).pathname==='/editor.mjs');
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    assert.ok((await (await bundle).body()).equals(readFileSync('apps/web/editor.mjs')));
    const load=text=>page.locator('input[type=file]').first().setInputFiles({
      name:'columns.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
    await load(source);
    const columns=page.locator('.ProseMirror [data-multicol]');
    await columns.locator('table').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const pt=96/72.27;
    const checkSize=async(selector,size,baseline)=>{
      const style=await columns.locator(selector).first().evaluate(el=>{
        const s=getComputedStyle(el);
        return [parseFloat(s.fontSize),parseFloat(s.lineHeight)];
      });
      assert.ok(Math.abs(style[0]-size*pt)<.02,selector+' size '+style);
      assert.ok(Math.abs(style[1]-baseline*pt)<.02,selector+' baseline '+style);
    };
    await checkSize('h1',12,24);
    await checkSize('h2',10.5,15);
    await checkSize('h3',10.5,12.6);
    assert.equal(await columns.locator('h3').getAttribute('data-heading-cjk-face'),'kai');
    await checkSize('.document-caption-label',9,10.8);
    await checkSize('.table-caption-label',9,10.8);
    assert.equal(await columns.locator('.document-caption-label').getAttribute('data-caption-name'),'Fig.');
    assert.ok(await columns.locator('.document-image').isVisible());
    assert.ok(await columns.locator('pre[data-raw]').isVisible());
    assert.ok(await columns.locator('.ref-node wbr').count()>=4);
    const refs='[data-latex-environment="sized-paragraphs"]';
    await checkSize(refs+' p',12,24);
    await checkSize(refs+' + '+refs+' p',9,18);
    assert.ok(await columns.locator(refs+' .ref-node wbr').count()>=4);
    await columns.locator(refs+' p').nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Revised.');
    const para=columns.locator(':scope > p').first();
    await para.click();
    await page.keyboard.press('Home');
    await page.keyboard.type('Added ');
    await page.locator('[data-source-mode=source]').click();
    const result=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.equal(result,source.replace('Sample text.','Added Sample text.').replace('[1] Source.','[1] Source. Revised.'));
    await page.locator('[data-source-mode=body]').click();
    await load(result);
    await columns.getByText('Added Sample text.').waitFor();
    assert.equal(await columns.locator('table').count(),1);
    const long=String.raw`\documentclass{article}
\usepackage{multicol,fancyhdr}
\pagestyle{fancy}
\fancyhf{}
\fancyhead[R]{\thepage}
\begin{document}
\thispagestyle{empty}
\begin{multicols}{2}
`+'Column text. '.repeat(1500)+String.raw`
\end{multicols}
\end{document}`;
    await load(long);
    await page.waitForFunction(()=>document.querySelector('.document-sheet[data-physical-page="2"] .document-page-header')?.textContent.trim()==='2');
    assert.equal(await page.locator('.document-sheet[data-physical-page="1"] .document-page-header').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS mixed columns, scoped styles, edit and reimport');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
