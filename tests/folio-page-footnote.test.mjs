import assert from 'node:assert/strict';
import {test} from 'node:test';
import {footnoteBody,noteDraft} from '../apps/web/folio/page-footnote.mjs';
import {footnoteMarker} from '../apps/web/folio/footnote-rows.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';

const tex=String.raw;
const file=body=>['\\documentclass{article}','\\begin{document}',body,'\\end{document}',''].join('\r\n');
const raw=s=>({type:'raw',from:0,to:s.length});

test('a Lua footnote keeps balanced math but escapes prose, escaped and unmatched dollars',()=>{
  const m=new Manuscript(file('Left after.'));
  const original=m.source;
  m.selection=caret(m.source.indexOf(' after'));
  const text=tex`Cost $x^2$ and A&B \(\frac12\) 50% at \$3 or $`;
  const op=proseCommandEdit(m,'footnote',{text});
  m.apply(op.edits,op.next);
  const body=tex`Cost $x^2$ and A\&B \(\frac12\) 50\% at \$3 or \$`;
  assert.equal(m.source,file('Left\\footnote{'+body+'} after.'));
  assert.equal(m.selection.head,m.source.indexOf(' after'));
  assert.ok(m.history(false));
  assert.equal(m.source,original);
  assert.ok(m.history(true));
  assert.equal(m.source,file('Left\\footnote{'+body+'} after.'));
});
test('only exact supported note bodies re-open as prose, preserving signed marks and unknown syntax',()=>{
  const body='Cost $x^2$ and A&B';
  const s='\\footnote [-21] {'+footnoteBody(body)+'}';
  const draft=noteDraft(s,raw(s));
  assert.equal(draft.text,body);
  assert.equal(s.slice(0,draft.from),'\\footnote [-21] {');
  assert.equal(s.slice(draft.to),'}');
  for(const source of ['\\footnote{A% hi\r\nB}','\\footnote{\\emph{body}}','\\footnote{a}{b}',
    '\\footnote{word  word}','\\footnotetext{a}','\\footnote{bad']){
    assert.equal(noteDraft(source,raw(source)),undefined,source);
  }
  assert.equal(footnoteMarker(s,{...raw(s),shadowed:true}),false);
});
test('real Lua maps note marks atomically among prose and math and rejects mismatched text or missing atoms',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:60000},async()=>{
    const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
    const source=file('Left\\footnote{Cost $x^2$ here} after.\r\n\r\nTwo\\footnote{yes} more\\footnote[21]{Other}2.\r\n\r\nEnd $x$ here.\\footnote{Only.}');
    const host=await startRtex({source});
    try{
      const result=await host.update(source);
      const rows=nativeRows(result);
      assert.deepEqual(rows.map(r=>r.cells.map(c=>c.text).join('')),['Left after.','Two more2.','End  here.']);
      const atoms=rows.flatMap(r=>r.cells.filter(c=>c.atom));
      assert.deepEqual(atoms.map(c=>source.slice(c.from,c.to)),[
        '\\footnote{Cost $x^2$ here}','\\footnote{yes}','\\footnote[21]{Other}','$x$','\\footnote{Only.}']);
      assert.ok(atoms.every(c=>c.width>0&&c.atom.type===(source[c.from]==='$'?'math':'raw')));
      for(const changed of [source.replace('Left','Loss'),source.replace('footnote','notknown')]){
        const lines=nativeRows({...result,source:changed});
        assert.ok(!lines.some(r=>r.from===rows[0].from));
      }
      const damaged=structuredClone(result);
      for(const event of damaged.events)for(const page of event.pages_changed??[])
        for(const line of page.dl.lines)line.items=line.items.filter(g=>g[0]!=='m');
      assert.equal(nativeRows(damaged).length,0);
    }finally{await host.close();}
  });
