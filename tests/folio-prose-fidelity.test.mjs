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
    const sample=fonts.filter(row=>!row[4]);
    const source=file(sample.map(([,body])=>'Left '+body+' right.').join('\r\n\r\n'),'\\usepackage{xcolor}');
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
