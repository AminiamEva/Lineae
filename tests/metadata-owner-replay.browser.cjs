const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
const source=String.raw`\documentclass{article}
\usepackage{amsmath}
\title{A \textit{B $x$} C% keep
D}
\author{Al\quad{}B \emph{Cat} D}
\date{A $x$ B}
\begin{document}
\maketitle
\section[]{Long}\label{first}

\section% gap
[Short]% title
{A% inside
B \emph{C} D}\label{next}

\section{A~B}% first
\label % second
{key}

Neighbor.
\end{document}`;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1040}});
    page.setDefaultTimeout(5000);
    const url='http://127.0.0.1:'+server.address().port;
    await openXeReference(page,url);
    const open=async(text,name)=>{
      await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
      await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror h1').length===3);
    };
    const read=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    await open(source,'metadata.tex');
    for(const key of ['title','author']){
      const field=page.locator('#document-meta .doc-'+key);
      await field.click({position:{x:1,y:1}});
      await field.evaluate(e=>e.editor.commands.focus('end'));
      await page.waitForFunction(e=>document.activeElement===e,await field.elementHandle());
      await page.keyboard.type('Q');
      await field.press('Control+Shift+j');
    }
    const input=page.locator('.editor-dialog input');
    await page.locator('#document-meta .doc-date').click();
    assert.equal(await input.inputValue(),'A $x$ B');
    await input.fill('A $x$ BQ');
    await input.press('Enter');
    let expected=source.replace('D}\n\\author','DQ}\n\\author').replace('D}\n\\date','DQ}\n\\date').replace('B}\n\\begin{document}','BQ}\n\\begin{document}');
    assert.equal(await read(),expected);
    const command=async(i,name,current,value)=>{
      await page.locator('.ProseMirror h1').nth(i).click();
      await page.locator('[data-source-action="'+name+'"]').last().evaluate(el=>el.click());
      assert.equal(await input.inputValue(),current);
      if(value!==undefined)await input.fill(value);
      await input.press('Enter');
      await input.waitFor({state:'hidden'});
    };
    await command(0,'short','');
    assert.equal(await read(),expected);
    await command(1,'short','Short','A] 100%');
    expected=expected.replace('[Short]','[{A] 100\\%}]');
    assert.equal(await read(),expected);
    await command(2,'label','key','');
    expected=expected.replace('\\label % second\n{key}','% second');
    assert.equal(await read(),expected);
    await open(expected,'reopen.tex');
    const neighbor=page.locator('.ProseMirror p').filter({hasText:'Neighbor.'});
    await neighbor.click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.type('Q');
    assert.equal(await read(),expected.replace('Neighbor.','Neighbor.Q'));
    console.log('Metadata and heading ownership passed');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
