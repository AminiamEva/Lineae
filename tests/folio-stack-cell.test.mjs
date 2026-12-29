import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {split,remove,cellMove,textChange,format} from '../apps/web/folio/operations.mjs';

const metrics={glyph:text=>({text,width:8,height:12,ascent:9}),pair:()=>0,raw:()=>30,
  math:()=>({width:20,height:15,ascent:11})};
const layout=m=>new Compositor(metrics).layout(m.source,m.doc);
const cell=m=>m.doc.blocks[0].rows[0][0];
function fixture(content,spec='|l|c|'){
  const source='\\begin{tabular}{'+spec+'}\r\n\\hline\r\n '+content+
    ' & Neighbour \\\\\r\n\\hline\r\n\\end{tabular}\r\n% after\r\n';
  const m=new Manuscript(source);
  m.selection=caret(cell(m).bodyFrom);
  return m;
}
function apply(m,op){
  assert.ok(op?.edits);
  assert.ok(m.apply(op.edits,op.next));
}

test('table Enter owns the current cell only, accepts a blank middle line and rejoins it',()=>{
  const m=fixture('Hello'),s=m.source;
  m.selection=caret(cell(m).bodyFrom+1);
  const initial=m.selection;
  apply(m,split(m));
  assert.equal(m.source,s.replace('Hello','\\shortstack{\\strut{}H\\\\\\strut{}ello}'));
  const pair=m.source;
  assert.equal(m.source.slice(m.selection.head,m.selection.head+4),'ello');
  apply(m,split(m));
  assert.equal(m.source,s.replace('Hello','\\shortstack{\\strut{}H\\\\\\strut{}\\\\\\strut{}ello}'));
  assert.equal(cell(m).runs.map(r=>r.text).join(''),'H\n\nello');
  apply(m,remove(m,layout(m),true));assert.equal(m.source,pair);
  apply(m,remove(m,layout(m),true));assert.equal(m.source,s);
  assert.deepEqual(m.selection,initial);
  m.history();assert.equal(m.source,pair);
  m.history(true);assert.equal(m.source,s);
});

test('cell Enter accepts text on empty and trailing lines, Tab retains cell ownership',()=>{
  const m=fixture('Hello');
  m.selection=caret(cell(m).bodyTo);
  apply(m,split(m));
  const lines=layout(m).lines.filter(l=>l.part===cell(m));
  assert.equal(lines.length,2);
  assert.equal(lines[1].stops[0].pos,m.selection.head);
  apply(m,textChange(m,layout(m),'中文'));
  assert.equal(cell(m).runs.map(r=>r.text).join(''),'Hello\n中文');
  m.selection=cellMove(m,1).next;
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),'Neighbour');
  m.selection=cellMove(m,-1).next;
  assert.equal(format(m,'bold'),undefined);
  apply(m,textChange(m,layout(m),'Only'));
  assert.equal(m.source,fixture('Only').source);
  const blank=fixture('');
  apply(blank,split(blank));
  assert.equal(cell(blank).runs.length,1);
  apply(blank,textChange(blank,layout(blank),'B'));
  assert.equal(cell(blank).runs.map(r=>r.text).join(''),'\nB');
});

test('verified inline formatting survives splits; unrecognised stacks, atoms and columns stay intact',()=>{
  const m=fixture('\\textit{Test} $x+1$');
  m.selection=caret(m.source.indexOf('Test')+2);
  apply(m,split(m));
  assert.equal(m.source,fixture('\\shortstack{\\strut{}\\textit{Te}\\\\\\strut{}\\textit{st} $x+1$}').source);
  assert.equal(cell(m).runs.at(-1).type,'math');
  for(const n of [fixture('Hello','p{3cm}c'),fixture('\\unknown{Hello}'),
    fixture('\\shortstack{a\\\\b}'),fixture('\\shortstack{\\strut{}A\\\\[1pt]\\strut{}B}'),
    fixture('\\shortstack{\\strut{}A\\\\\\strut{}\\unknown{B}}')]){
    assert.equal(split(n),undefined);
    assert.equal(n.undo.length,0);
  }
});

test('joining the last two cell lines cannot extend a rule name or expose a row height',()=>{
  for(const [before,left,right,expected] of [
    ['\\hline','X','Y',' XY'],['\\hline','','Y',' Y'],['A&B\\\\','[X]','Y','\\lbrack{}X]Y'],
  ]){
    const stack='\\shortstack{\\strut{}'+left+'\\\\\\strut{}'+right+'}';
    const source='\\begin{tabular}{lc}'+before+stack+'&B\\end{tabular}';
    const m=new Manuscript(source,{xe:true});
    m.selection=caret(m.doc.blocks[0].rows.at(-1)[0].runs.find(r=>r.text==='\n').to);
    apply(m,remove(m,layout(m),true));
    assert.equal(m.source,source.replace(stack,expected));
    assert.equal(m.selection.head,m.source.indexOf('Y'));
    m.history();assert.equal(m.source,source);
    m.history(true);assert.equal(m.source,source.replace(stack,expected));
  }
});
