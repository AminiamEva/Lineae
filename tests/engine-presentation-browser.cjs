const assert=require('node:assert/strict');
const {verifyColumnLayout}=require('./xe-column-floats-browser.cjs');
const {openEngineReference}=require('./xe-reference-page.cjs');

const article=String.raw`\documentclass[a4paper,12pt]{article}
\usepackage{algorithm,algpseudocode,fancyvrb,alltt,biblatex,acronym,glossaries,listings,xcolor}
\DefineVerbatimEnvironment{samplecode}{Verbatim}{fontsize=\small}
\newglossaryentry{space}{name=space,description={a set with additional structure}}
\title{Verified article title}
\author{Ada Example}
\begin{document}
\maketitle
\section{Verified heading}
\begin{algorithm}
\caption{Algorithm title}
\begin{algorithmic}[1]
\State Mark the point
\end{algorithmic}
\end{algorithm}

\begin{refsection}
Text in the reference section.
\end{refsection}

\begin{samplecode}
    A % literal comment.
\end{samplecode}

\begin{alltt}
Literal \textbf{bold words}.
\end{alltt}

\begin{lstlisting}[language=Python]
def plain(): pass
\end{lstlisting}

\begin{lstlisting}[language=Python,keywordstyle=\color{red}]
def styled(): pass
\end{lstlisting}

\ac{CPU} works in a \gls{space}.

\begin{acronym}[CPU]
\acro{CPU}{central processing unit}
\end{acronym}

An adjacent paragraph.
\end{document}
`;
const beamer=String.raw`\documentclass[10pt,aspectratio=169]{beamer}
\begin{document}
\begin{frame}[plain]{A verified slide}
Slide body.
\end{frame}
\end{document}
`;

async function openSource(page,name,source){
  await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.locator('[data-source-mode=body]').click();
}

async function sourceText(page){
  await page.locator('[data-source-mode=source]').click();
  const text=(await page.locator('.cm-content .cm-line').allTextContents()).join('\n');
  await page.locator('[data-source-mode=body]').click();
  return text;
}

module.exports=async function verifyEnginePresentation(browser,url){
  for(const engine of ['xelatex','lualatex']){
    const page=await browser.newPage({viewport:{width:1600,height:1100},locale:'en-US'});
    try{
      await verifyColumnLayout(page,url,engine);
      const paper=page.locator('.document-page');
      const editable=paper.locator('.ProseMirror').first();
      await openSource(page,'packages.tex',article);
      const title=paper.locator('#document-meta .doc-title').filter({hasText:'Verified article title'});
      await title.waitFor({timeout:8000});
      // Both compiled PDFs use Latin Modern Roman 17 for the title and 12 for the body.
      assert.match(await title.evaluate(el=>getComputedStyle(el).fontFamily),/Latin Modern Roman 17/,engine+' title');
      const body=editable.getByText('An adjacent paragraph.',{exact:true});
      assert.match(await body.evaluate(el=>getComputedStyle(el).fontFamily),/Latin Modern Roman 12/,engine+' body');
      for(const [selector,text] of [
        ['blockquote[data-latex-environment="algorithm"]','Mark the point'],
        ['blockquote[data-latex-environment="refsection"]','Text in the reference section.'],
        ['pre[data-tex-literal]','A % literal comment.'],
        ['blockquote[data-alltt]','bold words'],
        ['p','central processing unit (CPU)'],
        ['p','works in a space'],
      ]){
        const visible=editable.locator(selector).filter({hasText:text}).first();
        await visible.waitFor({timeout:8000});
        const box=await visible.boundingBox();
        assert.ok(box&&box.width>0&&box.height>0,engine+' paints '+text);
      }
      await page.evaluate(()=>{document.documentElement.style.colorScheme='light';});
      for(const [text,color] of [['plain','rgb(0, 0, 255)'],['styled','rgb(255, 0, 0)']]){
        const keyword=editable.locator('pre').filter({hasText:text}).locator('.code-token').filter({hasText:/^def$/});
        await keyword.waitFor({timeout:8000});
        assert.equal(await keyword.evaluate(el=>getComputedStyle(el).color),color,engine+' renders '+text+' keywords');
      }
      assert.equal(await sourceText(page),article,engine+' preserves the full source');

      const adjacent=editable.getByText('An adjacent paragraph.',{exact:true});
      await adjacent.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' Edited.');
      await editable.getByText('An adjacent paragraph. Edited.',{exact:true}).waitFor();
      assert.equal(await sourceText(page),article.replace('An adjacent paragraph.','An adjacent paragraph. Edited.'),
        engine+' writes only the edited paragraph');
      await editable.getByText('An adjacent paragraph. Edited.',{exact:true}).click();
      await page.keyboard.press('ControlOrMeta+z');
      await adjacent.waitFor();
      assert.equal(await sourceText(page),article,engine+' restores the source on undo');
    }finally{await page.close();}

    const slide=await browser.newPage({viewport:{width:1600,height:1100},locale:'en-US'});
    try{
      await openEngineReference(slide,url,engine);
      await openSource(slide,'slide.tex',beamer);
      const paper=slide.locator('.document-page').first();
      const frame=paper.locator('.ProseMirror blockquote[data-latex-environment=frame]');
      await frame.getByText('Slide body.',{exact:true}).waitFor({timeout:8000});
      await slide.waitForFunction(()=>{
        const css=getComputedStyle(document.querySelector('.document-page'));
        return Math.abs(parseFloat(css.getPropertyValue('--page-width'))-16*96/2.54)<1;
      },null,{timeout:8000});
      const size=await paper.evaluate(el=>{
        const css=getComputedStyle(el);
        return ['width','height'].map(dimension=>parseFloat(css.getPropertyValue('--page-'+dimension)));
      });
      assert.ok(Math.abs(size[1]-9*96/2.54)<1,engine+' uses the authored 16:9 Beamer paper height');
      assert.equal(await sourceText(slide),beamer);
    }finally{await slide.close();}
  }
};
