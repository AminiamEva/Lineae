import assert from 'node:assert/strict';
import test from 'node:test';
import {editableRow,canPatchPdf,previewBounds,samePreviewOrigin,liveStrip,openingFonts,fontPrefetch} from '../apps/web/folio/eligible-row.mjs';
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
  const mixedRefs=String.raw`See \ref{first} and $x$ in \eqref{second}.`;
  const mathLine=row(40000,[['m','on',20000],glyph('x',20000,40000),['m','off',25000],
    ...ink('in(12).',25000,40000)]);
  const live=project(mixedRefs,row(30000,'See12and'),mathLine);
  assert.deepEqual(live.flatMap(l=>l.cells.filter(c=>c.atom).map(c=>mixedRefs.slice(c.from,c.to))),
    ['\\ref{first}','$x$','\\eqref{second}']);
  assert.deepEqual(project(refs,row(30000,'See1'),row(40000,'2and(12).')),[]);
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

test('numbered subsections exclude the hierarchical label from text',()=>{
  const source='\\subsection{结论}';
  const project=title=>{
    const line=row(20000,title);
    return nativeRows({source,spans:[span(source,0)],layout:update([page(1,line)],location(0,fragment(1,1,line)))});
  };
  assert.equal(text(project('4.7结论')[0]),'结论');
  assert.equal(project('4.7结论')[0].from,source.indexOf('结'));
  assert.deepEqual(project('4.7错误'),[]);
});

test('numeric references stay atomic in the prose sharing a list placement',()=>{
  const source='看图~\\ref{fig:x}所示\n\\begin{itemize}\\item 列表\\end{itemize}';
  const project=number=>{
    const lines=[row(20000,'看图'+number+'所示'),row(40000,'•列表')];
    return nativeRows({source,spans:[span(source,0)],layout:update([page(1,...lines)],location(0,fragment(1,1,...lines)))});
  };
  const [body,item]=project('12');
  assert.equal(text(body).trim().replace(/\s/g,''),'看图所示');
  const ref=body.cells.find(c=>c.kind==='raw');
  assert.equal(source.slice(ref.from,ref.to),'\\ref{fig:x}');
  assert.equal(text(item),'列表');
  assert.ok(!project('12错').some(r=>r.block.type==='paragraph'));
});

test('split formulas retain verified text on both sides without fabricating formula geometry',()=>{
  const source='测试$x+y$后文';
  const project=(last='后文')=>{
    const a=row(20000,[...ink('测试',20000,20000),['m','on',30000],...ink('x+',30000,20000)]);
    const b=row(40000,[glyph('y',20000,40000),['m','off',25000],...ink(last,25000,40000)]);
    return nativeRows({source,spans:[span(source,0)],layout:update([page(1,a,b)],location(0,fragment(1,1,a,b)))});
  };
  const rows=project();
  assert.deepEqual(rows.map(text),['测试','后文']);
  assert.equal(rows[1].from,source.indexOf('后'));
  assert.equal(rows[0].to,source.indexOf('$'));
  assert.deepEqual(project('后字'),[]);
});

test('a graphic with a caption uses only the uniquely placed raster line',()=>{
  const source='\\begin{figure}[H]\\centering\\caption{Title}\\includegraphics{a.png}\\end{figure}';
  const caption=row(20000,'Figure1Title');
  const image=row(110000,[['i',1,20000,80000,40000,30000]]);
  const load=(...lines)=>nativeRows({source,spans:[span(source,0)],
    layout:update([page(1,...lines)],location(0,fragment(1,1,...lines)))});
  assert.equal(load(caption,image)[0].width,40000*CSS_PER_SP);
  const labelled=load(image,caption);
  assert.equal(labelled[0].block.path,'a.png');
  const body=labelled.find(l=>l.part.type==='caption');
  assert.equal(text(body),'Title');
  assert.equal(body.from,source.indexOf('Title'));
  assert.equal(load(image,row(20000,'Figure1Other')).length,1);
  assert.deepEqual(load(image,image),[]);
});

test('numeric arraystretch leaves the four table cells addressable beside a caption',()=>{
  const source='\\begin{table}[H]\\centering\\renewcommand{\\arraystretch}{0.7}\\caption{Title}'+
    '\\begin{tabular}{ll}a&b\\\\c&d\\end{tabular}\\end{table}';
  const caption=row(20000,'Table1Title');
  const tab={...row(120000,[['m','on',20000],glyph('a',20000,115000),glyph('b',50000,115000),
    glyph('c',20000,125000),glyph('d',50000,125000),['m','off',60000]]),h:11000,d:9000};
  const lines=[caption,tab];
  const rows=nativeRows({source,spans:[span(source,0)],
    layout:update([page(1,...lines)],location(0,fragment(1,1,...lines)))});
  assert.deepEqual(rows.map(text),['Title','a','b','c','d']);
  assert.equal(rows[0].part.type,'caption');
});

test('a registered PDF can keep a diagram while replacing a separate exact native page',()=>{
  const views=[{dl:{}},{dl:{}}],full={registered:true,views};
  const pages=new Map([[1,{exact:false,dl:views[0].dl}],[2,{exact:true,dl:views[1].dl}]]);
  const changes=new Map([[2,new Map()]]);
  assert.ok(canPatchPdf(full,pages,changes));
  assert.ok(!canPatchPdf(full,pages,null));
  assert.ok(!canPatchPdf({...full,registered:false},pages,changes));
  assert.ok(!canPatchPdf(full,pages,new Map([[1,new Map()]])));
  pages.get(2).dl={};
  assert.ok(!canPatchPdf(full,pages,changes));
});

test('provisional paragraph clipping respects the old column and page boundary',()=>{
  const row={x:20,w:100,y:78,h:8,d:2,items:[['g']]};
  const view={width:160,height:120,dl:{lines:[row]}};
  const box=finish=>previewBounds(view,1,20,100,45,finish);
  assert.deepEqual(box(74),{left:20,width:100,start:45,finish:80});
  assert.equal(box(99),undefined);
  row.x=19;
  assert.equal(box(74),undefined);
  row.x=20;
  row.items=[['i']];
  assert.equal(box(74),undefined);
  assert.ok(box(60));
});

test('a preview across interrupted passes requires the exact same physical anchor',()=>{
  const version=n=>({source_revision:n,layout_version:n,context_revision:n,engine_generation:1});
  const pass=n=>({layout:{versions:version(n),placements:[{par_id:4,
    fragments:[{page:1,xs:[51],baselines:[72],approximate:false}]}]},
    pages:new Map([[1,{exact:true,dl:{page_width:400,page_height:600}}]])});
  const frame={...pass(1),previewBase:pass(2),event:{context_stale:false,par_id:4,
    versions:{...version(2),source_revision:3}}};
  assert.ok(samePreviewOrigin(frame));
  for(const edit of [
    f=>f.event.context_stale=true,
    f=>f.event.versions.engine_generation++,
    f=>f.event.versions.context_revision++,
    f=>f.previewBase.pages.get(1).exact=false,
    f=>f.previewBase.pages.get(1).dl.page_width++,
    f=>f.previewBase.layout.placements[0].fragments[0].baselines[0]++,
    f=>f.previewBase.layout.placements[0].fragments[0].approximate=true,
    f=>f.previewBase.layout.placements[0].fragments.push({}),
  ]){
    const copy=structuredClone(frame);
    edit(copy);
    assert.equal(samePreviewOrigin(copy),false);
  }
});

test('live PDF strips cannot erase adjacent lines, shifted baselines or page graphics',()=>{
  const row={x:10,y:25,w:80,h:8,d:2};
  const dl={page_width:100,page_height:120,lines:[row,{...row,y:40}]};
  const replacement={line:{...row,x:0,y:8,d:3},dx:10,dy:17};
  const strip=()=>liveStrip(dl,new Map([[0,replacement]]),1);
  assert.deepEqual(strip(),{left:9,width:82,start:16,finish:29});
  replacement.dy++;
  assert.equal(strip(),undefined);
  replacement.dy--;
  dl.lines[1].y=36;
  assert.equal(strip(),undefined);
  dl.lines[1].y=40;
  dl.other=[['i']];
  assert.equal(strip(),undefined);
  dl.other=[['g',3,23,null,12,24]];
  assert.equal(strip(),undefined);
});

test('opening a registered PDF prioritizes its main text fonts, leaving other faces available on demand',()=>{
  const fonts={1:{filename:'text'},2:{filename:'song'},3:{filename:'kai'},4:{name:'cmr10'},5:{filename:'other'}};
  const dl={fonts,lines:[{items:[['g',1,65],['g',2,20225],['g',3,20224],['g',2,20226],['g',4,98]]}]};
  assert.deepEqual(openingFonts(dl),{faces:[fonts[1],fonts[2]],typeOne:[fonts[4]]});
  assert.equal(dl.fonts[3].filename,'kai');
});

test('prefetch shares the lookup limit across pages and isolates failed optional fonts',async()=>{
  const fonts=Array.from({length:7},(_,i)=>({name:'math'+i}));
  const items=fonts.map((_,i)=>['g',i,70]);
  const dl={fonts,lines:[{items:[...items,items[5],items[5],items[2]]}]};
  const started=[],release=[];
  const prime=fontPrefetch(face=>new Promise((resolve,reject)=>{
    started.push(face.name);
    release.push(face.name==='math5'?reject:resolve);
  }));
  prime(dl);prime(dl);
  assert.deepEqual(started,['math5','math2','math0']);
  while(release.length){
    release.shift()();
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(release.length<=3);
  }
  assert.equal(new Set(started).size,7);
  assert.equal(started.length,7);
});

test('repeated paragraphs separated by displays bind only to ordered rtex paragraph records',()=>{
  const source=String.raw`Same

\[x\]

Same

\[y\]

Same`;
  const rows=['Same','x','Same','y','Same'].map((t,i)=>({
    ...row(20000+i*30000,t),par:i%2?0:i+10,unit:1,i:1,row:i+1
  }));
  const mapped=()=>nativeRows({source,spans:[span(source,1)],
    layout:update([page(1,...rows)],location(1,fragment(1,1,...rows)))})
    .filter(l=>l.block.type==='paragraph');
  const middle=mapped().find(l=>l.from===source.indexOf('Same',1));
  assert.ok(middle);
  assert.ok(Math.abs(middle.base-rows[2].y*CSS_PER_SP)<1e-8);
  rows[2].unit=3;
  assert.ok(!mapped().some(l=>l.from===middle.from));
  rows[2].unit=1;rows[2].items=ink('Else',rows[2].x,rows[2].y);
  assert.ok(!mapped().some(l=>l.from===middle.from));
});

test('verbatim tokens stay protected while both literal flanks are verified',()=>{
  const source='Use \\verb|%| or \\verb|\\%| here';
  const line=row(30000,'Use%or\\%here');
  const read=()=>nativeRows({source,spans:[span(source,1)],
    layout:update([page(1,line)],location(1,fragment(1,1,line)))});
  const [mapped]=read();
  assert.equal(mapped.cells.filter(c=>c.atom).length,2);
  for(const {atom} of mapped.cells.filter(c=>c.atom))
    assert.ok(!mapped.stops.some(s=>s.pos>atom.from&&s.pos<atom.to));
  line.items=ink('Use%or\\!here',line.x,line.y);
  assert.deepEqual(read(),[]);
});

test('a contents heading cannot take the previous paragraph out of its source span',()=>{
  const source='Keywords here\n\\tableofcontents';
  const line=row(30000,'Keywordshere');
  const [mapped]=nativeRows({source,spans:[span(source,1,0,source.indexOf('\\'))],
    layout:update([page(1,line)],location(1,fragment(1,1,line)))});
  assert.equal(mapped.to,'Keywords here'.length);
});

test('a run-in title verifies the start of the line without exposing its source as body text',()=>{
  const source='\\paragraph{Title.}Body words';
  const line=row(30000,'Title.Bodywords');
  const project=()=>nativeRows({source,spans:[span(source,1)],
    layout:update([page(1,line)],location(1,fragment(1,1,line)))});
  const [body]=project();
  assert.equal(body.from,source.indexOf('Body'));
  assert.equal(text(body),'Body words');
  assert.ok(body.stops.every(stop=>stop.pos>=body.from));
  line.items=ink('Other.Bodywords',line.x,line.y);
  assert.deepEqual(project(),[]);
});

test('compressed punctuation leaves a zero-width source space before the next glyph',()=>{
  const source='好， 又';
  const a=row(20000,[...ink('好，',20000,20000),glyph('又',29500,20000)]);
  const project=()=>nativeRows({source,spans:[span(source,1)],
    layout:update([page(1,a)],location(1,fragment(1,1,a)))});
  const [line]=project();
  assert.equal(text(line),source);
  assert.equal(line.cells[2].width,0);
  assert.equal(line.cells[2].x,line.cells[3].x);
  a.items[2][4]=24000;
  assert.deepEqual(project(),[]);
});

test('nested math and a terminal citation can bracket one broken formula without granting its interior',()=>{
  const source='开始$x$继续$y$后文见\\cite[第 3 章]{book}。';
  const a=row(20000,[...ink('开始',20000,20000),['m','on',30000],['m','on',30000],
    glyph('x',30000,20000),['m','off',35000],['m','off',35000],...ink('继续',35000,20000)]);
  const project=postnote=>{
    const b=row(40000,[glyph('y',20000,40000),['m','off',25000],...ink(postnote,25000,40000)]);
    return nativeRows({source,spans:[span(source,1)],
      layout:update([page(1,a,b)],location(1,fragment(1,1,a,b)))});
  };
  const lines=project('后文见[2,第3章]。');
  assert.deepEqual(lines.map(text),['开始继续','后文见。']);
  assert.equal(lines[0].to,source.indexOf('$y$'));
  assert.equal(lines[1].from,source.indexOf('后'));
  assert.deepEqual(project('后文见[2,第4章]。'),[]);
  assert.deepEqual(project('其他见[2,第3章]。'),[]);
});

test('abstract heading has no caret and body needs a complete glyph match',()=>{
  const source='\\begin{abstract}\r\n  摘要正文\r\n\\end{abstract}';
  const title={...row(20000,'摘要'),par:1},body={...row(40000,'摘要正文'),par:2};
  const load=b=>nativeRows({source,spans:[span(source,1)],
    layout:update([page(1,title,b)],location(1,fragment(1,1,title,b)))});
  const lines=load(body);
  assert.deepEqual(lines.map(text),['摘要正文']);
  assert.equal(lines[0].from,source.indexOf('摘要正文'));
  assert.equal(lines[0].to,source.indexOf('正文')+2);
  assert.deepEqual(load({...body,items:ink('摘要正误',20000,40000)}),[]);
});

test('theorem titles and labels stay outside the editable range',()=>{
  const source='\\begin{definition}[标题]\\label{def:test}\n正文\n\\end{definition}';
  const a=row(20000,[['c',0],...ink('定义1.1(标题).',20000,20000),['c',0],...ink('正文',90000,20000)]);
  const lines=nativeRows({source,spans:[span(source,1)],layout:update([page(1,a)],location(1,fragment(1,1,a)))});
  assert.deepEqual(lines.map(text),['正文']);
  assert.equal(lines[0].from,source.indexOf('正文'));
  assert.ok(lines[0].x>=89999*CSS_PER_SP);
});

test('a split formula can have a single verified punctuation mark after it',()=>{
  const source='验证公式$x+y$。';
  const a=row(20000,[...ink('验证公式',20000,20000),['m','on',40000],...ink('x+',40000,20000)]);
  const b=row(40000,[glyph('y',20000,40000),['m','off',25000],glyph('。',25000,40000)]);
  const rows=nativeRows({source,spans:[span(source,0)],layout:update([page(1,a,b)],location(0,fragment(1,1,a,b)))});
  assert.deepEqual(rows.map(text),['验证公式','。']);
});

test('TeX apostrophes and line-end hyphenation keep referenced prose editable',()=>{
  const source="See~\\ref{tab:a} and~\\eqref{eq:b}. I don't forget.";
  const lines=[row(50000,'See1and(1.5).Idon’tfor-'),row(80000,'get.')];
  const load=()=>nativeRows({source,sourceSpans:{'main.tex':[span(source,1)]},
    event:update([page(1,...lines)],location(1,fragment(1,1,...lines)))});
  const mapped=load();
  assert.equal(mapped.length,2);
  assert.equal(mapped.at(-1).to,source.length);
  assert.ok(mapped[0].cells.some(c=>c.from===source.indexOf("'")&&c.to===c.from+1));
  lines[1]=row(80000,'got.');
  assert.equal(load().length,0);
});

test('edge labels are outside the MathLive edit range, including CRLF',()=>{
  for(const [head,end] of [['\\label{eq:a}\r\n  ',''],['','  \\label{eq:b}\r\n']]){
    const source='\\begin{equation}'+head+'x+y'+end+'\\end{equation}';
    const [b]=parse(source).blocks;
    assert.equal(source.slice(b.bodyFrom,b.bodyTo),'x+y');
    assert.equal(source.slice(0,b.bodyFrom)+'z'+source.slice(b.bodyTo),source.replace('x+y','z'));
  }
});
