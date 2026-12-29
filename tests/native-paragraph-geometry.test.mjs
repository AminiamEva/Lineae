import {compareProseBreaks} from '../apps/web/src/typesetting/rtex/compare-prose-breaks.mjs';
import {nativeProseLinePlan} from '../apps/web/src/typesetting/rtex/prose-line-plan.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';
import {sourceOnlyRegions} from '../apps/web/src/typesetting/rtex/source-only.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {mergeProseDecorations} from '../apps/web/src/typesetting/paragraph-layout.js';
import {richSourceMap,bindRichSpans} from '../apps/web/src/typesetting/rtex/rich-source-map.mjs';
import {paragraphFrame,paragraphHit,paragraphLineEdge,paragraphSelectionRows} from '../apps/web/src/typesetting/rtex/paragraph-geometry.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {changedTextblocks} from '../apps/web/src/editor/changed-textblocks.mjs';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {sourceProjection,requiresSourceProjection,richSourceChanges,standaloneParagraphDraft,structuralProseDraft} from '../apps/web/src/editor/source-sync.js';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {projectDocumentEdits} from '../apps/web/src/project/include-document.mjs';
import {ctexEditStyle} from '../apps/web/src/typesetting/rtex/ctex-edit-style.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';
import {StandaloneSourceHistory} from '../apps/web/src/editor/standalone-source-history.mjs';

test('asynchronous native line breaks stay exact across physical page boundaries',()=>{
  const row=(page,baseline)=>({page,baseline,left:.1,right:.5,glyphs:[{char:'x'}],rules:[]});
  const rows=[row(1,.8),row(2,.1),row(2,.2)];
  const entry={position:0,text:'abc def ghi'};
  const stops=new Map(rows.map((row,index)=>[4*index,{row}]));
  const box=(from,to)=>({type:'box',from,to,width:10000*CSS_PER_SP});
  const glue=(from,to)=>({type:'glue',from,to,width:1000*CSS_PER_SP,stretch:20000*CSS_PER_SP});
  const items=[box(1,2),glue(2,3),box(3,4),glue(4,5),box(5,6),glue(6,7),box(7,8),glue(8,9),box(9,12),{type:'penalty',width:0}];
  const page=(width,height,exact=true)=>({exact,dl:{page_width:width,page_height:height}});
  const pages=new Map([[1,page(60000,80000)],[2,page(70000,100000)]]);
  const plan=nativeProseLinePlan({entry,rows,stops},pages,items);
  assert.deepEqual(plan.lines.map(({start,end})=>[start,end]),[[0,3],[4,7],[8,9]]);
  assert.ok(Math.abs(plan.lines[0].ratio-.15)<1e-8);
  assert.ok(Math.abs(plan.lines[1].ratio-.35)<1e-8);
  assert.equal(plan.lineHeight,10000*CSS_PER_SP);
  pages.set(2,page(70000,100000,false));
  assert.equal(nativeProseLinePlan({entry,rows,stops},pages,items),null);
});

test('a break after an authored hyphen adds no second glyph and honours a forbidden break',()=>{
  const row=(glyph,baseline)=>({page:1,baseline,left:.1,right:.5,glyphs:[{char:glyph}],rules:[]});
  const rows=[row('-',.1),row('b',.2)];
  const stops=new Map([[0,{row:rows[0]}],[2,{row:rows[1]}]]);
  const pages=new Map([[1,{exact:true,dl:{page_width:60000,page_height:80000}}]]);
  const item={type:'penalty',from:3,to:3,width:0,cost:50,hyphen:true,explicit:true};
  const box=from=>({type:'box',from,to:from+1,width:10000*CSS_PER_SP});
  const plan=(token,text='a-b')=>nativeProseLinePlan({entry:{position:0,text},rows,stops},pages,
    [box(1),box(2),token,box(3),{type:'penalty',width:0}]);
  assert.deepEqual(plan(item)?.lines.map(({start,end})=>[start,end]),[[0,2],[3,4]]);
  assert.equal(plan({...item,cost:10000}),null);
  assert.equal(plan({...item,explicit:false}),null);
  assert.equal(plan(item,'axb'),null);
  assert.equal(plan({...item,explicit:false},'axb')?.lines.length,2);
});

test('only uniform complete and converged shipouts supply physical paper',()=>{
  const layout={compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:2};
  const page={dl:{page_width:600*65536,page_height:840*65536}};
  const pages=new Map([[1,page],[2,page]]);
  const paper=(event=layout,warm)=>paragraphFrame(event,pages,new Map([[1,{}]]),warm).paper;
  assert.deepEqual(paper(),{width:600,height:840});
  assert.equal(paper(layout,{}),null);
  assert.equal(paper({...layout,convergence:{state:'Converging'}}),null);
  pages.set(2,{dl:{page_width:840*65536,page_height:600*65536}});
  assert.equal(paper(),null);
  pages.delete(2);
  assert.equal(paper(),null);
});
test('only verified in-line math boundaries contribute one editable offset on full prose frames',()=>{
  const node=prose.nodes.paragraph.create(null,[
    prose.text('A '),prose.nodes.math.create({latex:'x^2'}),prose.text(' B')]);
  const entry={node,position:0,element:{},start:0,end:9,text:null};
  const owners=(groupProse=true,entries=[entry])=>bindRichSpans(new Map([['main.tex',entries]]),
    {'main.tex':[{id:1,kind:'Body',range:{start:0,end:30}}]},{groupProse});
  assert.equal(owners(false).get(1).text,null);
  assert.equal(owners(true,[entry,{...entry,start:10,end:18}]).get(1),null);
  const placements=[{par_id:1,fragments:[{page:1,first_line:1,last_line:2,xs:[10,10],baselines:[20,120]}]}];
  const glyph=(char,x,y)=>['g',1,char.codePointAt(0),0,x,y,5];
  const on=['m','on',25],off=['m','off',38],ink=[glyph('x',25,20),glyph('2',32,16)];
  const mapped=(math,second=[])=>{
    const lines=[{x:10,y:20,w:28,h:9,d:3,items:[glyph('A',10,20),...math]},
      {x:10,y:120,w:10,h:9,d:3,items:[...second,glyph('B',10,120)]}];
    const pages=new Map([[1,{exact:true,dl:{page_width:100,page_height:160,lines}}]]);
    const paragraph=paragraphFrame({placements},pages,owners()).byPosition.get(0);
    assert.equal(lines[0].items.length,math.length+1);
    return paragraph;
  };
  const aligned=mapped([on,...ink,off]);
  assert.equal(aligned.stops?.get(2)?.x,.25);
  assert.equal(aligned.stops?.get(3)?.x,.38);
  assert.equal(aligned.stops?.get(4)?.row,aligned.rows[1]);
  assert.equal(aligned.stops?.get(5)?.x,.15);
  assert.equal(mapped([on,...ink],[off]).stops,null);
  for(const bad of [ink,[on,...ink], [...ink,off],[on,...ink,['m','off',20]],
      [on,...ink,off,off],[on,...ink,off,on,...ink,off],[on,['i',1,25,20,13,10],off],
      [on,...ink,off,glyph('C',43,20)]])assert.equal(mapped(bad).stops,null);
  assert.equal(entry.text,null);
});

test('a side caption in the wrap anchor row never becomes paragraph text',()=>{
  const glyph=(char,x,y)=>['g',1,char.codePointAt(0),0,x,y,10,0];
  const body=[glyph('A',10,20),glyph('B',25,20)];
  const caption=[['i',1,80,25,15,35],glyph('C',80,75)];
  const entry={position:0,element:{},text:'AB',node:{type:{name:'paragraph'}}};
  const placements=[{par_id:1,fragments:[{page:1,first_line:1,last_line:1,xs:[10],baselines:[20]}]}];
  const mapped=items=>{
    const lines=[{x:10,y:20,w:55,h:9,d:3,items}];
    const pages=new Map([[1,{exact:true,dl:{page_width:100,page_height:140,lines}}]]);
    return paragraphFrame({placements},pages,new Map([[1,entry]])).byPosition.get(0);
  };
  const anchor=mapped([...caption,...body]);
  assert.equal(anchor.stops?.get(2)?.x,.35);
  assert.equal(anchor.rows[0].right,.35);
  const ambiguous=mapped([...caption,...body,glyph('C',40,20)]);
  assert.equal(ambiguous.stops,null);
  assert.equal(ambiguous.rows[0].right,.9);
  assert.equal(mapped([...caption,...body,glyph('C',40,75)]).stops,null);
  assert.equal(mapped([glyph('C',80,75),...body]).stops,null);
});

test('line comparison distinguishes consecutive baselines with overlapping font boxes',()=>{
  const rows=[{},{}];
  const entry={text:'AB CD',position:0,element:{}};
  const stops=new Map([[0,{row:rows[0]}],[3,{row:rows[1]}]]);
  const frame={byElement:new Map([[entry.element,{entry,stops}]])};
  const check=breakAt=>compareProseBreaks(frame,{dom:{contains:()=>true},coordsAtPos(pos){
    const top=pos-1>=breakAt?16:0;
    return {top,bottom:top+19};
  }});
  assert.deepEqual(check(3),{paragraphs:1,lines:2,difference:null});
  for(const wrong of [1,4,5])assert.ok(check(wrong).difference);
});

test('a TikZ fallback page still supplies verified line breaks outside its drawing',()=>{
  const glyphs=(text,y)=>Array.from(text,(char,index)=>['g',1,char.codePointAt(0),0,
    10000+index*4000,y,4000,0]);
  const rows=[
    {x:10000,y:20000,h:7000,d:1000,items:glyphs('alpha',20000)},
    {x:10000,y:32000,h:7000,d:1000,items:glyphs('beta',32000)},
    {x:10000,y:44000,h:7000,d:1000,items:[['l',1,'q'],['l',1,'Q']]},
  ];
  const dl={page_width:100000,page_height:120000,flags:{literal:2},lines:rows};
  const pages=new Map([[1,{exact:false,dl}]]);
  const placements=[{par_id:21,fragments:[{page:1,first_line:1,last_line:2,
    xs:[10000,10000],baselines:[20000,32000],approximate:false}]}];
  const entry={element:{},position:0,text:'alpha beta'};
  const owners=new Map([[21,entry]]);
  const items=[
    {type:'box',from:1,to:6,width:20000*CSS_PER_SP},
    {type:'glue',from:6,to:7,width:3000*CSS_PER_SP,stretch:2000*CSS_PER_SP},
    {type:'box',from:7,to:11,width:16000*CSS_PER_SP},
    {type:'penalty',width:0},
  ];
  const extract=current=>nativeProseLinePlan(paragraphFrame({placements},current,owners).byPosition.get(0),current,items);
  assert.equal(extract(pages)?.lines[0].end,1);
  const unsafe=new Map([[1,{exact:false,dl:{...dl,lines:[
    {...rows[0],items:[...rows[0].items,['l',1,'q']]},...rows.slice(1),
  ]}}]]);
  assert.equal(extract(unsafe),null);
  const unknown=new Map([[1,{exact:false,dl:{...dl,flags:{...dl.flags,special:1}}}]]);
  assert.equal(extract(unknown),null);
});
test('a verified line decoration survives multiple predictive updates for the same document',()=>{
  const schema=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'text*'},text:{}}});
  const first=schema.node('paragraph',null,schema.text('Alpha beta'));
  const second=schema.node('paragraph',null,schema.text('Another paragraph'));
  const doc=schema.node('doc',null,[first,second]);
  const boundary=first.nodeSize;
  const widget=(position,key)=>Decoration.widget(position,()=>null,{key});
  const proof={ranges:[[0,boundary]],entries:[widget(7,'verified-break')]};
  const firstPrediction=DecorationSet.create(doc,[widget(4,'first-guess'),widget(boundary+3,'untouched')]);
  const secondPrediction=DecorationSet.create(doc,[widget(5,'second-guess'),widget(boundary+4,'next')]);
  const keys=set=>set.find().map(decoration=>decoration.spec.key).sort();
  assert.deepEqual(keys(mergeProseDecorations(doc,firstPrediction,proof)),['untouched','verified-break']);
  assert.deepEqual(keys(mergeProseDecorations(doc,secondPrediction,proof)),['next','verified-break']);
});
test('consecutive authored blank lines survive source writeback and accept text independently',()=>{
  const source='% keep\r\n\\begin{document}\r\nFirst.\r\n\r\nLast.\r\n\\end{document}\r\n';
  const read=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)});
  const original=read(source);
  const blank={type:'paragraph',attrs:{blankLine:true},content:[]};
  const before={...original,content:[original.content[0],blank,blank,original.content[1]]};
  const draft=structuralProseDraft(source,original,before)?.draft;
  assert.equal(draft,source.replace('Last.','\\strut{}\r\n\r\n\\strut{}\r\n\r\nLast.'));
  assert.deepEqual(read(draft),before);
  const after={...before,content:before.content.map((node,i)=>i===2
    ? {...node,content:[{type:'text',text:'Here'}]} : node)};
  const typed=standaloneParagraphDraft(draft,sourceProjection(draft,before),JSON.stringify(before),before,after,2);
  assert.equal(typed?.draft,draft.replace('\\strut{}\r\n\r\nLast.','Here\r\n\r\nLast.'));

  const fewer={...before,content:[original.content[0],blank,original.content[1]]};
  const deleted=structuralProseDraft(draft,before,fewer);
  assert.ok(deleted);
  assert.deepEqual(read(deleted.draft),fewer);

  const gap={type:'paragraph'};
  const withGap={...original,content:[original.content[0],gap,original.content[1]]};
  const changes=richSourceChanges(sourceProjection(source,withGap),before);
  assert.ok(changes);
  assert.equal(changes.reduceRight((value,{from,to,insert})=>value.slice(0,from)+insert+value.slice(to),source),draft);
  const opened={...before,content:[original.content[0],blank,blank,gap,original.content[1]]};
  const repeated=structuralProseDraft(source,withGap,opened);
  assert.equal(repeated?.draft,draft);
  const typedAtGap={...opened,content:[...opened.content.slice(0,3),
    {type:'paragraph',content:[{type:'text',text:'Next'}]},original.content[1]]};
  assert.equal(standaloneParagraphDraft(draft,repeated.projection,JSON.stringify(opened),opened,typedAtGap,3)?.draft,
    draft.replace('Last.','Next\r\n\r\nLast.'));
});

test('spaces typed in a blank line keep their own source range',()=>{
  const source='\\begin{document}\r\nFirst.\r\n\r\n \r\n\r\nLast~line.\r\n\\end{document}\r\n';
  const original=parseDocument(source).blocks.flatMap(importBlocks);
  const doc=text=>({type:'doc',content:[original[0],{
    type:'paragraph',...(text?{content:[{type:'text',text}]}:{}),
  },original[1]]});
  let before=doc(''),draft=source,projection=sourceProjection(source,before);
  for(const text of [' ','  ','  F','  ','']){
    const after=doc(text);
    const result=standaloneParagraphDraft(draft,projection,JSON.stringify(before),before,after,1);
    assert.ok(result?.projection,JSON.stringify(text));
    assert.equal(result.draft,text?source.replace('Last~line.',text+'\r\n\r\nLast~line.'):source);
    ({draft,projection}=result);
    before=after;
  }
});

test('owned glyphless lines have separate physical caret stops',()=>{
  const first={element:{},text:'',node:{type:{name:'paragraph'},attrs:{blankLine:true}}};
  const second={...first,element:{}};
  const lines=[40000,54000].map(y=>({x:20000,y,h:10000,d:2000,items:[]}));
  const placements=lines.map((row,i)=>({par_id:i+1,fragments:[
    {page:1,first_line:1,last_line:1,xs:[row.x],baselines:[row.y]},
  ]}));
  const frame=paragraphFrame({placements},new Map([[1,{dl:{lines,page_width:100000,page_height:100000}}]]),
    new Map([[1,first],[2,second]]));
  assert.equal(frame.byElement.get(first.element).stops.get(0).y,.4);
  assert.equal(frame.byElement.get(second.element).stops.get(0).y,.54);
  assert.equal(paragraphHit(frame,1,.2,.5)?.element,second.element);
});

test('the imported Fandol article uses the same editing line and indent as the generated preamble',()=>{
  const article='\\documentclass{article}\n';
  const generated='\\PassOptionsToPackage{fontset=fandol}{ctex}\n\\usepackage{ctex}';
  const standard={font:'10.5pt',line:'16.38pt',indent:'21pt',section:'15pt'};
  assert.deepEqual(ctexEditStyle(DEFAULT_DOCUMENT_SOURCE),standard);
  for(const declaration of [generated,'\\usepackage[fontset=fandol]{ctex}',
    '\\RequirePackage[UTF8, fontset = fandol]{ctex}', '\\usepackage[fontset={fandol}]{ctex}',
    '\\PassOptionsToPackage{fontset={fandol}}{ctex}\\usepackage{ctex}']){
    assert.deepEqual(ctexEditStyle(article+declaration),standard);
  }
  for(const declaration of ['\\usepackage[fontset=windows]{ctex}', '\\usepackage[fontset=fandol]{other}\\usepackage{ctex}',
    generated+'\n\\setCJKmainfont{SimSun}', '\\usepackage[scheme=plain,fontset=fandol]{ctex}',
    '% \\usepackage[fontset=fandol]{ctex}', '\\PassOptionsToPackage{fontset=windows}{ctex}\n'+generated]){
    assert.equal(ctexEditStyle(article+declaration),null);
  }
});

const schema=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'text*'},text:{}}});
const prose=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'inline*'},text:{group:'inline'},
  math:{inline:true,group:'inline',attrs:{latex:{},display:{default:false},delimiter:{default:'$'}}},
  cite:{inline:true,group:'inline',attrs:{key:{},command:{},starred:{},sourceCommand:{}}},
  hardBreak:{inline:true,group:'inline'}
},marks:{italic:{}}});
const p=text=>schema.nodes.paragraph.create(null,text?schema.text(text):null);
test('grouped undo and redo restore the exact authoring bytes, including after a history branch or eviction',()=>{
  const history=new StandaloneSourceHistory();
  const [a,b,c,d,e]=['a','b','c','d','e'].map(text=>schema.nodes.doc.create(null,p(text)));
  const move=(before,after,from,to,source,replay=false)=>history.transition(
    {depth:from,source,snapshot:JSON.stringify(before.toJSON())},before,after,to,replay);
  const raw='a\r\n% author spelling\r\n';
  move(a,b,0,1,raw);
  move(b,c,1,1,'intermediate');
  assert.equal(move(c,a,1,0,'final c',true),raw);
  assert.equal(move(a,c,0,1,raw,true),'final c');
  assert.equal(move(c,a,1,0,'final c',true),raw);
  move(a,d,0,1,raw);
  assert.equal(history.matches(1,c),false,'a new edit discards the old redo branch');
  move(d,b,1,2,'d source');
  move(b,c,2,3,'b source');
  move(c,e,3,2,'c source'); // The history plugin evicted its oldest two events.
  assert.equal(move(e,c,2,1,'e source',true),'c source');
  assert.equal(move(c,b,1,0,'c source',true),'b source');
  assert.equal(move(b,d,0,1,'b source',true),undefined,'a different target document cannot use stored bytes');
  history.clear();
  assert.equal(history.matches(0,b),false);
});
const file='main.tex';
test('a custom label, a discretionary hyphen and a continuation paragraph keep separate native hits',()=>{
  const entries=[{text:'international',hasLabel:true,customLabel:true},{text:'More',hasLabel:false}]
    .map((entry,position)=>({...entry,element:{},position}));
  const lines=['Note:inter-','national','More'].map((text,i)=>{
    const y=600+i*200;
    return {x:100,y,h:90,d:20,items:Array.from(text,(c,j)=>['g',1,c.codePointAt(0),null,100+j*70,y,65])};
  });
  const fragments=[{page:1,first_line:1,last_line:3,xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)}];
  const frame=paragraphFrame({placements:[{par_id:1,fragments}]},new Map([[1,{dl:{lines,page_width:3000,page_height:3000}}]]),
    new Map([[1,{listParagraphs:entries}]]));
  const first=frame.byElement.get(entries[0].element);
  assert.equal(first.rows.length,2);
  assert.equal(first.rows[0].glyphs[0].char,'i');
  assert.ok(first.stops.get(5).upstream);
  const markerHit=paragraphHit(frame,1,first.rows[0].markerLeft,first.rows[0].baseline);
  assert.equal(markerHit.element,entries[0].element);
  assert.equal(markerHit.offset,0);
  assert.equal(frame.byElement.get(entries[1].element).rows.length,1);
});
test('inline math in one item does not remove the verified caret rows on either side',()=>{
  const entries=['Alpha',null,'Omega'].map((text,position)=>({text,position,element:{},hasLabel:true}));
  const lines=['1.Alpha','2.x','+y','3.Omega'].map((s,i)=>{
    const y=200+100*i;
    return {x:0,y,h:50,d:10,items:Array.from(s,(c,j)=>['g',1,c.codePointAt(0),null,j*45,y,40])};
  });
  const fragments=[{page:1,first_line:1,last_line:4,xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)}];
  const frame=paragraphFrame({placements:[{par_id:1,fragments}]},new Map([[1,{dl:{lines,page_width:1000,page_height:1000}}]]),
    new Map([[1,{listParagraphs:entries}]]));
  assert.deepEqual([...frame.byPosition.keys()],[0,2]);
  assert.equal(frame.byPosition.get(2).stops.get(0).y,.5);
});
test('a number-only list item preserves ownership of the surrounding Chinese text',()=>{
  const entries=['好','','坏','好'].map((text,position)=>({element:{},text,position,hasLabel:true}));
  const lines=entries.map(({text},index)=>{
    const y=1000+index*500;
    return {x:100,y,h:100,d:25,items:Array.from((index+1)+'.'+text,(c,i)=>
      ['g',1,c.codePointAt(0),null,100+i*100,y,90])};
  });
  const fragments=[{page:1,first_line:1,last_line:4,xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)}];
  const frame=paragraphFrame({placements:[{par_id:1,fragments}]},new Map([[1,{dl:{lines,page_width:5000,page_height:5000}}]]),
    new Map([[1,{listParagraphs:entries}]]));
  for(const entry of entries.filter(e=>e.text)){
    assert.equal(frame.byElement.get(entry.element)?.rows[0].glyphs[0].char,entry.text);
    assert.ok(frame.byElement.get(entry.element)?.stops.has(1));
  }
});
test('the paper maps canonically equivalent glyphs back to authored grapheme offsets across sheets',()=>{
  for(const [text,drawn,offsets,texPunctuation] of [['e\u0301好','é好',[0,2,3]],['é好','e\u0301好',[0,1,2]],
      ['e\u0301好','e\u0301好',[0,2,3]],['😀好','😀好',[0,2,3]],
      ['``好','“好',[0,2,3],true],['“好','“好',[0,1,2],true],['---好','—好',[0,3,4],true]]){
    const entry={element:{},text,texPunctuation};
    const characters=Array.from(drawn);
    const fragments=[],pages=new Map();
    for(const [index,chars] of [characters.slice(0,-1),characters.slice(-1)].entries()){
      const page=index+1;
      const items=chars.map((c,i)=>['g',1,c.codePointAt(0),0,10+10*i,100,10]);
      pages.set(page,{dl:{page_width:100,page_height:200,lines:[{x:10,y:100,h:10,d:2,items}]}});
      fragments.push({page,first_line:page,last_line:page,xs:[10],baselines:[100]});
    }
    const frame=paragraphFrame({placements:[{par_id:1,fragments}]},pages,new Map([[1,entry]]));
    const para=frame.byElement.get(entry.element);
    assert.deepEqual([...para.stops.keys()],offsets);
    assert.deepEqual(paragraphSelectionRows(para,0,text.length).map(r=>r.page),[1,2]);
    assert.deepEqual(paragraphSelectionRows(para,offsets[1],text.length).map(r=>r.page),[2]);
    assert.equal(paragraphHit(frame,2,.19,.48).offset,text.length);
  }
});
function fixture(){
  const values=['rj','','','rj','中文𝔸','22'];
  const nodes=values.map(p),elements=nodes.map(()=>({nodeType:1})),doc=schema.nodes.doc.create(null,nodes);
  const dom=new Map();doc.forEach((_,pos,i)=>dom.set(pos,elements[i]));
  const source='% 中文\r\n\\begin{document}\r\n'+values.map(v=>v+'\n\n').join('')+'\\end{document}\r\n';
  return {view:{state:{doc},nodeDOM:pos=>dom.get(pos)},elements,doc,source};
}
test('canonical source byte ranges preserve equal text, blanks, CRLF and non-BMP characters',()=>{
  const {view,elements,source}=fixture();
  const terminated=source.replace(/([^\n])\n\n(?=[^\\])/g,'$1\\par\n\n');
  const explicit=richSourceMap(view,{path:file,source:terminated}).get(file);
  assert.deepEqual(explicit.map(e=>Buffer.from(terminated).subarray(e.start,e.end).toString()),['rj','rj','中文𝔸','22']);
  const map=richSourceMap(view,{path:file,source});
  const entries=map.get(file),bytes=Buffer.from(source);
  assert.deepEqual(entries.map(e=>e.element),[0,3,4,5].map(i=>elements[i]));
  assert.deepEqual(entries.map(e=>bytes.subarray(e.start,e.end).toString()),['rj','rj','中文𝔸','22']);
  const spans=entries.map((e,i)=>({kind:'Body',id:i+4,range:{start:e.start,end:e.end+1}}));
  assert.equal(bindRichSpans(map,{[file]:spans}).get(5).element,elements[3]);
  assert.equal(bindRichSpans(map,{[file]:[{kind:'Body',id:9,range:{start:0,end:bytes.length}}]}).get(9),null);
  assert.equal(bindRichSpans(map,{}).size,0);
});
test('imported spelling is checked against its immutable document snapshot',()=>{
  const nodes=[p('rj'),p('rj')],doc=schema.nodes.doc.create(null,nodes);
  const raw='\\begin{document}\r\n\\noindent rj\r\n\r\nrj\r\n\\end{document}\r\n';
  const projection=sourceProjection(raw,doc.toJSON());
  const view={state:{doc},nodeDOM:pos=>({nodeType:1,pos})};
  const entries=richSourceMap(view,{path:file,source:raw,projection}).get(file);
  assert.deepEqual(entries.map(e=>Buffer.from(raw).subarray(e.start,e.end).toString()),['\\noindent rj','rj']);
  view.state.doc=schema.nodes.doc.create(null,[p('changed'),nodes[1]]);
  assert.equal(richSourceMap(view,{path:file,source:raw,projection}).get(file).length,1);
});
test('ambiguous native rows are never assigned; an exact warm replacement uses its translated glyph positions',()=>{
  const entry={element:{},text:'x'},owners=new Map([[12,entry]]);
  const line={x:200,y:500,h:60,d:10,items:[['g',1,120,0,220,500,20,0]]};
  const fragment={page:1,first_line:1,last_line:1,xs:[200],baselines:[500]};
  const layout={placements:[{par_id:12,fragments:[fragment]}]};
  const dl={lines:[line],page_width:1000,page_height:2000},pages=new Map([[1,{dl}]]);
  const fresh={...line,x:0,y:100,items:[['g',1,120,0,12,100,30,0]]};
  const warm={update:{par_id:12,fragments:[fragment]},pages:new Map([[1,new Map([[0,{line:fresh,dx:200,dy:400}]])]])};
  const geometry=paragraphFrame(layout,pages,owners,warm).byElement.get(entry.element);
  assert.equal(geometry.stops.get(1).x,.242);assert.equal(geometry.stops.get(1).y,.25);
  const ambiguous=new Map([[1,{dl:{...dl,lines:[line,{...line}]}}]]);
  assert.equal(paragraphFrame(layout,ambiguous,owners).byElement.size,0);
});

test('typing into an interior blank inserts bytes without replacing either adjacent paragraph',()=>{
  const content=words=>schema.nodes.doc.create(null,words.map(p)).toJSON();
  const source='% 保留\r\n\\begin{document}\r\nleft\r\n\r\nright\r\n\\end{document}\r\n';
  const saved=content(['left','right']),before=content(['left','','','','right']);
  const after=content(['left','','','r','right']);
  const filled=standaloneParagraphDraft(source,sourceProjection(source,saved),JSON.stringify(saved),before,after,3);
  assert.equal(filled.draft,source.replace('right','r\r\n\r\nright'));
  assert.ok(filled.changes.every(c=>c.from===c.to));
  const typed=content(['left','','','rj','right']);
  const next=standaloneParagraphDraft(filled.draft,filled.projection,JSON.stringify(after),after,typed,3);
  assert.equal(next.draft,source.replace('right','rj\r\n\r\nright'));
  const earlier=content(['left','中','','rj','right']);
  const inserted=standaloneParagraphDraft(next.draft,next.projection,JSON.stringify(typed),typed,earlier,1);
  assert.equal(inserted.draft,source.replace('right','中\r\n\r\nrj\r\n\r\nright'));
});

test('after splitting on either side of a space the first and subsequent keys survive in the source',()=>{
  const doc=words=>schema.nodes.doc.create(null,words.map(p)).toJSON();
  const saved=doc(['alpha 世界','neighbor']);
  const source='% original\r\n\\begin{document}\r\nalpha 世界\r\n\r\nneighbor\r\n\\end{document}\r\n';
  for(const [left,right] of [['alpha',' 世界'],['alpha ','世界']]){
    const before=doc([left,right,'neighbor']);
    let current=before,bytes=source,projection=sourceProjection(source,saved),snapshot=JSON.stringify(saved);
    let typed='';
    for(const char of ['X','中','Y']){
      typed+=char;
      const after=doc([left,typed+right,'neighbor']);
      const result=standaloneParagraphDraft(bytes,projection,snapshot,current,after,1);
      assert.ok(result,'Refused '+JSON.stringify({left,right,typed}));
      assert.equal(result.draft,source.replace('alpha 世界',left+'\r\n\r\n'+typed+right));
      current=after;bytes=result.draft;projection=result.projection;snapshot=JSON.stringify(after);
    }
  }
});

test('splitting a paragraph preserves the original Unicode spelling on both sides',()=>{
  const doc=words=>schema.nodes.doc.create(null,words.map(p)).toJSON();
  for(const [left,right] of [['甲—乙',' 丙'],['alpha',' “中文” beta'],['中“文” ','A—B']]){
    const original=doc([left+right,'nearby']),split=doc([left,right,'nearby']);
    const raw='% exact bytes\r\n\\begin{document}\r\n'+left+right+'\r\n\r\nnearby\r\n\\end{document}\r\n';
    let before=split,saved=original,source=raw,projection=sourceProjection(source,original);
    for(const typed of ['X','X中']){
      const after=doc([left,typed+right,'nearby']);
      const result=standaloneParagraphDraft(source,projection,JSON.stringify(saved),before,after,1);
      assert.ok(result,JSON.stringify({left,right,typed}));
      assert.equal(result.draft,raw.replace(left+right,left+'\r\n\r\n'+typed+right));
      before=saved=after;projection=result.projection;source=result.draft;
    }
  }
});

test('splitting text across original TeX line breaks, comments and emphasis preserves source bytes',()=>{
  const wrap=body=>'\\begin{document}\r\n'+body+'\r\n\r\nneighbor\r\n\\end{document}\r\n';
  const read=body=>prose.nodeFromJSON({type:'doc',content:parseDocument(wrap(body)).blocks.flatMap(importBlocks)}).toJSON();
  for(const [body,run,cut,expected] of [
    ['alpha beta\r\n  gamma delta',0,5,'alpha\r\n\r\nX中Y beta\r\n  gamma delta'],
    ['甲乙\r\n丙丁',0,1,'甲\r\n\r\nX中Y乙\r\n丙丁'],
    ['alpha% keep this\r\nbeta gamma',0,5,'alpha% keep this\r\n\r\n\r\nX中Ybeta gamma'],
    ['alpha \\emph{two words} end',0,5,'alpha\r\n\r\nX中Y \\emph{two words} end'],
    ['alpha \\emph{two words} end',1,3,'alpha \\emph{two}\r\n\r\n\\emph{X中Y words} end'],
    ['alpha \\% beta\r\ngamma \\textsl{AB} end',1,1,'alpha \\% beta\r\ngamma \\textsl{A}\r\n\r\n\\textsl{X中YB} end'],
    ['alpha beta\r\n  $x^2$ end',0,5,'alpha\r\n\r\nX中Y beta\r\n  $x^2$ end'],
    ['after $x$ alpha beta\r\n  end',2,6,'after $x$ alpha\r\n\r\nX中Y beta\r\n  end'],
    ['alpha beta\r\n  \\(\\textsl{A}+x\\) end',0,5,'alpha\r\n\r\nX中Y beta\r\n  \\(\\textsl{A}+x\\) end'],
    ['alpha beta\r\n  \\cite{a} end',0,5,'alpha\r\n\r\nX中Y beta\r\n  \\cite{a} end'],
  ]){
    const saved=read(body),original=saved.content[0],leaf=original.content[run];
    const left={...original,content:[...original.content.slice(0,run),{...leaf,text:leaf.text.slice(0,cut)}]};
    const right={...original,content:[{...leaf,text:leaf.text.slice(cut)},...original.content.slice(run+1)]};
    let source=wrap(body),before={...saved,content:[left,right,...saved.content.slice(1)]};
    let snapshot=JSON.stringify(saved),projection=sourceProjection(source,saved);
    for(const key of ['X','中','Y']){
      const after=structuredClone(before);
      const first=after.content[1].content[0];
      const at=first.text.indexOf(leaf.text.slice(cut));
      first.text=first.text.slice(0,at)+key+first.text.slice(at);
      const result=standaloneParagraphDraft(source,projection,snapshot,before,after,1);
      assert.ok(result,'Lost '+key+' after splitting '+body);
      source=result.draft;projection=result.projection;snapshot=JSON.stringify(after);before=after;
    }
    assert.equal(source,wrap(expected));
  }
});

test('input survives at every split position around unchanged inline atoms and original line endings',()=>{
  for(const body of ['alpha beta\r\n  $x^2$ end','after $x$ alpha beta\r\n  end',
    '甲$\\textsl{乙}$\r\n  丙','alpha beta\r\n  \\cite{a} end','alpha beta\r\n  \\\\ \r\n gamma',
    'alpha beta %keep\r\n gamma','alpha  beta\r\n  gamma','alpha\tbeta\r\n gamma']){
    const raw='\\begin{document}\r\n'+body+'\r\n\r\nneighbor\r\n\\end{document}\r\n';
    const doc=prose.nodeFromJSON({type:'doc',content:parseDocument(raw).blocks.flatMap(importBlocks)});
    const saved=doc.toJSON();
    for(let offset=0;offset<=doc.firstChild.content.size;offset++){
      const caret=1+offset,initial=EditorState.create({schema:prose,doc,selection:TextSelection.create(doc,caret)});
      let state=initial.apply(initial.tr.split(caret));
      let source=raw,snapshot=JSON.stringify(saved),projection=sourceProjection(raw,saved);
      for(const key of ['X','中','Y']){
        const next=state.apply(state.tr.insertText(key)),after=next.doc.toJSON();
        const result=standaloneParagraphDraft(source,projection,snapshot,state.doc.toJSON(),after,1);
        assert.ok(result,JSON.stringify({body,offset,key}));
        source=result.draft;projection=result.projection;snapshot=JSON.stringify(after);state=next;
      }
      assert.equal(source.split('X中Y').length,2);
      const restored=source.replace('X中Y',''),breaks=[...restored.matchAll(/(?=\r\n\r\n)/g)];
      assert.ok(breaks.some(({index})=>restored.slice(0,index)+restored.slice(index+4)===raw),
        'Removing the authored text and paragraph break must recover every original byte: '+JSON.stringify({body,offset,source}));
    }
  }
});

test('D9: the drift chain patches a provable split drift and keeps following keys aligned',()=>{
  const raw='\\begin{document}\r\nalpha beta\r\n\r\nneighbor\r\n\\end{document}\r\n';
  const doc=words=>schema.nodes.doc.create(null,words.map(p)).toJSON();
  const saved=doc(['alpha beta','neighbor']);
  const split=doc(['alpha',' beta','neighbor']);
  const typed=doc(['alpha','X beta','neighbor']);
  const result=standaloneParagraphDraft(raw,sourceProjection(raw,saved),JSON.stringify(saved),split,typed,1);
  assert.ok(result,'a proven split drift reconciles before the key is placed');
  assert.equal(result.draft,raw.replace('alpha beta','alpha\r\n\r\nX beta'));
});
test('D9: a split drift without a source separator falls back to a proven block rewrite',()=>{
  const raw='\\begin{document}\r\nalpha beta\r\n\r\nneighbor\r\n\\end{document}\r\n';
  const doc=words=>schema.nodes.doc.create(null,words.map(p)).toJSON();
  const saved=doc(['alpha beta','neighbor']);
  const split=doc(['alpha','beta','neighbor']);
  const typed=doc(['alpha','Xbeta','neighbor']);
  const result=standaloneParagraphDraft(raw,sourceProjection(raw,saved),JSON.stringify(saved),split,typed,1);
  assert.ok(result,'the rewrite is re-import-proven, so it may mirror the tree exactly');
  // The synthesized body uses the canonical LF paragraph separator; the
  // untouched neighbor keeps the file's CRLF bytes.
  assert.equal(result.draft,'\\begin{document}\r\nalpha\n\nXbeta\r\n\r\nneighbor\r\n\\end{document}\r\n');
  assert.equal(result.changes.length>0,true);
});
test('an edit next to an end-of-line comment remains visible and cannot erase the comment',()=>{  const saved=schema.nodes.doc.create(null,[p('alpha'),p('tail')]).toJSON();
  const source='\\begin{document}\r\nalpha% keep verbatim\r\n\r\ntail\r\n\\end{document}\r\n';
  const typed=schema.nodes.doc.create(null,[p('alphaZ'),p('tail')]).toJSON();
  const result=standaloneParagraphDraft(source,sourceProjection(source,saved),JSON.stringify(saved),saved,typed,0);
  assert.equal(result?.draft,source.replace('alpha%','alphaZ%'));
  const joined=schema.nodes.doc.create(null,[p('alphaomega'),p('tail')]).toJSON();
  const separated=source.replace('verbatim','verbatim\r\nomega');
  assert.equal(standaloneParagraphDraft(separated,sourceProjection(separated,joined),
    JSON.stringify(joined),joined,typed,0)?.draft,separated.replace('omega','Z'));
  const overwritten=schema.nodes.doc.create(null,[p('aZ'),p('tail')]).toJSON();
  assert.equal(standaloneParagraphDraft(separated,sourceProjection(separated,joined),
    JSON.stringify(joined),joined,overwritten,0),null);
});

test('typing after a split in an included file updates just its original source span',()=>{
  const main='\\input{child}\n', prefix='% preserved\n', raw='alpha beta\r\n  gamma';
  const saved=schema.nodes.doc.create(null,[p('alpha beta gamma')]).toJSON();
  const split=schema.nodes.doc.create(null,[p('alpha'),p(' beta gamma')]).toJSON();
  const typed=schema.nodes.doc.create(null,[p('alpha'),p('X beta gamma')]).toJSON();
  const region={key:'child:0',id:'child',from:prefix.length};
  function apply(body,before,after){
    const composition={regions:[{...region,projection:sourceProjection(body,before,{fragment:true})}],
      sources:new Map([['main',main],['child',prefix+body]])};
    return projectDocumentEdits(composition,{content:[{type:'projectRegion',attrs:{regionKey:region.key},content:after.content}]});
  }
  const first=apply(raw,saved,split);
  assert.deepEqual([...first],[['child',prefix+'alpha\r\n\r\n beta\r\n  gamma']]);
  const second=apply(first.get('child').slice(prefix.length),split,typed);
  assert.deepEqual([...second],[['child',prefix+'alpha\r\n\r\nX beta\r\n  gamma']]);
});

test('a CJK soft wrap has two physical caret stops for the same model offset',()=>{
  const element={},entry={element,text:'文文'};
  const lines=[500,1200].map(y=>({x:300,y,h:200,d:50,items:[['g',1,0x6587,0,300,y,250,0]]}));
  const pages=new Map([[1,{dl:{lines,page_width:1000,page_height:2000}}]]);
  const fragment={page:1,first_line:1,last_line:2,xs:[300,300],baselines:[500,1200]};
  const frame=paragraphFrame({placements:[{par_id:9,fragments:[fragment]}]},pages,new Map([[9,entry]]));
  const boundary=frame.byElement.get(element).stops.get(1);
  assert.deepEqual([boundary.upstream.x,boundary.upstream.y,boundary.x,boundary.y],[.55,.25,.3,.6]);
  assert.deepEqual(paragraphHit(frame,1,.55,.25),{element,text:'文文',offset:1,upstream:true});
    assert.deepEqual(paragraphHit(frame,1,.9,.25),{element,text:'文文',offset:1,upstream:true});
  assert.deepEqual(paragraphHit(frame,1,.3,.6),{element,text:'文文',offset:1,upstream:false});
  assert.deepEqual(paragraphLineEdge(frame.byElement.get(element).stops,boundary.upstream.row,true),{offset:1,upstream:true});
  assert.deepEqual(paragraphLineEdge(frame.byElement.get(element).stops,boundary.row,false),{offset:1,upstream:false});
});

test('a delayed full page delta becomes the next base without rolling back visible warm ink',()=>{
  const cache=completePageDeltas();
  const delta=(source_revision,pages_total,pages_changed,layout_version=1)=>({
    versions:{source_revision,layout_version},pages_total,pages_changed});
  const a={page:1,ink:'one'},b={page:2,ink:'two'},nextB={page:2,ink:'second edit'};
  assert.equal(cache.apply(delta(1,2,[a,b]),0).get(2),b);
  assert.equal(cache.apply(delta(4,2,[nextB]),5),null);
  assert.equal(cache.apply(delta(2,2,[b]),5),null);
  assert.deepEqual([...cache.apply(delta(5,2,[]),5).values()],[a,nextB]);
  assert.deepEqual([...cache.apply(delta(5,1,[],2),5).values()],[a]);
  assert.equal(cache.apply(delta(5,2,[b],1),5),null);
  cache.reset();
  assert.throws(()=>cache.apply(delta(1,2,[b]),1),/missing page/);
  assert.throws(()=>cache.apply(delta(2,2,[a]),2),/missing page/);
  assert.deepEqual([...cache.apply(delta(3,1,[a]),3).values()],[a]);
});

test('multi-step edits locate both halves of a split in final document coordinates',()=>{
  const state=EditorState.create({schema,doc:schema.nodes.doc.create(null,[p('alpha beta'),p('neighbor')])});
  const tr=state.tr.split(6).insertText('中',8).insertText('!',1);
  const changed=[...changedTextblocks(tr)].sort((a,b)=>a[0]-b[0]);
  assert.deepEqual(changed.map(([,node])=>node.textContent),['!alpha','中 beta']);
  for(const [pos,node] of changed)assert.equal(tr.doc.nodeAt(pos),node);
});

test('a formatting transaction still invalidates the changed text when positions do not move',()=>{
  const marked=new Schema({nodes:schema.spec.nodes,marks:{strong:{}}});
  const doc=marked.node('doc',null,['before','edited words','after'].map(s=>marked.node('paragraph',null,marked.text(s))));
  const start=doc.child(0).nodeSize+2;
  const tr=EditorState.create({schema:marked,doc}).tr.addMark(start,start+5,marked.mark('strong'));
  assert.deepEqual([...changedTextblocks(tr).values()].map(node=>node.textContent),['edited words']);
});

test('edit routing follows nested source commands when neighboring immutable subtrees are reused',()=>{
  const s=new Schema({nodes:{doc:{content:'block+'},quote:{group:'block',content:'block+'},
    paragraph:{group:'block',content:'inline*'},reference:{inline:true,group:'inline',attrs:{sourceCommand:{default:null}}},
    raw:{group:'block'},text:{group:'inline'}}});
  const plain=s.node('paragraph',null,s.text('alpha')),ref=s.node('reference',{sourceCommand:'ref'});
  const quote=s.node('quote',null,s.node('paragraph',null,ref));
  const doc=nodes=>s.node('doc',null,nodes);
  const refDoc=doc([plain,quote]),bare=doc([plain,s.node('quote',null,plain)]);
  assert.equal(requiresSourceProjection(refDoc),true);
  assert.equal(requiresSourceProjection(bare),false);
  assert.equal(requiresSourceProjection(doc([plain,s.node('raw')])),true);
  assert.equal(requiresSourceProjection(EditorState.create({doc:refDoc}).tr.insertText('!',2).doc),true);
});

test('source-only proof keeps all owned fragments or leaves the source visible',()=>{
  const element={querySelector:selector=>selector.includes('.lua-atom-proof')?{}:null},owners=new Map([[7,{element}]]);
  const line={x:1000,y:2000,w:2000,h:300,d:100};
  const pages=new Map([[1,{dl:{page_width:5000,page_height:10000,lines:[line]}}]]);
  const exact={page:1,first_line:1,last_line:1,xs:[1000],baselines:[2000]};
  const regions=fragments=>sourceOnlyRegions({placements:[{par_id:7,fragments}]},pages,owners);
  const [box]=regions([exact]).get(element);
  assert.deepEqual([box.x,box.y,box.right,box.bottom],[.2,.17,.6,.21]);
  assert.equal(regions([exact,{...exact,page:2}]).size,0);
  assert.equal(regions([{...exact,approximate:true}]).size,0);
  assert.equal(regions([{...exact,xs:[4000]}]).size,0);
});

test('inline proofs reject ambiguous text boundaries, split ligatures and approximate rows',()=>{
  const targets=[{querySelector:()=>({})},{querySelector:()=>({})}];
  const element={querySelector:q=>q==='.lua-atom-proof'?{}:null,querySelectorAll:()=>targets};
  const atom={type:{name:'rawInline'},attrs:{source:'\\example'}};
  function match(chars,middle,approximate=false){
    const node={type:{name:'paragraph'},descendants:visit=>{
      visit(atom);visit({isText:true,text:middle});visit(atom);
    }};
    const items=Array.from(chars,(c,i)=>['g',1,c.codePointAt(0),0,100+i*10,200,10]);
    const line={x:100,y:200,w:100,h:30,d:10,items};
    const pages=new Map([[1,{dl:{page_width:500,page_height:1000,lines:[line]}}]]);
    const fragment={page:1,first_line:1,last_line:1,xs:[100],baselines:[200],approximate};
    return sourceOnlyRegions({placements:[{par_id:7,fragments:[fragment]}]},pages,new Map([[7,{element,node}]]));
  }
  const unique=match('AﬁB','fi');
  assert.deepEqual([...unique.values()].map(([box])=>box.lines[0].items.map(it=>it[2])),[[65],[66]]);
  assert.equal(match('AXXCB','X').size,0);
  assert.equal(match('AﬁB','f').has(targets[1]),false);
  assert.equal(match('AﬁB','fi',true).size,0);
  assert.equal(match('AB','').size,0);
});

test('border rules follow their own adjacent frame even when the driver draws them after the text',()=>{
  const targets=[{querySelector:()=>({})},{querySelector:()=>({})}];
  const element={querySelector:q=>q==='.lua-atom-proof'?{}:null,querySelectorAll:()=>targets};
  const node={type:{name:'paragraph'},descendants:visit=>{
    for(const c of 'AB')visit({type:{name:'rawInline'},attrs:{source:'\\framebox{'+c+'}'}});
  }};
  for(const after of [false,true]){
    const items=[100,150].flatMap((x,i)=>{
      const rules=[['r',x,170,50,1],['r',x,171,1,38],['r',x+49,171,1,38],['r',x,209,50,1]];
      rules.splice(after?0:2,0,['g',1,65+i,0,x+10,200,30]);
      return rules;
    });
    const line={x:100,y:200,w:100,h:30,d:10,items};
    const pages=new Map([[1,{dl:{page_width:500,page_height:1000,lines:[line]}}]]);
    const fragment={page:1,first_line:1,last_line:1,xs:[100],baselines:[200]};
    const matches=sourceOnlyRegions({placements:[{par_id:7,fragments:[fragment]}]},pages,new Map([[7,{element,node}]]));
    for(const [i,target] of targets.entries())
      assert.deepEqual(matches.get(target)?.[0].lines[0].items,items.slice(5*i,5*i+5));
  }
});

test('a composite source block maps repeated prose on either side of an explicit paragraph break',()=>{
  const raw='重复\\par\r\n重复',source='\\begin{document}\r\n'+raw+'\r\n\\end{document}';
  const doc=schema.nodes.doc.create(null,[p('重复'),p('重复')]);
  const elements=[{nodeType:1},{nodeType:1}];
  const view={state:{doc},nodeDOM:pos=>elements[pos===0?0:1]};
  const from=source.indexOf(raw);
  const block={from,to:from+raw.length,index:0,count:2,raw,snapshot:JSON.stringify(doc.toJSON().content)};
  const projection={text:source,blocks:[block]};
  const entries=richSourceMap(view,{path:file,source,projection}).get(file);
  assert.deepEqual(entries.map(e=>e.element),elements);
  assert.deepEqual(entries.map(e=>e.start),[Buffer.byteLength(source.slice(0,from)),
    Buffer.byteLength(source.slice(0,source.lastIndexOf('重复')))]);
  const shared={[file]:[{id:5,kind:'Paragraph',range:{start:entries[0].start,end:entries[1].end}}]};
  const grouped=bindRichSpans(new Map([[file,entries]]),shared,{groupProse:true});
  assert.equal(bindRichSpans(new Map([[file,entries]]),shared).get(5),null);
  const lines=[300,500].map(y=>({x:100,y,h:80,d:10,
    items:Array.from('重复',(ch,i)=>['g',1,ch.codePointAt(0),0,100+i*80,y,80])}));
  const pages=new Map([[1,{page:1,exact:true,dl:{page_width:1000,page_height:1000,lines}}]]);
  const layout={placements:[{par_id:5,fragments:[{page:1,first_line:1,last_line:2,xs:[100,100],baselines:[300,500]}]}]};
  const frame=paragraphFrame(layout,pages,grouped);
  assert.deepEqual(elements.map(el=>frame.byElement.get(el).rows[0].baseline),[0.3,0.5]);
  pages.set(1,{...pages.get(1),dl:{...pages.get(1).dl,lines:[lines[0],{...lines[1],items:lines[1].items.slice(0,1)}]}});
  assert.equal(paragraphFrame(layout,pages,grouped).byElement.size,0);
  const changed=schema.nodes.doc.create(null,[p('改'),p('重复')]);
  assert.equal(richSourceMap({...view,state:{doc:changed}},{path:file,source,projection}).size,0);
});
