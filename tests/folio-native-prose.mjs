// Fixed, trusted article. Exercise real paragraph packets and final shipout.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol]{ctex}
\usepackage{amsmath,amsthm}
\newtheorem{definition}{定义}[section]
\begin{document}
\begin{abstract}
这是摘要正文，有一段普通文字。
\end{abstract}

\section{示例}
\begin{definition}[示例标题]\label{def:sample}
给出定义正文，设 $x$ 为任意实数。
\begin{equation}\label{eq:sum}
x+1=2
\end{equation}
这里继续给出文字说明。
\[a\longrightarrow b\]
其中
\begin{align}
a&=b, & c&=\begin{pmatrix}x\\y\end{pmatrix}.
\end{align}
因此
\begin{align*}
x&=a, & y&=b,\\
z&=c, & w&=d.
\end{align*}
最后得到结论。
\end{definition}

\begin{proof}
证明正文含有普通文字和 $x$。
\end{proof}
\end{document}`;
const {page,close}=await launchFolio({headless:true,inspect:true,
  trust:({source:s})=>s===source||s===sample});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'main.tex',source,assets:new Map()}),source);
  const ready=s=>page.waitForFunction(value=>folio.layout.phase==='converged'&&
    folio.layout.source===value&&folio.layout.revision===folio.model.revision,s,{timeout:90000});
  await ready(source);
  const field=page.locator('math-field[data-lineae-editing]');
  for(const target of ['\\begin{equation}','\\[','\\begin{align}','\\begin{align*}']){
    const xy=await page.evaluate(target=>{
      const pos=folio.model.source.indexOf(target);
      const c=folio.layout.objects.find(c=>c.atom.from===pos);
      if(!c)return;
      document.querySelector('#paper').scrollTop=c.y*folio.scale-230;
      const rect=document.querySelector('#stack').getBoundingClientRect();
      return [rect.x+(c.x+c.width*.25)*folio.scale,rect.y+(c.y+c.height/2)*folio.scale];
    },target);
    assert.ok(xy,target);
    await page.mouse.click(...xy);
    await field.waitFor({timeout:5000});
    assert.doesNotMatch(await field.evaluate(f=>f.value),/\\label|eq:sum/);
    await page.keyboard.type('q');
    await page.keyboard.press('Control+Shift+j');
    const edited=await page.evaluate(()=>folio.model.source);
    assert.ok(edited.includes('\\label{eq:sum}'));
    assert.equal(edited.length,source.length+1,target+' '+edited);
    const pos=edited.split('').findIndex((c,i)=>c!==source[i]);
    assert.equal(edited[pos],'q');
    assert.equal(edited.slice(0,pos)+edited.slice(pos+1),source);
    await ready(edited);
    await page.keyboard.press('Control+z');
    await ready(source);
  }
  let expected=source;
  for(const needle of ['摘要正文','示例','定义正文','文字说明','证明正文']){
    const pos=expected.indexOf(needle);
    const point=await page.evaluate(pos=>{
      const line=folio.layout.lines.find(l=>l.cells.some(c=>c.from===pos));
      if(!line)return;
      const c=line.cells.find(c=>c.from===pos);
      document.querySelector('#paper').scrollTop=c.y*folio.scale-230;
      const rect=document.querySelector('#stack').getBoundingClientRect();
      return [rect.x+(c.x+1)*folio.scale,rect.y+(c.y+c.height/2)*folio.scale];
    },pos);
    assert.ok(point,needle);
    await page.mouse.click(...point);
    assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
    await page.keyboard.insertText('新的');
    expected=expected.slice(0,pos)+'新的'+expected.slice(pos);
    assert.equal(await page.evaluate(()=>folio.model.source),expected);
    assert.ok(await page.evaluate(()=>!!folio.layout.paragraph&&!document.querySelector('.rendering-sheet')));
    await ready(expected);
  }
  assert.deepEqual(errors,[]);
}finally{await close()}
