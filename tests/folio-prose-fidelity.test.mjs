import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';

const file=(body,setup='')=>['\\documentclass{article}',setup,'\\begin{document}',body,'\\end{document}',''].join('\r\n');
function check(source,word,marks,options){
  const m=new Manuscript(source,options),at=source.lastIndexOf(word);
  const run=m.doc.blocks.flatMap(p=>p.runs??[]).find(r=>r.from===at);
  assert.equal(run?.text,word,source);
  assert.deepEqual(run.marks,marks);
  assert.equal(run.to,at+word.length);
  m.selection={anchor:at+1,head:at+1};
  const op=textChange(m,null,'Z');
  assert.ok(op&&m.apply(op.edits,op.next));
  const changed=source.slice(0,at+1)+'Z'+source.slice(at+1);
  assert.equal(m.source,changed);
  assert.deepEqual(m.doc,parse(changed,options));
  assert.ok(m.history());assert.equal(m.source,source);
  assert.ok(m.history(true));assert.equal(m.source,changed);
  assert.deepEqual(new Manuscript(m.source,options).doc,m.doc);
}

const fonts=[
  ['nested emphasis','\\emph{outer \\emph{Alpha} outer}','Alpha',[]],
  ['inner family','\\texttt{mono \\textrm{Bravo} end}','Bravo',['roman']],
  ['Xe medium reset','\\textbf{bold \\textmd{Charlie} end}','Charlie',[]],
  ['size then series','{\\fontsize{14pt}{16pt}\\selectfont \\bfseries Delta}','Delta',['size:14','bold']],
  ['declaration delimiter','{\\itshape{}Echo}','Echo',['italic']],
  ['colour declaration','{\\color{red}\\bfseries Foxtrot}','Foxtrot',['color:red','bold']],
  ['select current font','{\\bfseries\\selectfont India}','India',['bold']],
  ['old font resets series','{\\bfseries\\it Juliet}','Juliet',['italic']],
  ['normalem and alias','\\textit{Outer \\stress{Tango}}','Tango',[],'\\usepackage[normalem]{ulem}\\newcommand{\\stress}[1]{\\emph{#1}}'],
  ['explicit ulem switch','\\emph{Original}','Original',['italic'],'\\usepackage{ulem}\\normalem % \\ULforem'],
  ['ulem emphasis','\\emph{Uniform}','Uniform',['underline'],'\\usepackage{ulem}'],
];
for(const [name,body,word,marks,setup='\\usepackage{xcolor}'] of fonts)test(name,()=>{
  for(const xe of [false,true]){
    const prose='Left '+body+' right.';
    check(file(prose,setup),word,marks,{xe});
    check(prose,word,marks,{xe,inherited:projectProfile(file('',setup),xe)});
  }
});

test('rtex maps the glyphs of composed declarations back to their actual source letters',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:60000},async()=>{
    const {nativeRows}=await import('../apps/web/folio/native-rows.mjs');
    const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
    const sample=[...fonts.filter(row=>!row[4]),...boxes];
    const source=file(sample.map(([,body])=>'Left '+body+' right.').join('\r\n\r\n'),setup);
    const host=await startRtex({source});
    try{
      const rows=nativeRows(await host.update(source));
      const missing=[];
      for(const [,,word] of sample){
        const at=source.indexOf(word);
        if(!rows.some(r=>[...word].every((_,i)=>r.cells.some(c=>!c.atom&&c.from===at+i&&c.to===at+i+1&&c.width>0))))missing.push(word);
      }
      assert.deepEqual(missing,[]);
    }finally{await host.close();}
  });

const paint=p=>p.runs.map(r=>r.text??'#').join('');
test('unfinished verbatim is confined to its physical line, even with a later delimiter',()=>{
  for(const end of ['\n','\r','\r\n'])for(const xe of [false,true]){
    const source=file('Before \\verb*|oops'+end+end+'Survivor | later');
    const [first]=parse(source,{xe}).blocks;
    assert.equal(source.slice(first.runs.at(-1).from,first.runs.at(-1).to),'\\verb*|oops');
    check(source,'Survivor',[],{xe});
  }
});
test('control words consume their delimiter, control symbols and empty groups preserve space',()=>{
  for(const xe of [false,true]){
    const s=file('A\\TeX   Next\\space\r\n  Then\\TeX{} end\\% last');
    assert.equal(paint(parse(s,{xe}).blocks[0]),'ATeXNext ThenTeX end% last');
    assert.equal(parse('A\\TeX\r\n\r\nB',{xe}).blocks.length,2);
    check(s,'Next',[],{xe});
  }
});
test('starred hard break owns its length and no printed asterisk',()=>{
  for(const br of ['\\\\*','\\\\*[4pt]','\\\\* %keep\r\n [2pt]'])for(const xe of [false,true]){
    const s=file('Left'+br+'Below');
    const [p]=parse(s,{xe}).blocks;
    assert.equal(paint(p),'Left\nBelow');
    assert.equal(s.slice(p.runs[1].from,p.runs[1].to),br);
    check(s,'Below',[],{xe});
  }
});
test('closing bracket has the same source and printed boundary contract as opening bracket',()=>{
  const s=file('Left \\lbrack{}Inside\\rbrack{} right.');
  for(const xe of [false,true]){
    const [p]=parse(s,{xe}).blocks;
    assert.equal(paint(p),'Left [Inside] right.');
    assert.equal(s.slice(...p.runs.find(r=>r.text===']').offsets),'\\rbrack{}');
    check(s,'Inside',[],{xe});
  }
});
test('overridden builtins never fall through to their original printed signatures',()=>{
  for(const [macro,call] of [
    ['\\renewcommand{\\textcolor}[2]{#2#2}','\\textcolor{red}{Hidden}'],
    ['\\renewcommand{\\LaTeX}[1]{#1#1}','\\LaTeX{Hidden}'],
    ['\\let\\href\\other','\\href{dest}{Hidden}'],
    ['\\renewcommand{\\section}[1]{#1#1}','\\section{Hidden}'],
  ])for(const xe of [false,true]){
    const s=file('Left '+call+' Right',macro);
    const [p]=parse(s,{xe}).blocks;
    assert.equal(paint(p),'Left # Right',call);
    assert.ok(p.runs.find(r=>r.type==='raw'&&r.shadowed&&!r.arguments));
    check(s,'Right',[],{xe});
  }
});

const boxes=[
  ['horizontal box position','\\makebox[5em][l]{Aligned}','Aligned',['width:5em']],
  ['frame and alignment','\\framebox[5em][r]{Frame}','Frame',['width:5em','box']],
  ['raisebox optional height and depth','\\raisebox{1pt}[2ex][1ex]{Raised}','Raised',['raise:1pt']],
  ['resizebox total height','\\resizebox*{4em}{!}{Taller}','Taller',['resize:4em:!']],
  ['resizebox proportional width','\\resizebox{!}{2ex}{Higher}','Higher',['resize:!:2ex']],
  ['independent frame and fill models','\\fcolorbox[rgb]{1,0,0}[gray]{.5}{Border}','Border',['box','background:#808080']],
  ['numeric foreground','\\textcolor[RGB]{0,0,255}{Azure}','Azure',['color:#0000ff']],
  ['xcolor tint','\\textcolor{red!50}{Rose}','Rose',['color:#ff8080']],
];
const setup='\\usepackage{xcolor,graphicx}';
for(const [name,body,word,marks] of boxes)test(name,()=>{
  for(const xe of [false,true]){
    const s=file('Left '+body+' right.',setup);
    assert.equal(paint(parse(s,{xe}).blocks[0]),'Left '+word+' right.');
    check(s,word,marks,{xe});
    const nested=body.replace('{'+word+'}','% keep\r\n {\\textbf{'+word+'}}');
    check('Left '+nested+' right.',word,[...marks,'bold'],{xe,inherited:projectProfile(s,xe)});
  }
});

test('a proven one-argument alias wins even when the old builtin took zero or two arguments',()=>{
  for(const name of ['LaTeX','textcolor','section'])for(const xe of [false,true]){
    const s=file('Left \\'+name+'{Target} Right','\\renewcommand{\\'+name+'}[1]{\\textbf{#1}}');
    check(s,'Target',['bold'],{xe});
  }
});

test('dynamic dimensions, missing slots and unknown models stay protected',()=>{
  for(const call of ['\\raisebox{1pt}[\\height]{Unknown}','\\resizebox{!}{!}{Unknown}',
    '\\framebox[5em][?]{Unknown}','\\makebox[\\computed][r]{Unknown}',
    '\\textcolor[abc]{0,0,1}{Unknown}','\\fcolorbox{blue}{undefined}{Unknown}']){
    const s=file('Left '+call+' Right',setup);
    assert.equal(paint(parse(s).blocks[0]),'Left # Right');
    check(s,'Right',[],{});
  }
});
