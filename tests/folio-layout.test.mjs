import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {Compositor,hit,locate,PITCH,H} from '../apps/web/folio/layout.mjs';
import {nativeDamage} from '../apps/web/folio/damage.mjs';

test('an edit restores the previous selection and only shifts lower ink on the edited sheet',()=>{
  const views=[1,2].map(()=>({height:H,scale:1}));
  const layout={views,fontSize:16,rules:[],lines:[{page:1,y:100,height:20,from:1,to:15}]};
  const selection={anchor:8,head:8};
  const prior={layout,selection:{anchor:1,head:8}};
  const caret={layout,selection};
  const band={page:1,top:150,bottom:175,end:175,shift:0};
  const local={layout:{...layout,band},selection};
  assert.deepEqual(nativeDamage(0,prior,local),[84,191]);
  assert.equal(nativeDamage(1,prior,local),null);
  assert.equal(nativeDamage(0,local,{...local,selection:{anchor:9,head:9}}),null);
  const wrapped={layout:{...layout,band:{...band,shift:25,end:200}},selection};
  assert.deepEqual(nativeDamage(0,local,wrapped),[134,H]);
  assert.deepEqual(nativeDamage(0,wrapped,caret),[134,H]);
  assert.deepEqual(nativeDamage(0,wrapped,{layout:{...layout,views:[...views]},selection}),[0,H]);
});

const metrics={
  glyph:(text,size)=>({text,size,width:10,ascent:15,height:20}),
  pair:(left,right)=>left.text==='A'&&right.text==='V'?-1:0,
  math:()=>({width:40,height:36,ascent:23}), image:()=>.3,raw:()=>64,
};
const layout=(m,engine=new Compositor(metrics))=>engine.layout(m.source,m.doc);
const sample=String.raw`\section*{AV}

\textbf{Same} \& é中文，🪷 $x+x$

\begin{itemize}
\item Same
\item Same
\end{itemize}

\begin{tabular}{lr}
Same & Same \\
Same & $x+x$ \\
\end{tabular}

\includegraphics[width=0.5\linewidth]{a.png}

\[x+x\]

\unknown{a}
`.replaceAll('\n','\r\n');

test('each painted cluster maps back to the range of its own occurrence',()=>{
  const doc=layout(new Manuscript(sample)),seen=new Set();
  for(const line of doc.lines){
    for(const c of line.cells){
      const target=hit(doc,c.x+c.width*.15,line.y+line.height/2);
      assert.equal(target.cell,c);
      assert.equal(target.pos,c.from);
      assert.equal(locate(doc,c.from).x,c.x);
      assert.equal(locate(doc,c.to,-1).line,line);
      assert.ok(!seen.has(c.from));seen.add(c.from);
      if(!c.atom)assert.equal(sample.slice(c.from,c.to),c.text==='&'?'\\&':c.text);
    }
  }
  assert.equal(doc.objects.length,5);
  assert.equal(doc.lines[0].cells[1].x-doc.lines[0].x,9);
  assert.equal(doc.areas.length,4);
  for(const r of doc.areas)assert.equal(hit(doc,r.x+3,r.y+2).line.part,r.part);
});

test('wrapped and paginated text preserves both visual sides of a source boundary',()=>{
  const m=new Manuscript('a'.repeat(5000)+'中文，正文。');
  const doc=layout(m);
  assert.ok(doc.pages>1);
  for(const [i,line] of doc.lines.entries()){
    assert.ok(line.width<=doc.width);
    assert.ok(line.y%PITCH+line.height<=H-doc.top+.01);
    const prev=doc.lines[i-1];
    if(!prev)continue;
    assert.equal(prev.to,line.from);
    assert.equal(locate(doc,line.from,-1).line,prev);
    assert.equal(locate(doc,line.from,1).line,line);
  }
});

test('local glyph reuse rebases all untouched lines and leaves the old frame intact',()=>{
  const m=new Manuscript('first\n\n'+sample.repeat(5)),engine=new Compositor(metrics);
  const snapshot=doc=>doc.lines.map(l=>[l.x,l.y,l.base,l.height,l.stops,l.cells.map(c=>[c.from,c.to,c.x,c.y,c.text,c.atom?.type])]);
  const before=layout(m,engine),original=snapshot(before);
  m.apply([{from:1,insert:'插入'.repeat(40)}]);
  const edited=layout(m,engine);
  assert.ok(edited.reused>20);
  assert.deepEqual(snapshot(edited),snapshot(layout(m)));
  assert.deepEqual(snapshot(before),original);
  m.history();
  assert.deepEqual(snapshot(layout(m,engine)),original);
});

test('changing only one paragraph reshapes one paragraph, changing leading invalidates all rows',()=>{
  const m=new Manuscript(Array.from({length:80},(_,i)=>'Paragraph '+i).join('\n\n'));
  const engine=new Compositor(metrics);
  layout(m,engine);
  m.apply([{from:5,insert:'!'}]);
  const doc=layout(m,engine);
  assert.equal(doc.shaped,1);assert.equal(doc.reused,79);
  const other=new Manuscript('\\linespread{1.8}\n\\begin{document}\n'+m.source+'\n\\end{document}');
  const spaced=layout(other,engine);
  assert.equal(spaced.shaped,80);
  assert.ok(spaced.lines[0].height>doc.lines[0].height);
});

test('draft and native-measure prose share the TeX paragraph skip and page breaks',()=>{
  const engine=new Compositor(metrics);
  const body=Array.from({length:80},(_,i)=>'段落 '+i+' $x$。').join('\n\n');
  for(const [setting,pt] of [['',0],['\\setlength{\\parskip}{6pt}',6]]){
    const m=new Manuscript('\\documentclass{article}\n\\usepackage{ctex}\n'+setting+
      '\n\\begin{document}\n'+body+'\n\\end{document}');
    const draft=layout(m,engine);
    const anchored=scale=>engine.layout(m.source,m.doc,{x:draft.left,width:draft.width,scale});
    const native=anchored(1);
    assert.equal(draft.pages,native.pages);
    assert.deepEqual(draft.lines.map(l=>l.base),native.lines.map(l=>l.base));
    for(const scale of [1,.8]){
      const [a,b]=anchored(scale).lines;
      assert.ok(Math.abs(b.y-a.y-a.height-pt*96/72.27*scale)<.0001);
    }
  }
});

test('draft reuses settled text lines only while their page, style and source owner are unchanged',()=>{
  const source=['First',...Array.from({length:72},(_,i)=>'Paragraph '+i+' 中英混排'),
    'a $x$ b','tail'].join('\n\n');
  const m=new Manuscript(source),fonts={...metrics,cjkStyle:'song'},engine=new Compositor(fonts);
  const before=layout(m,engine);
  const geometry=doc=>doc.lines.map(l=>[l.x,l.y,l.from,l.to,l.stops,l.cells.map(c=>[c.text,c.x,c.y,c.atom?.from])]);
  const original=geometry(before);
  const index=60;
  m.apply([{from:m.doc.blocks[index].from+3,insert:'字'}]);
  const next=layout(m,engine);
  assert.ok(next.pages>1);
  assert.equal(next.lines[index-1],before.lines[index-1]);
  assert.equal(next.lines[index+1].part,m.doc.blocks[index+1]);
  const mixed=next.lines.at(-2);
  assert.equal(mixed.absolute,undefined);
  assert.equal(mixed.cells.find(c=>c.atom),next.objects[0]);
  assert.deepEqual(geometry(next),geometry(layout(m)));
  assert.deepEqual(geometry(before),original);
  fonts.cjkStyle='kai';
  const changed=layout(m,engine);
  assert.notEqual(changed.lines[1].row,next.lines[1].row);
  m.apply([{from:1,insert:'宽'.repeat(900)}]);
  const displaced=layout(m,engine);
  assert.deepEqual(geometry(displaced),geometry(layout(m)));
  assert.equal(displaced.objects[0].atom,m.doc.blocks.at(-2).runs.find(r=>r.type==='math'));
});

test('a changed text macro invalidates cached style, preserving command and argument ranges',()=>{
  const pre='\\documentclass{article}\n\\usepackage{bm}\n\\newcommand{\\strong}[1]{\\textbf{#1}}\n'+
    '\\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert}\n\\begin{document}\n';
  const source=pre+'\\strong{AV}\n\n\\textit{\\strong{AV}} $\\norm{x}+\\bm{v}$\n\\end{document}';
  const m=new Manuscript(source);
  const engine=new Compositor({...metrics,glyph:(text,size,style)=>({...metrics.glyph(text,size),style})});
  const doc=layout(m,engine);
  assert.equal(doc.lines[0].cells[0].style,1);
  assert.equal(doc.lines[1].cells[0].style,3);
  assert.equal(doc.objects[0].atom.macros.norm.args,1);
  assert.equal(doc.objects[0].atom.macros.bm.def,'\\boldsymbol{#1}');
  const at=source.indexOf('textbf');
  m.apply([{from:at,to:at+6,insert:'textit'}]);
  assert.equal(layout(m,engine).lines[0].cells[0].style,2);
  const pos=m.source.lastIndexOf('AV')+1;
  m.apply([{from:pos,insert:'x'}]);
  assert.match(m.source,/\\textit\{\\strong\{AxV\}\}/);
  m.history();m.history();
  assert.equal(m.source,source);
});

test('ambiguous or recursive macro definitions do not grant write access to hidden arguments',()=>{
  const m=new Manuscript('\\newcommand{\\foo}[1]{#1#1}\n\\newcommand{\\looping}[1]{\\looping{#1}}\n'+
    '\\newcommand{\\other}[2][a]{\\textbf{#1}}\n\\begin{document}\n\\foo{X}\n\n\\other{A}\n\n$x$\\end{document}');
  assert.deepEqual(m.doc.blocks.map(b=>b.type),['raw','raw','paragraph']);
  assert.deepEqual(Object.keys(m.doc.blocks[2].runs[0].macros),[]);
});


test('inline fields fitting the normal strut do not increase every following baseline',()=>{
  const m=new Manuscript('\\documentclass{ctexart}\n\\begin{document}\n前 $x+1$ 后\n\n正文\n\\end{document}');
  const measure={x:80,width:630,scale:.98};
  const rows=(height,ascent)=>new Compositor({...metrics,math:()=>({width:32,height,ascent})})
    .layout(m.source,m.doc,measure).lines;
  const [inline,prose]=rows(17.45,12);
  assert.equal(inline.height,prose.height);
  assert.ok(Math.abs(prose.base-inline.base-prose.height)<.001);
  assert.ok(rows(38,25)[0].height>=38,'a tall fraction retains clearance');
});

test('ordinary columns keep their intrinsic widths and authored rules',()=>{
  const m=new Manuscript('\\begin{tabular}{l|r}\n\\hline\nA & Long value \\\\\nB & C \\\\\n\\hline\n\\end{tabular}');
  const doc=layout(m),[first,last]=doc.rules;
  assert.ok(doc.areas[0].width<doc.areas[1].width);
  assert.ok(first.edges.at(-1)-first.edges[0]<doc.width);
  assert.deepEqual(first.bars,[false,true,false]);
  assert.equal(first.top,'hline');assert.equal(first.bottom,undefined);
  assert.equal(last.bottom,'hline');
  assert.equal(doc.lines[1].x+doc.lines[1].width,doc.lines[3].x+doc.lines[3].width);
});

test('paper text, inline and display math follow native TeX sizes across class changes',()=>{
  const measured=[];
  const engine=new Compositor({...metrics,math(node,body,size){
    measured.push(size);
    return metrics.math();
  }});
  // From XeLaTeX \f@size and \baselineskip in normal text and \section.
  for(const [cls,body,skip,section] of [
    ['{article}',10,12,14.4],['[11pt]{article}',10.95,13.6,14.4],
    ['[12pt]{article}',12,14.5,17.28],['[fontset=fandol]{ctexart}',10.53937,16.44145,15.05624]
  ]){
    const doc=layout(new Manuscript('\\documentclass'+cls+'\n\\begin{document}\nSample\n\n$x$\n\\[x\\]\n\\section{A $x$}\n\\end{document}'),engine);
    const pt=px=>px*72.27/96;
    const close=(px,target)=>assert.ok(Math.abs(pt(px)-target)<.0001,pt(px)+' vs '+target);
    close(doc.fontSize,body);
    close(doc.lines[0].height,skip);
    close(doc.lines.at(-1).cells[0].size,section);
    assert.equal(measured.length,3);
    close(measured.shift(),body);close(measured.shift(),body);close(measured.shift(),section);
  }
});
