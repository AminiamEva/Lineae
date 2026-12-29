import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source,sample} from '../apps/web/folio/sample.mjs';

const mixed=String.raw`\documentclass[a4paper]{article}
\usepackage{amsmath,graphicx,xcolor}
\usepackage[fontset=fandol]{ctex}
\usepackage[margin=22mm]{geometry}
\begin{document}
\section{实验结果}
\begin{enumerate}
\item 实验环境和波动关系 $x^2 + y^2$
\begin{itemize}
\item 嵌套项目 $\frac{1}{2}$ 及其解析形式，字符串 official affix.
\end{itemize}
\item \textbf{结论} 与 \textcolor{red}{控制} 变量。
\end{enumerate}
\[
f(t)=\frac{1}{2}+\sqrt{\frac{\sqrt[\frac13]{\frac15}}{2}}
\]
\includegraphics[width=0.46\linewidth]{modes.png}

\begin{tabular}{|l|c|}
\hline
信号 & 频率 \\
\hline
A & 110 \\
\hline
\end{tabular}

分析结果。{ \Large Extra Large 音调 } is neat.

\noindent\hfill End of line.
\end{document}
`;
const columns=String.raw`\documentclass[a4paper,twocolumn,landscape]{article}
\usepackage[margin=1cm]{geometry}
\usepackage{xcolor}
\begin{document}
Left paragraph laid out on the left side.

Second paragraph.
\newpage
Right paragraph laid out on the right side.

Second paragraph.

\begin{enumerate}
\item Numbered item one.
\item Numbered item two.
\end{enumerate}
\end{document}
`;
const styled=String.raw`\documentclass{article}
\usepackage[normalem]{ulem}
\usepackage{xcolor}
\begin{document}
Before\quad After\qquad Test\hspace{13pt}More

Here is a \sout{test} here.

This is a \colorbox{yellow}{word} here.

Left\quad
\end{document}`;
const fixtures={wave:source,mixed,columns,styled};
const {page,close}=await launchFolio({inspect:true,headless:true,trust:r=>Object.values(fixtures).includes(r.source)});
const ready=()=>page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
  folio.layout.revision===folio.model.revision&&!document.querySelector('#pdf').disabled,null,{timeout:45000});
try{
  await ready();
  await page.evaluate('const source="";window.makeSample='+sample.toString());
  for(const [name,text] of Object.entries(fixtures)){
    if(name!=='wave')await page.evaluate(async text=>{
      folio.open({...await window.makeSample(),name:'paper.tex',source:text});
    },text);
    await page.evaluate(()=>{folio.action('paper');folio.action('marks',false);});
    await ready();
    const result=await page.evaluate(()=>{
      const {layout}=folio,v=layout.views[0];
      // Record the transform actually used to paint each outline, including
      // backing-store rounding, then project it back to page coordinates.
      folio.action('zoom',100);
      const sets=new WeakMap(),ap=CanvasRenderingContext2D.prototype,original=ap.fill;
      ap.fill=function(p,...rest){
        if(p instanceof Path2D){
          const points=sets.get(this.canvas)??[];
          const {e,f}=this.getTransform();
          points.push([e,f]);sets.set(this.canvas,points);
        }
        return original.call(this,p,...rest);
      };
      try{folio.action('zoom',173);}finally{ap.fill=original;}
      const canvas=document.querySelector('#sheets canvas'),b=canvas.native.bitmap;
      const points=sets.get(b)??[];
      const glyphs=[...(v.dl.other??[]),...v.dl.lines.flatMap(l=>l.items)].filter(i=>i[0]==='g');
      const delta=points.map(([x,y],i)=>Math.max(
        Math.abs(x*v.width/b.width-glyphs[i][4]*v.width/v.dl.page_width),
        Math.abs(y*v.height/b.height-glyphs[i][5]*v.height/v.dl.page_height)));
      // Paragraph decorations must stay in their own column, even if both
      // columns have the same baseline.
      const strokes=[],stroke=ap.stroke;
      ap.stroke=function(p,...rest){
        if(this.canvas===canvas&&p instanceof Path2D)strokes.push(p);
        return stroke.apply(this,arguments);
      };
      try{folio.action('marks',true);}finally{ap.stroke=stroke;}
      const ctx=canvas.getContext('2d');
      const crossed=strokes.some(p=>layout.lines.some(l=>
        ctx.isPointInStroke(p,v.width/2,l.base-.25*layout.fontSize*v.scale)));
      return {points:points.length,count:glyphs.length,error:Math.max(...delta),crossed,strokes:strokes.length};
    });
    console.log(name,result);
    assert.ok(result.count>0);
    assert.equal(result.points,result.count);
    assert.ok(result.error<.0001,'Canvas displaced a TeX glyph by '+result.error+' px');
    if(name==='columns'){
      assert.ok(result.strokes>=2);
      assert.equal(result.crossed,false,'an indent stroke crosses the column gutter');
    }
  }
  const glue=await page.evaluate(()=>folio.layout.lines.flatMap(l=>l.cells).filter(c=>c.glue)
    .map(c=>folio.model.source.slice(c.from,c.to).trim()));
  const cdp=await page.context().newCDPSession(page);
  for(const [needle,color] of [['test}','#202222'],['word}','#ffff00']]){
    await page.evaluate(at=>{
      folio.select({anchor:at,head:at});
      const ctx=document.querySelector('#sheets canvas').getContext('2d');
      const original=ctx.fillRect;
      window.rects=[];
      ctx.fillRect=function(...args){
        window.rects.push([this.fillStyle,...args]);
        return original.apply(this,args);
      };
      window.stopRecording=()=>{ctx.fillRect=original;};
    },styled.indexOf(needle)+2);
    await page.keyboard.insertText('A');
    const fills=await page.evaluate(()=>window.rects.splice(0));
    await cdp.send('Input.imeSetComposition',{text:'b',selectionStart:1,selectionEnd:1});
    const preedit=await page.evaluate(()=>{window.stopRecording();return window.rects;});
    assert.ok(fills.some(r=>r[0]===color),'lost decoration while typing in '+needle);
    assert.equal(preedit.filter(r=>r[0]==='#51634a').length,1,'underline only the current candidate');
    await cdp.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
    await page.keyboard.press('Control+z');
    await ready();
    assert.equal(await page.evaluate(()=>folio.model.source),styled);
  }
  assert.deepEqual(glue,['\\quad','\\qquad','\\hspace{13pt}','\\quad']);
}finally{await close();}
