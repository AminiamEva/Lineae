import assert from 'node:assert/strict';
import test from 'node:test';
import {editableRow} from '../apps/web/folio/eligible-row.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {warmRows} from '../apps/web/src/typesetting/rtex/warm-rows.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

test('a live row needs balanced mathematical boundaries and known drawing operations',()=>{
  const start=['m','on',320],end=['m','off',800];
  assert.ok(editableRow([start,['g'],start,['r'],end,end]));
  for(const items of [[start],[end,start],[start,['i'],end],[['m','on',null],end],[['M']]])
    assert.equal(editableRow(items),false);
});

const glyph=(c,x,y)=>['g',1,c.codePointAt(0),0,x,y,5000];
const ink=(text,x,y)=>Array.from(text,(c,i)=>glyph(c,x+i*5000,y));
const row=(y,items,x=20000)=>({x,y,h:7000,d:2000,w:180000,items:typeof items==='string'?ink(items,x,y):items});
const page=(page,...lines)=>({page,exact:true,dl:{page_width:300000,page_height:400000,lines}});
const fragment=(page,first,...lines)=>({page,first_line:first,last_line:first+lines.length-1,
  xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y),approximate:false});
const location=(par_id,...fragments)=>({par_id,fragments});
const versions={source_revision:1,context_revision:1,engine_generation:0,layout_version:1};
const update=(pages_changed,...placements)=>({event:'LayoutUpdate',compile:{state:'Ok'},convergence:{state:'Converged'},
  versions,pages_total:pages_changed.length,pages_changed,placements});
const span=(s,id,from=0,to=s.length)=>({id,kind:'Body',
  range:{start:Buffer.byteLength(s.slice(0,from)),end:Buffer.byteLength(s.slice(0,to))}});
const text=line=>line.cells.map(c=>c.text).join('');

test('a placed environment binds only complete literal bodies, not its label, captured arguments or duplicate output',()=>{
  function project(source,...lines){
    return nativeRows({source,spans:[span(source,3)],layout:update([page(1,...lines)],location(3,fragment(1,1,...lines)))});
  }
  const source=String.raw`\begin{wrap}{Title}
正文。 ABC

\begin{inner}Next\end{inner}
\end{wrap}`;
  const first=row(20000,'Title');
  const body=row(32000,[...ink('正文。',20000,32000),...ink('ABC',34000,32000)]);
  const rows=project(source,first,body,row(44000,'Next'));
  assert.deepEqual(rows.map(text),['正文。 ABC','Next']);
  assert.deepEqual(rows.map(l=>l.from),[source.indexOf('正文'),source.indexOf('Next')]);
  assert.ok(rows.every(l=>l.cells.every(c=>c.width>=0)));
  assert.equal(rows[0].cells[3].width,0);
  assert.deepEqual(project(source,first,body,row(44000,'Other')),[]);
  const repeat=String.raw`\begin{wrap}abc\end{wrap}`;
  assert.deepEqual(project(repeat,row(30000,'abcabc')),[]);
  assert.deepEqual(project(repeat,row(30000,'abc'),row(40000,'abc')),[]);
  const captured=String.raw`\NewDocumentEnvironment{wrap}{m+b}{#1}{}
\begin{document}\begin{wrap}{abc}abc\end{wrap}\end{document}`;
  assert.deepEqual(project(captured,row(30000,'abc')),[]);
  const styled=String.raw`\begin{wrap} {\bfseries Title}Hello\end{wrap}`;
  assert.deepEqual(project(styled,row(30000,'TitleHello')).map(text),['Hello']);
});

test('consecutive empty lines in a placed environment keep distinct insertion stops',()=>{
  const source=String.raw`\begin{wrap}{Title}Hello

\strut{}

\strut{}

End\end{wrap}`;
  const lines=[row(20000,'TitleHello'),row(32000,[]),row(44000,[]),row(56000,'End')];
  const project=rows=>nativeRows({source,spans:[span(source,3)],layout:update([page(1,...rows)],location(3,fragment(1,1,...rows)))});
  assert.deepEqual(project(lines).map(l=>[text(l),l.stops[0].pos]),[
    ['Hello',source.indexOf('Hello')],['',source.indexOf('\\strut')],['',source.lastIndexOf('\\strut')],['End',source.indexOf('End')]
  ]);
  assert.deepEqual(project(lines.filter((_,index)=>index!==1)),[]);
});

test('UTF-8 spans, repeated text, grapheme edges and an upstream page break map to absolute UTF-16',()=>{
  const source='汉𠮷汉汉\r\n\r\nword   word\r\n\r\nword   word';
  const lines=[row(360000,'汉𠮷'),row(30000,'汉汉'),row(50000,'word'),row(70000,'word'),row(90000,'wordword')];
  const start=source.indexOf('word'),last=source.lastIndexOf('word   word');
  const spans=[span(source,4,0,start),span(source,7,start,last),span(source,8,last)];
  const p1=page(1,lines[0]),p2=page(2,...lines.slice(1));
  const layout=update([p1,p2],location(4,fragment(1,1,lines[0]),fragment(2,2,lines[1])),
    location(7,fragment(2,1,lines[2],lines[3])),location(8,fragment(2,1,lines[4])));
  const rows=nativeRows({source,sourceSpans:{'main.tex':spans},event:layout});
  assert.deepEqual(rows.map(l=>[l.page,l.from,l.to,text(l)]),[
    [1,0,3,'汉𠮷'],[2,3,5,'汉汉'],[2,start,start+7,'word '],[2,start+7,start+11,'word'],[2,last,last+11,'word word']]);
  assert.deepEqual(rows[0].stops.map(s=>s.pos),[0,1,3]);
  assert.equal(rows[1].base,30000*CSS_PER_SP);
  assert.equal(rows[2].cells.at(-1).width,0);
  assert.equal(rows[4].cells[4].to-rows[4].cells[4].from,3);
});

test('formatted runs, comments and a repeated formula preserve their own syntax and exact math edges',()=>{
  const source='a\\textbf{a}%comment\n$a$ $a$';
  const equation=x=>[['m','on',x],glyph('a',x,40000),['m','off',x+7000]];
  const items=[...ink('aa',20000,40000),...equation(30000),...equation(41000)];
  const doc=parse(source),block=doc.blocks[0];
  function project(items){
    const l=row(40000,items);
    return nativeRows({source,doc,spans:[span(source,3)],layout:update([page(1,l)],location(3,fragment(1,1,l)))});
  }
  const [line]=project(items);
  assert.equal(line.block,block);
  assert.equal(line.part,block);
  assert.deepEqual(line.cells.map(c=>source.slice(c.from,c.to)),['a','a','$a$',' ','$a$']);
  assert.deepEqual(line.cells.filter(c=>c.atom).map(c=>c.atom),block.runs.filter(r=>r.type==='math'));
  assert.equal(line.cells[2].kind,'math');
  assert.ok(Math.abs(line.cells[2].width-7000*CSS_PER_SP)<1e-10);
  assert.deepEqual(project(items.slice(0,-1)),[]);
  assert.deepEqual(project([glyph('b',20000,40000),...items.slice(1)]),[]);
});

test('a single opaque inline box retains its complete source and editable neighbours at native positions',()=>{
  const source=String.raw`Same \mbox{Same} Same`;
  function project(s,...lines){
    const layout=update([page(1,...lines)],location(7,fragment(1,1,...lines)));
    return nativeRows({source:s,spans:[span(s,7)],layout});
  }
  const line=row(30000,[...ink('Same',20000,30000),...ink('Same',45000,30000),...ink('Same',70000,30000)]);
  const [mapped]=project(source,line);
  assert.ok(mapped);
  const cell=mapped.cells.find(c=>c.atom);
  assert.equal(cell.atom,mapped.part.runs[2]);
  assert.equal(source.slice(cell.from,cell.to),'\\mbox{Same}');
  assert.ok(!mapped.stops.some(s=>s.pos>cell.from&&s.pos<cell.to));
  assert.ok(Math.abs(cell.x-45000*CSS_PER_SP)<1e-10);
  assert.ok(Math.abs(cell.width-20000*CSS_PER_SP)<1e-10);
  assert.equal(mapped.cells.at(-4).from,source.lastIndexOf('Same'));
  assert.equal(mapped.cells[0].from,0);
  assert.deepEqual(project(source.replace('Same','Dame'),line),[]);
  assert.deepEqual(project(source+'s',line),[]);
  assert.deepEqual(project(source.replace('\\mbox','\\other{}\\mbox'),line),[]);
  const refs=String.raw`See \ref{first} and \eqref{second}.`;
  const [pair]=project(refs,row(30000,'See12and(12).'));
  assert.deepEqual(pair.cells.filter(c=>c.atom).map(c=>refs.slice(c.from,c.to)),['\\ref{first}','\\eqref{second}']);
  assert.deepEqual(project(refs,row(30000,'See12or(12).')),[]);
  assert.deepEqual(project(refs.replace(' and ',''),row(30000,'See12(12).')).length,1);
  assert.deepEqual(project(String.raw`A\ref{x}\ref{y}`,row(30000,'A12')),[]);
  assert.deepEqual(project(source,row(30000,'SameSame')),[]);
  assert.deepEqual(project(source,row(30000,'SameSa'),row(40000,'meSame')),[]);
  assert.deepEqual(project(source,row(30000,[...ink('Same',20000,30000),...ink('Same',39500,30000),
    ...ink('Same',70000,30000)])),[],'the box overlaps the preceding glyph');
  const [mixed]=project(String.raw`A\custom{arg}$x$`,row(30000,[...ink('Aﬃ',20000,30000),
    ['m','on',30000],glyph('x',30000,30000),['m','off',35000]]));
  assert.deepEqual(mixed.cells.map(c=>c.atom?.type??c.text),['A','raw','math']);
  assert.deepEqual(mixed.stops.map(s=>s.pos),[0,1,13,16]);
  assert.deepEqual(project('f\\unknown{a}x',row(30000,'ﬃx')),[],'a ligature spans the left boundary');
});

test('an inline/display/inline placement isolates the empty pre-display row and internal matrix markers',()=>{
  const source='a$x$\\par\n\\[\\begin{pmatrix}p&q\\end{pmatrix}\\]\n$y$b';
  const doc=parse(source),[a,display,b]=doc.blocks;
  const left=row(20000,[glyph('a',20000,20000),['m','on',25000],glyph('x',25000,20000),['m','off',30000]]);
  const empty=row(32000,[]);
  // LuaTeX emits a zero-width math surround inside a matrix. It is
  // neither an editable inline formula nor evidence against a sibling.
  const grid=row(44000,[['m','on',70000],glyph('p',70000,44000),['m','off',75000],
    ['m','on',80000],['m','off',80000],['m','on',85000],glyph('q',85000,44000),['m','off',90000]],70000);
  const right=row(56000,[['m','on',20000],glyph('y',20000,56000),['m','off',25000],glyph('b',25000,56000)]);
  function read(...lines){
    return nativeRows({source,doc,spans:[span(source,2)],layout:update([page(1,...lines)],location(2,fragment(1,1,...lines)))});
  }
  for(const separator of [[],[empty]]){
    const rows=read(left,...separator,grid,right);
    assert.deepEqual(rows.map(l=>l.part),[a,display,b]);
    assert.deepEqual(rows.map(l=>Math.round(l.base/CSS_PER_SP)),[20000,44000,56000]);
    assert.deepEqual(rows.flatMap(l=>l.cells.filter(c=>c.atom?.type==='math').map(c=>
      [source.slice(c.from,c.to),Math.round(c.x/CSS_PER_SP),Math.round(c.width/CSS_PER_SP)])),
      [['$x$',25000,5000],[source.slice(display.from,display.to),70000,20000],['$y$',20000,5000]]);
  }
  for(const lines of [
    [empty,left,grid,right],[left,empty,row(34000,[]),grid,right],
    [left,empty,{...grid,items:[...grid.items,['M','save']]},right],
    [left,empty,{...grid,items:[glyph('p',70000,44000),['M','save']]},right],
    [left,empty,{...grid,items:grid.items.slice(0,-1)},right],
    [left,empty,grid,row(50000,'extra'),right],
    [left,empty,grid,row(56000,'other')],
  ])assert.ok(!read(...lines).some(l=>l.part===display));
});

test('display in a shared paragraph, list labels, repeated table cells and scaled images',()=>{
  const source=String.raw`a
\[z\]
a

\begin{enumerate}\item aaa\item aaa\end{enumerate}

\begin{tabular}{ll} x&x\\x&$z$ \end{tabular}

\includegraphics{a.png}`;
  const doc=parse(source),[a,display,b,list,table,image]=doc.blocks;
  const parts=[a,list,table,image];
  const spans=parts.map((block,i)=>span(source,i,block.from,parts[i+1]?.from));
  const body=[row(20000,'a'),row(40000,'z',70000),row(60000,'a')];
  const labels=[row(80000,'1.aaa'),row(100000,'2.aaa')];
  const tab={...row(120000,[['m','on',20000],glyph('x',20000,115000),glyph('x',50000,115000),
    glyph('x',20000,125000),['m','on',50000],glyph('z',50000,125000),['m','off',55000],['m','off',60000]]),h:11000,d:9000};
  const figure=row(190000,[['M','save',40000,190000],['M','set',40000,190000,'.5 0 0 .5'],
    ['i',1,40000,150000,30000,40000],['M','restore',40000,190000]]);
  const layout=update([page(1,...body,...labels,tab,figure)],location(0,fragment(1,1,...body)),
    location(1,fragment(1,1,...labels)),location(2,fragment(1,1,tab)),location(3,fragment(1,1,figure)));
  const rows=nativeRows({source,doc,spans,layout});
  assert.deepEqual(rows.map(l=>l.part),[a,display,b,...list.items,...table.rows.flat(),image]);
  assert.equal(rows[1].cells[0].atom,display);
  assert.deepEqual(rows.slice(3,5).map(text),['aaa','aaa']);
  assert.ok(rows[5].base<rows[7].base);
  assert.equal(rows[5].x,rows[7].x);
  assert.equal(rows[8].cells[0].atom,table.rows[1][1].runs[0]);
  assert.equal(rows[9].width,15000*CSS_PER_SP);
  assert.equal(rows[9].y,170000*CSS_PER_SP);
});

test('page deltas and guarded warm replacement use the new revision only',()=>{
  const source='abc\n\nabc',spans=[span(source,2,0,5),span(source,3,5)];
  const first=row(20000,'abc'),second=row(40000,'abc');
  const layout=update([page(1,first),page(2,second)],location(2,fragment(1,1,first)),location(3,fragment(2,1,second)));
  const newer={...layout,versions:{...versions,source_revision:2,layout_version:2},pages_changed:[page(2,row(40000,'abd'))]};
  const newSource='abc\n\nabd';
  const input={source:newSource,spans,revision:2,events:[layout,newer,layout]};
  assert.deepEqual(nativeRows(input).map(text),['abc','abd']);
  assert.deepEqual(nativeRows({...input,revision:3}),[]);
  assert.deepEqual(nativeRows({...input,events:[newer]}),[]);
  assert.deepEqual(nativeRows({source,spans,layout:{...layout,compile:{state:'Failed'}}}),[]);
  assert.deepEqual(nativeRows({source,spans,layout:{...layout,placements:[...layout.placements,layout.placements[1]]}}).map(l=>l.page),[1]);
  const warm={event:'ParagraphUpdate',versions:{...versions,source_revision:2},status:'ok',context_stale:false,pagination_stale:false,
    dl:{lines:[row(5000,'abd')]},fragments:[fragment(2,1,second)],par_id:3};
  const request={layout,source:newSource,sourceSpans:spans,event:warm,sourceRevision:2};
  const [result]=nativeRows(request);
  assert.equal(text(result),'abd');
  assert.equal(result.page,2);
  assert.ok(Math.abs(result.base-40000*CSS_PER_SP)<1e-10);
  assert.deepEqual(nativeRows({...request,event:{...warm,pagination_stale:true}}),[]);
});

test('a missing line-start math surround needs an identical, fully bounded twin and whole paragraph match',()=>{
  const first=row(20000,[glyph('汉',20000,20000),['m','on',25000],glyph('x',25000,20000),['m','off',30000]]);
  const project=(source,advance=5000)=>{
    const second=row(40000,[glyph('x',20000,40000),['m','off',20000+advance],glyph('字',26000,40000)]);
    const layout=update([page(1,first,second)],location(5,fragment(1,1,first,second)));
    const rows=nativeRows({source,spans:[span(source,5)],layout});
    assert.equal(second.items.length,3);
    return rows;
  };
  const source='汉$x$ $x$字';
  const lines=project(source);
  assert.equal(lines.length,2);
  assert.equal(lines[1].cells[0].atom.from,source.lastIndexOf('$x$'));
  assert.equal(lines[1].cells[0].x,lines[1].x);
  assert.deepEqual(project('汉$x$ $z$字'),[]);
  assert.deepEqual(project('汉$x$ $x$词'),[]);
  assert.deepEqual(project(source,5400),[]);
});

test('Latin ligatures keep editable letters, combining marks stay whole and math never owns following glue',()=>{
  const source='office e\u0301 $t$中';
  const line=row(30000,[...ink('oﬃce',20000,30000),glyph('é',46000,30000),['m','on',55000],
    glyph('t',55000,30000),['m','off',61000],glyph('中',64000,30000)]);
  const layout=update([page(1,line)],location(2,fragment(1,1,line)));
  const [mapped]=nativeRows({source,spans:[span(source,2)],layout});
  assert.deepEqual(mapped.cells.map(c=>source.slice(c.from,c.to)),['o','f','f','i','c','e',' ','e\u0301',' ','$t$','中']);
  assert.deepEqual(mapped.stops.filter(s=>s.estimated).map(s=>s.pos),[2,3]);
  assert.ok(Math.abs(mapped.cells.at(-2).width-6000*CSS_PER_SP)<1e-10);
});

test('empty cells inherit verified native column bounds and the measured baseline of their row',()=>{
  const source='\\begin{tabular}{lcr}A & &B\\\\ &C& \\\\ \\end{tabular}';
  const doc=parse(source),[table]=doc.blocks;
  const project=(mid=35000)=>{
    const line={...row(30000,[['m','on',20000],glyph('A',22500,25000),glyph('B',42500,25000),
      glyph('C',mid,35000),['m','off',50000]]),h:12000,d:9000};
    return nativeRows({source,doc,spans:[span(source,5)],layout:update([page(1,line)],location(5,fragment(1,1,line)))});
  };
  const lines=project(32500);
  assert.deepEqual(lines.map(l=>l.part),table.rows.flat());
  for(const i of [1,3,5]){
    const line=lines[i],pos=table.rows.flat()[i].bodyFrom;
    assert.equal(line.cells.length,0);
    assert.equal(line.from,pos);
    assert.equal(line.to,pos);
    assert.equal(line.stops[0].pos,pos);
    assert.equal(line.base,lines[i===1?0:4].base);
    assert.ok(Math.abs(line.x-(20000+(i%3)*10000)*CSS_PER_SP)<1e-9);
    assert.ok(Math.abs(line.width-10000*CSS_PER_SP)<1e-9);
  }
  assert.ok(project().every(l=>l.cells.length),'mismatched geometry cannot manufacture empty cell targets');
});

test('blank table rows require a verified stride and a printed baseline',()=>{
  const source=String.raw`\begin{tabular}{lr}\hline A&B\\\hline & \\ & \\\hline\end{tabular}`;
  const rule=y=>['r',20000,y,20000,200];
  const project=(s=source,divider=30200,ink=[glyph('A',22500,27200),glyph('B',32500,27200)])=>{
    const line={...row(35500,[['m','on',20000],rule(20000),...ink,rule(divider),rule(50400),
      ['m','off',40000]]),h:15500,d:15100};
    return nativeRows({source:s,spans:[span(s,5)],layout:update([page(1,line)],location(5,fragment(1,1,line)))});
  };
  const lines=project();
  assert.equal(lines.length,6);
  for(const [i,base] of [27200,37400,47400].entries()){
    for(const cell of lines.slice(2*i,2*i+2))assert.ok(Math.abs(cell.base-base*CSS_PER_SP)<1e-9);
  }
  assert.equal(lines[4].stops[0].pos,source.lastIndexOf(' & '));
  assert.equal(lines[5].stops[0].pos,source.lastIndexOf('&')+1);
  assert.equal(project(source,30500).length,0,'nonuniform heights');
  assert.equal(project(source.replace('A&B',' & '),30200,[]).length,0,'no measured baseline');
  assert.equal(project(source.replace('A&B\\\\','A&B\\\\[3pt]')).length,0,'extra row spacing');
});

test('an all-math table row uses a measured glyph baseline, not the surrounding table baseline',()=>{
  const source='\\begin{tabular}{ll}$a$ & $b$\\end{tabular}';
  const line=row(30000,[['m','on',20000],['m','on',22000],glyph('a',22000,28000),['m','off',27000],
    ['m','on',34000],glyph('b',34000,28000),['m','off',39000],['m','off',41000]]);
  const layout=update([page(1,line)],location(2,fragment(1,1,line)));
  const mapped=nativeRows({source,spans:[span(source,2)],layout});
  assert.equal(mapped.length,2);
  assert.equal(mapped[1].base,28000*CSS_PER_SP);
  assert.equal(mapped[1].cells[0].atom.type,'math');
});

test('rtex supplies typed neighbours of a generated box without exposing its argument as prose',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:60000},async()=>{
  const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
  const source=String.raw`\documentclass{article}
\newcommand{\island}[1]{\mbox{#1#1}}
\begin{document}
Same \island{Same} Same

Plain \today text.
\end{document}
`;
  const host=await startRtex({source});
  try{
    const rows=nativeRows(await host.update(source));
    assert.equal(rows.length,2);
    for(const [i,macro] of ['\\island{Same}','\\today'].entries()){
      const line=rows[i];
      const box=line.cells.find(c=>c.atom?.type==='raw');
      assert.ok(box?.width>0);
      assert.equal(source.slice(box.from,box.to),macro);
      assert.equal(line.cells.at(-1).to,line.part.bodyTo);
      assert.equal(line.cells[0].from,line.part.bodyFrom);
      assert.ok(line.stops.every(s=>s.pos<=box.from||s.pos>=box.to));
    }
  }finally{await host.close();}
});

test('rtex streams edits to inline formulas and table cells before their matching full layouts',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:120000},async()=>{
  const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
  let source="\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nFirst words $x+1$ after.\n\nSecond words.\n\n\\begin{tabular}{ll}\nA & $x$ \\\\\nB & 42 \\\\\n\\end{tabular}\n\\end{document}\n";
  const host=await startRtex({source});
  try{
    const pages=new Map();
    let layout;
    function consume(event){
      if(event.event!=='LayoutUpdate')return;
      layout=event;
      for(const page of event.pages_changed)pages.set(page.page,page);
    }
    (await host.update(source)).events.forEach(consume);
    for(const [from,to,count] of [['x+1','x+2',1],['42','48',4],['$x$','$a$',4]]){
      source=source.replace(from,to);
      const events=[];
      let finish;
      const done=new Promise(resolve=>{finish=resolve;});
      function onEvent(event){
        events.push(event);
        if(event.event==='LayoutUpdate'&&event.convergence?.state!=='Converging')finish();
      }
      const update=await host.edit(source,{onEvent});
      update.events.forEach(onEvent);
      const timeout=setTimeout(finish,30000);
      await done;
      clearTimeout(timeout);
      const event=events.find(e=>e.event==='ParagraphUpdate');
      assert.ok(event,'missing paragraph update for '+from);
      const replacements=warmRows(event,layout,pages,editableRow);
      assert.ok(replacements);
      const input={source,sourceRevision:update.revision,spans:update.spans,pages};
      const early=nativeRows({...input,event,layout,replacements});
      assert.equal(early.length,count);
      assert.ok(early.some(l=>source.slice(l.from,l.to).includes(to)));
      events.forEach(consume);
      const final=nativeRows({...input,layout});
      assert.equal(final.length,6);
      for(const line of early){
        const after=final.find(l=>l.from===line.from);
        assert.ok(after);
        assert.deepEqual(line.stops.map(s=>s.pos),after.stops.map(s=>s.pos));
        assert.ok(Math.abs(line.base-after.base)<=64*CSS_PER_SP);
        line.stops.forEach((s,i)=>assert.ok(Math.abs(s.x-after.stops[i].x)<=64*CSS_PER_SP));
      }
    }
  }finally{await host.close();}
});
