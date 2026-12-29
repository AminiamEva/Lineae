import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

// The initial draft and the final CJK layout have different line breaks.
const text='多次测量采用相同的初始条件。排除仪器预热期间的数据后，再比较不同校准曲线的稳定性。';
const paragraphs=Array.from({length:21},(_,i)=>'第'+(i+1)+'组记录。'+text.slice(0,10)+'$x+'+(i+1)+'$'+text.slice(10)+text);
const fixture=String.raw`\documentclass[a4paper]{article}
\usepackage[margin=2.2cm]{geometry}
\usepackage[fontset=fandol]{ctex}
\begin{document}
\begin{enumerate}
\item 研究目的
\item 研究结果
\end{enumerate}

${paragraphs.join('\n\n')}
\end{document}
`;
// A full draft page disappears when TeX repaginates this longer manuscript.
const samples=['在采样前，我们按照观测顺序标注每一组数据。相邻观测的差值可以帮助定位离群点。',
  '把横轴设为时间，纵轴设为位移。红色曲线表示实测值，蓝色曲线给出拟合结果。',
  '第二次测量在相同室温下进行。记录起始读数后，先调整传感器的位置，再逐次提高采样频率。',
  '为了比较不同位置的测量误差，我们将序列拆分为等长区间，并逐段计算平均值和标准差。',
  '对于每个观测点，先记录原始读数，再减去基准值。若差值接近零，则保留三位有效数字。',
  '在图中标出峰值与谷值后，可以发现相邻两次读数的变化趋势一致，但幅度仍然存在差异。',
  '多次测量采用相同的初始条件。排除仪器预热期间的数据后，再比较不同校准曲线的稳定性。'];
const longBody=Array.from({length:80},(_,i)=>{
  const prose='第'+(i+1)+'组记录。'+samples[i%7]+samples[(3*i+2)%7];
  const math=i%3===0?'$\\frac12$':'$x+'+(i+1)+'$';
  return prose.slice(0,16)+math+prose.slice(16,i===79?55:undefined);
});
// Use TeX's compact body font rather than relying on artificial paragraph
// padding to force a disappearing sheet.
const longFixture=fixture.replace(paragraphs.join('\n\n'),'\\footnotesize\n'+longBody.join('\n\n'));
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[source,fixture,longFixture].includes(args.source)});
const settled=()=>page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
  folio.layout.revision===folio.model.revision,null,{timeout:45000});
try{
  await settled();
  const viewport=310;
  await page.setViewportSize({width:1350,height:viewport});
  for(const manual of [false,true]){
    const draft=await page.evaluate(({fixture,manual})=>{
      folio.open({name:'reflow.tex',source:fixture,assets:new Map()});
      const pos=fixture.lastIndexOf('。')+1;
      folio.select({anchor:pos,head:pos});
      const paper=document.querySelector('#paper'),cursor=document.querySelector('#cursor');
      window.caretState=()=>{
        const {top,bottom}=cursor.getBoundingClientRect(),rect=paper.getBoundingClientRect();
        return {scroll:paper.scrollTop,top:top-rect.top,visible:!cursor.hidden&&top>=rect.top&&bottom<=rect.bottom,
          pos:folio.model.selection.head,focused:document.activeElement.id==='input'};
      };
      const state=caretState();
      if(manual)paper.scrollTop=0;
      return state;
    },{fixture,manual});
    assert.ok(draft.visible&&draft.focused);
    await settled();
    const result=await page.evaluate(()=>caretState());
    console.log({manual,draft,result});
    assert.ok(result.focused);
    assert.equal(result.pos,draft.pos);
    assert.equal(result.visible,!manual);
    if(manual)assert.equal(result.scroll,0);
    else assert.notEqual(result.scroll,draft.scroll);
  }

  const height=await page.evaluate(()=>document.querySelector('#paper').clientHeight);
  await page.setViewportSize({width:1350,height:viewport+718-height});
  const draft=await page.evaluate(source=>{
    folio.action('zoom',105);
    folio.open({name:'shorter.tex',source,assets:new Map()});
    const pos=source.indexOf('\n\\end{document}');
    folio.select({anchor:pos,head:pos});
    const paper=document.querySelector('#paper');
    // Exercise clamping from a visible position even when the draft's
    // last paragraph no longer reaches the bottom of the final sheet.
    paper.scrollTop+=caretState().top-50;
    const pages=folio.layout.pages;
    window.sawCaret=false;
    const track=()=>{
      if(folio.layout.phase==='converged')return;
      if(caretState().visible)window.sawCaret=true;
      requestAnimationFrame(track);
    };
    track();
    return {...caretState(),pages,pos};
  },longFixture);
  await settled();
  const final=await page.evaluate(()=>{
    const paper=document.querySelector('#paper');
    return {...caretState(),sawCaret,pages:folio.layout.pages,limit:paper.scrollHeight-paper.clientHeight};
  });
  console.log({draft,final});
  assert.ok(draft.pages>final.pages);
  assert.ok(draft.visible&&draft.scroll>final.limit);
  assert.ok(final.sawCaret&&final.visible&&final.focused);
  assert.equal(final.pos,draft.pos);
}finally{await close()}
