// Run after npm run build and npm start. Pass the server URL as the first argument.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {expect}=require('playwright/test');
const listing='#include<iostream>\n\nusing namespace std;';
const source=String.raw`\documentclass{article}
\usepackage{listings}
\title{Vertin}
\author{www}
\date{}
\begin{document}
\maketitle

\[ \]

\begin{tabular}{|l|l|l|}
\hline
 & & \\
\hline
 & & \\
\hline
\end{tabular}

\begin{lstlisting}[language=C++]
${listing}
\end{lstlisting}
\end{document}
`;

async function checkInput(el){
  await el.focus();
  assert.deepEqual(await el.evaluate(n=>[n.getAttribute('autocapitalize'),n.getAttribute('autocorrect'),n.spellcheck]),
    ['off','off',false]);
}

async function checkFraction(page,field){
  await field.focus();
  await page.keyboard.press('Backslash');
  await page.keyboard.type('f');
  await checkInput(page.locator('.command-menu input'));
  await expect(page.locator('.command-menu [aria-selected=true]')).toHaveText('\\frac');
  await page.keyboard.press('Enter');
  await expect(field.locator('.ML__mfrac .ML__cmr')).toHaveCount(2);
  await field.evaluate(f=>{
    const e=f.closest('.ProseMirror').editor;
    e.state.doc.descendants((node,pos)=>{if(node.type.name==='mathBlock')e.commands.setNodeSelection(pos);});
  });
  // Check painted ink, including the part of the placeholder outside its font box.
  const b=await field.boundingBox();
  const png=await page.screenshot({clip:{x:b.x-12,y:b.y-10,width:b.width+24,height:b.height+20}});
  const contained=await page.evaluate(async url=>{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const data=ctx.getImageData(0,0,image.width,image.height).data;
    let ink=0;
    for(let row=0;row<data.length;row+=image.width*4){
      for(let i=row;i<row+image.width*4;i+=4){
        if(data[i]>100)continue;
        if(data[row+1]<=data[row])return false;
        ink++;
      }
    }
    return ink>0;
  },'data:image/png;base64,'+png.toString('base64'));
  assert.ok(contained,'both fraction slots must be inside the green selection');
}

async function checkListing(page){
  const code=page.locator('pre code').first();
  await code.locator('.code-token').first().waitFor();
  const box=await code.boundingBox();
  await page.mouse.click(box.x+100,box.y+box.height/2);
  const read=()=>code.evaluate(el=>el.closest('.ProseMirror').editor.state.selection.$head.parentOffset);
  assert.equal(await read(),listing.indexOf('\n')+1);
  await page.keyboard.type('#');
  assert.equal(await code.textContent(),listing.replace('\n\n','\n#\n'));
  assert.equal(await read(),listing.indexOf('\n')+2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(()=>code.textContent()).toBe(listing);
}

async function checkTable(page){
  await page.locator('td p').nth(1).evaluate(p=>{
    const e=p.closest('.ProseMirror').editor;
    e.commands.setTextSelection(e.view.posAtDOM(p,0));e.view.focus();
  });
  await page.locator('[data-group=math]').click();
  for(let i=0;i<3;i++)await page.locator('[data-shortcut="math.indexedRoot"]').click();
  const root=page.locator('td math-field');
  await expect(root.locator('.ML__sqrt-line')).toHaveCount(3);
  await expect.poll(()=>root.evaluate(f=>{
    const cell=f.closest('td').getBoundingClientRect();
    const grip=f.parentElement.querySelector('.math-drag-handle').getBoundingClientRect();
    return grip.left>=cell.left && [...f.shadowRoot.querySelectorAll('.ML__sqrt-line,.ML__cmr')].every(n=>{
      const b=n.getBoundingClientRect();return b.top>cell.top && b.bottom<cell.bottom;
    });
  })).toBe(true);
  await page.locator('[data-source-mode=source]').click();
  const tex=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  assert.ok(tex.includes(String.raw`\sqrt[{\sqrt[{\sqrt[]{}}]{}}]{}`),tex);
}

(async()=>{
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1400,height:1000},locale:'en-US',colorScheme:'light'});
    await page.route('**/index.html',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:(await response.text()).replace('engine="auto"','engine="lualatex"')});
    });
    await page.goto(new URL('/index.html',process.argv[2]||'http://127.0.0.1:8000').href,{waitUntil:'networkidle'});
    await page.locator('#file').setInputFiles({name:'editing.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const field=page.locator('.math-display math-field');
    await field.waitFor();
    // Enable the desktop Lua document click handler without starting a native host.
    await page.locator('#editor .ProseMirror').evaluate(el=>el.setAttribute('data-lua-document',''));
    for(const sel of ['.doc-title','.doc-author','#editor .ProseMirror'])await checkInput(page.locator(sel));
    await checkListing(page);
    await page.locator('#document-zoom').evaluate(el=>{el.value='128';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await checkFraction(page,field);
    await checkTable(page);
    console.log('PASS input settings, blank code line, fraction selection and nested table roots');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
