import {test} from 'node:test';
import assert from 'node:assert/strict';
import {navigate} from '../apps/web/folio/operations.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {Compositor,hit,locate,PITCH,H,W} from '../apps/web/folio/layout.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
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

test('repeated caret moves respect blank lines, shared edges and reordered baselines',()=>{
  const row=(from,to,base,x=1)=>({from,to,base,stops:[{pos:from,x},{pos:to,x:x+1}]});
  const first=row(1,3,20),blank=row(3,3,32),second=row(7,9,44),right=row(12,13,44,100);
  for(const lines of [[first,blank,second,right],[first,second,right,blank]]){
    const layout={lines};
    for(let i=0;i<2;i++){
      assert.equal(locate(layout,3,1).line,blank);
      assert.equal(locate(layout,3,-1).line,first);
      assert.equal(locate(layout,4).line,first);
      assert.equal(navigate(null,layout,{line:blank},'ArrowDown',99),12);
      assert.equal(navigate(null,layout,{line:right},'ArrowUp',1),3);
    }
  }
});

const metrics={
  glyph:(text,size)=>({text,size,width:10,ascent:15,height:20}),
  pair:(left,right)=>left.text==='A'&&right.text==='V'?-1:0,
  math:()=>({width:40,height:36,ascent:23}), image:()=>.3,raw:()=>64,
};
const layout=(m,engine=new Compositor(metrics))=>engine.layout(m.source,m.doc);
const measured=(source,width=600,scale=1)=>new Compositor(metrics)
  .layout(source,new Manuscript(source).doc,{x:60,width,scale});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.001,actual+' vs '+expected);

test('Draft honours explicit page commands between paragraphs, including an empty target',()=>{
  for(const command of ['newpage','clearpage']){
    const source='First\n\n\\'+command+'\n\\strut{}\n\n% \\newpage\nLast';
    const {lines,pages,top}=layout(new Manuscript(source));
    assert.equal(pages,2);
    near(lines[1].y,PITCH+top);
    assert.equal(lines[1].from,source.indexOf('\\strut'));
    assert.ok(lines[2].y>lines[1].y);
  }
});

test('Draft vertical skips survive comments and use the page scale',()=>{
  const [a,b,c]=measured('A\n\n\\medskip %\\bigskip\nB\n\n\\smallskip\\bigskip C',400,.8).lines;
  near(b.y-a.y-a.height,6*96/72.27*.8);
  near(c.y-b.y-b.height,15*96/72.27*.8);
});

test('Draft isolated edits do not inherit noindent from a different paragraph',()=>{
  const source='\\noindent Flush\n\nIndented',doc=new Manuscript(source).doc;
  const single=new Compositor(metrics).layout(source,{...doc,blocks:[doc.blocks[1]]},{x:60,width:400});
  near(single.lines[0].x,measured(source,400).lines[1].x);
});

test('Draft images distinguish TeX dimensions from fractions of the current column',()=>{
  const image=width=>measured('\\includegraphics[width='+width+']{a.png}',500,.75).objects[0];
  near(image('40bp').width,40);
  near(image('1in').width,72);
  near(image('.5\\linewidth').width,250);
});

test('Draft floats keep captions on the authored side of their contents',()=>{
  for(const [env,object] of [['table','\\begin{tabular}{lr}A&B\\end{tabular}'],
    ['figure','\\includegraphics[width=2cm]{photo}']]){
    const caption='\\caption{Test}';
    for(const above of [true,false]){
      const source='\\begin{'+env+'}'+(above?caption+object:object+caption)+'\\end{'+env+'}';
      const doc=measured(source),line=doc.lines.at(above?0:-1);
      assert.equal(line.part.type,'caption');
      assert.equal(hit(doc,line.x+2,line.base).pos,source.indexOf('Test'));
    }
  }
});

test('Draft page fitting keeps a caption with an image when both fit on the next page',()=>{
  const source='A\n\n\\begin{figure}\\includegraphics[width=150px]{a}\\caption{Test}\\end{figure}';
  const doc=new Compositor(metrics).layout(source,new Manuscript(source).doc,
    {x:70,width:400,bodyTop:50,bodyBottom:120});
  assert.equal(doc.pages,2);
  assert.ok(doc.objects[0].y>PITCH);
  assert.ok(doc.lines.at(-1).y>PITCH);
});

test('Draft geometry respects asymmetric margins before a native measurement arrives',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[left=20mm,right=30mm,top=15mm,bottom=35mm]{geometry}
\begin{document}`+'X'.repeat(6000)+'\\end{document}';
  const {left,width,top,lines}=layout(new Manuscript(source)),mm=96/25.4;
  near(left,20*mm);near(left+width,W-30*mm);near(top,15*mm);
  const last=lines.findLast(l=>l.y<PITCH);
  assert.ok(last.y+last.height<=H-35*mm);
  near(measured(source,475).width,475);
});

test('Draft chapter changes rebind the inherited class size and leading, including cached text',()=>{
  const engine=new Compositor(metrics);
  for(const pt of [10,12,10]){
    const pre='\\documentclass['+pt+'pt]{article}\\linespread{1.5}\\begin{document}';
    const inherited=projectProfile(pre+'A\\end{document}');
    const [line]=engine.layout('Body',parse('Body',{inherited})).lines;
    near(line.cells[0].size,pt*96/72.27);
    near(line.height,inherited.sizes.baselines.normalsize*96/72.27);
  }
});

test('Draft math and prose in ordinary table cells share a row baseline',()=>{
  const source=String.raw`\begin{tabular}{lr}Label&$a$\\$b$&Total\end{tabular}`;
  const {lines,areas}=measured(source);
  near(lines[0].base,lines[1].base);near(lines[2].base,lines[3].base);
  lines.forEach((line,i)=>assert.ok(line.y>=areas[i].y&&line.y+line.height<=areas[i].y+areas[i].height));
});

test('Draft table spans use logical columns, even when the first row is a single heading',()=>{
  const source=String.raw`\begin{tabular}{l|r}\multicolumn{2}{c}{Title}\\A&B\end{tabular}`;
  const draft=new Compositor(metrics).layout(source,parse(source,{xe:true}));
  const [title,a,b]=draft.areas;
  near(title.width,a.width+b.width);
  near(b.x,a.x+a.width);
  assert.equal(draft.rules[0].edges.length,2);
  assert.equal(draft.rules[1].edges.length,3);
  assert.equal(hit(draft,b.x+b.width-1,b.y+5).line.part,b.part);
});

test('Draft table @{} suppresses just the declared outer or internal padding',()=>{
  const table=columns=>measured('\\begin{tabular}{'+columns+'}Alpha&Beta\\end{tabular}');
  const compact=table('@{}l@{}l@{}'),ordinary=table('ll');
  const [a,b]=compact.lines;
  near(a.x,compact.left);near(b.x,a.x+a.width);
  near(compact.rules[0].edges.at(-1),b.x+b.width);
  assert.ok(ordinary.lines[0].x>ordinary.left);
});

test('Draft tabularx allocates only residual space to X columns',()=>{
  const table=String.raw`\begin{tabularx}{\linewidth}{Xr}Description&1\\Short&20\end{tabularx}`;
  const small=measured(table,300),large=measured(table,500);
  near(large.areas[1].width,small.areas[1].width);
  near(large.areas[0].width-small.areas[0].width,200);
  near(large.rules[0].edges.at(-1),large.left+500);
  const narrow=measured(String.raw`\begin{table}\centering\begin{tabularx}{.6\linewidth}{lX}Name&Info\end{tabularx}\end{table}`,500);
  near(narrow.rules[0].edges[0],narrow.left+100);
  near(narrow.rules[0].edges.at(-1),narrow.left+400);
});

test('Draft p columns retain a declared content width and wrap to it',()=>{
  const table=String.raw`\begin{tabular}{@{}p{30bp}@{}r@{}}ABCDEFGHI&1\end{tabular}`;
  const doc=measured(table,500,.75);
  near(doc.areas[0].width,30);
  assert.equal(doc.lines.filter(l=>l.part===doc.areas[0].part).length,3);
  const relative=measured(table.replace('30bp','.2\\linewidth'),500,.75);
  near(relative.areas[0].width,100);
});

test('Draft centered tables place both rules and editable cell areas at the same offset',()=>{
  const table=String.raw`\begin{table}\centering\begin{tabular}{l}A\end{tabular}\end{table}`;
  const doc=measured(table),[x,right]=doc.rules[0].edges;
  near((x+right)/2,doc.left+doc.width/2);
  near(doc.areas[0].x,x);
  assert.equal(hit(doc,right-2,doc.lines[0].base).line.part,doc.areas[0].part);
});

test('Draft wrapping drops interword glue from the measure, not from source positions',()=>{
  const source='\\noindent AAA BBB',doc=measured(source,30);
  assert.equal(doc.lines.length,2);
  near(doc.lines[0].width,30);
  const boundary=source.indexOf('BBB');
  assert.equal(locate(doc,boundary,-1).line,doc.lines[0]);
  assert.equal(locate(doc,boundary).line,doc.lines[1]);
  near(measured('\\noindent AAA\\space{}',50).lines[0].width,40);
});

test('Draft superscripts cannot kern into the preceding ordinary glyph',()=>{
  near(measured('AV').lines[0].width,19);
  near(measured('A\\textsuperscript{V}').lines[0].width,20);
  near(measured('A\\raisebox{4pt}{V}').lines[0].width,20);
});

test('Draft neighbouring frames retain independent borders and padding',()=>{
  const [a,b]=measured('\\fbox{A}\\fbox{B}').lines[0].cells;
  assert.ok(a.boxStart&&a.boxEnd&&b.boxStart&&b.boxEnd);
  near(b.x-a.x,10+6.8*96/72.27);
  const [c,d]=measured('\\fbox{A\\textbf{B}}').lines[0].cells;
  assert.ok(c.boxStart&&!c.boxEnd&&!d.boxStart&&d.boxEnd);
});

test('Draft nested raises add their displacements before line clearance is computed',()=>{
  const [a,b]=measured('\\raisebox{3pt}{x\\raisebox{1pt}{y}}').lines[0].cells;
  near(a.shift,-3*96/72.27);near(b.shift,-4*96/72.27);
  near(a.y-b.y,96/72.27);
  const [row]=measured('\\raisebox{4pt}{A $x$ B}').lines;
  near(row.cells[0].shift,-4*96/72.27);
  near(row.base-row.atoms[0].y,metrics.math().ascent+4*96/72.27);
});

test('Draft nested resizes transform the whole inner box and compose its drawing matrix',()=>{
  const [line]=measured('\\resizebox{30bp}{!}{\\resizebox{7.5bp}{!}{AB}C}').lines;
  near(line.width,40);
  const [a,b,c]=line.cells;
  near(a.sx,1);near(b.width,10);near(c.sx,2);
  near(a.x+20,c.x);
});

test('Draft line breaking moves a fitting text box intact to the next row',()=>{
  const source='\\noindent A \\resizebox{30bp}{!}{BBB CCC}';
  const doc=measured(source,52);
  assert.equal(doc.lines[1].cells.map(c=>c.text).join(''),'BBB CCC');
  near(doc.lines[1].width,40);
});

test('Draft justification cannot stretch spaces inside a fixed-width box',()=>{
  const [first]=measured('\\noindent\\makebox[30bp]{X Y} ZZZ',52).lines;
  const [x,space,y]=first.cells;
  near(space.width,10);
  near(y.x+y.width-(x.x-x.pad),40);
});

test('Draft honors explicit box alignment and only distributes s glue between words',()=>{
  for(const [position,offset] of [['l',0],['c',15],['r',30]]){
    const [line]=measured('\\makebox[30bp]['+position+']{X}').lines;
    near(line.width,40);
    near(line.cells[0].x-line.x,offset);
  }
  const [line]=measured('\\makebox[30bp][s]{X Y}').lines;
  near(line.cells[1].width,20);
  near(line.cells[2].x-line.x,30);
});

test('Draft framebox keeps the frame inside its specified width',()=>{
  const [line]=measured('\\framebox[30bp][r]{X}').lines;
  const [cell]=line.cells;
  assert.ok(cell.boxStart&&cell.boxEnd&&cell.box);
  near(cell.x-cell.pad,line.x);
  near(cell.x+cell.width,line.x+40);
  near(cell.x-line.x,30-3.4*96/72.27);
});

test('Draft proportional graphicx height derives its horizontal scale from the measured ink',()=>{
  const [row]=measured('\\resizebox{!}{30bp}{y}').lines;
  near(row.width,10*40/15);
  near(row.cells[0].sx,row.cells[0].sy);
});

test('Draft starred resizing counts ink depth',()=>{
  const [row]=measured('\\resizebox*{30bp}{30bp}{y}').lines;
  near(row.cells[0].sy,40/20);
});

test('Draft raising declares row dimensions independently of its ink offset',()=>{
  const [raised]=measured('\\raisebox{1pt}[30bp][15bp]{X}').lines;
  near(raised.ascent,40);
  near(raised.height,60);
  near(raised.cells[0].shift,-96/72.27);
});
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
