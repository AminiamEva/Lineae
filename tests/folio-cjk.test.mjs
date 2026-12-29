import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor,breaks,hit,locate} from '../apps/web/folio/layout.mjs';
import {remove,textChange} from '../apps/web/folio/operations.mjs';

const metrics={
  glyph:(text,size,style)=>({text,size,style,width:16,height:19,ascent:15}),pair:()=>0,
  math:()=>({width:28,height:22,ascent:16}),image:()=>null,raw:()=>32,
};
const layout=(m,engine=new Compositor(metrics))=>engine.layout(m.source,m.doc);

test('Chinese punctuation stays with its text, including nested and paired punctuation',()=>{
  for(const source of ['中文〔标题〕，然后说：“这句话……”很好。','春天［一］，风景如画——暖和。','明天『请』看《书》；明白！？当然。']){
    const items=[...source].map(text=>({text,width:10,kern:0}));
    for(const width of [50,60,70,80]){
      const lines=breaks(items,width).map(([i,j])=>source.slice(i,j));
      assert.equal(lines.join(''),source);
      for(const line of lines){
        assert.doesNotMatch(line,/^[〕］。，！？；：」』”》]/);
        assert.doesNotMatch(line,/[〔［「『“《]$/);
        assert.doesNotMatch(line,/(?<!…)…$|(?<!—)—$/);
      }
    }
  }
});

test('inter-script glue adds no source positions and never doubles explicit spacing',()=>{
  const m=new Manuscript('甲A乙$x$丙，丁 A 戊。');
  const doc=layout(m),line=doc.lines[0];
  assert.equal(line.cells.length,12);
  for(const [i,c] of line.cells.entries()){
    assert.equal(c.y+c.ascent,line.base);
    if(i){
      const prev=line.cells[i-1],gap=c.x-prev.x-prev.width;
      if(i<=4)assert.ok(gap>0&&gap<doc.fontSize*.5);
      else assert.ok(Math.abs(gap)<1e-6);
    }
    assert.equal(locate(doc,c.from).x,c.x);
    assert.equal(hit(doc,c.x+1,line.y+8).pos,c.from);
    assert.equal(hit(doc,c.x+c.width-1,line.y+8).pos,c.to);
  }
  assert.deepEqual(line.stops.map(s=>s.pos),[0,1,2,3,6,7,8,9,10,11,12,13,14]);
});

test('CTeX permits a closing bearing beside math to shrink, never the formula or its source stops',()=>{
  const m=new Manuscript('\\documentclass{ctexart}\n\\begin{document}\n测，$x$量\n\\end{document}');
  const engine=new Compositor({...metrics,cjkStyle:'song',glyph:(...args)=>({
    ...metrics.glyph(...args),after:args[0]==='，'?6:0})});
  const render=width=>engine.layout(m.source,m.doc,{width,x:0,scale:1,indents:new Map([[m.doc.blocks[0],0]])});
  const wide=render(120).lines[0];
  const [row,...extra]=render(wide.width-3).lines;
  assert.equal(extra.length,0);
  assert.equal(row.cells[1].width,wide.cells[1].width-3);
  assert.equal(row.cells[2].width,wide.cells[2].width);
  assert.deepEqual(row.stops.map(s=>s.pos),wide.stops.map(s=>s.pos));
  assert.equal(render(wide.width-9).lines.length,2);
});

test('astral Han, variation selectors and accents retain exact hit, delete and undo ranges',()=>{
  const han='𠮷\u{E0100}',accent='e\u0301',emoji='👩‍🔬';
  const source=han+'\r\n  中文'+accent+emoji+'。',m=new Manuscript(source),doc=layout(m);
  const line=doc.lines[0];
  assert.deepEqual(line.cells.map(c=>c.text),[han,'中','文',accent,emoji,'。']);
  for(const c of line.cells){
    assert.equal(source.slice(c.from,c.to),c.text);
    const loc=hit(doc,c.x+c.width*.9,line.base);
    assert.equal(loc.pos,c.to);
    m.selection=caret(loc.pos);
    const op=remove(m,layout(m),true);
    assert.ok(m.apply(op.edits,op.next));
    assert.equal(m.source,source.slice(0,c.from)+source.slice(c.to));
    assert.ok(m.history());
    assert.equal(m.source,source);
  }
  const pos=hit(doc,line.cells[1].x+1,line.base).pos;
  assert.equal(pos,source.indexOf('中'));
  m.selection=caret(pos);
  const op=textChange(m,layout(m),'字');
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,source.replace('中','字中'));
});

test('cached math rows rebind every current run while plain lines stay lazy',()=>{
  const body='下方$x$中文$x$。',display='\\[x\\]';
  const m=new Manuscript(['start',body,display,body].join('\n\n'));
  let measures=0,ascent=16;
  const engine=new Compositor({...metrics,math:()=>{measures++;return {...metrics.math(),ascent};}});
  const first=layout(m,engine);
  const old=first.objects.map(c=>[c.from,c.to,c.atom]);
  m.apply([{from:2,insert:'新增'}]);
  measures=0;
  const doc=layout(m,engine);
  assert.equal(measures,5);
  assert.equal(doc.lines[0].absolute,undefined);
  assert.equal(doc.shaped,1);
  for(const i of [1,2,3])assert.equal(doc.lines[i].row,first.lines[i].row);
  assert.deepEqual(doc.objects.map(c=>[c.from,c.to]),old.map(([a,b])=>[a+2,b+2]));
  const nodes=m.doc.blocks.flatMap(b=>b.runs??[b]).filter(r=>r.type==='math');
  for(const [i,c] of doc.objects.entries()){
    assert.equal(c.atom,nodes[i]);
    assert.notEqual(c.atom,old[i][2]);
    assert.equal(hit(doc,c.x+1,c.y+5).cell,c);
  }
  assert.deepEqual(first.objects.map(c=>[c.from,c.to,c.atom]),old);
  ascent=18;
  const changed=layout(m,engine);
  for(const i of [1,2,3])assert.notEqual(changed.lines[i].row,doc.lines[i].row);
  assert.ok(changed.objects.every(c=>c.ascent===18));
});

test('a CJK font change or an image decoded at the placeholder ratio invalidates the right rows',()=>{
  const m=new Manuscript('Latin\n\n中文\n\n\\includegraphics{a.png}\n\n插图\\includegraphics{a.png}。');
  let version=0;
  const fonts={...metrics,cjkStyle:'song',image:()=>version?0.48:null,imageVersion:()=>version};
  const engine=new Compositor(fonts),first=layout(m,engine);
  fonts.cjkStyle='kai';
  const changed=layout(m,engine);
  assert.equal(changed.lines[0].row,first.lines[0].row);
  assert.notEqual(changed.lines[1].row,first.lines[1].row);
  let prior=changed;
  for(version=1;version<=2;version++){
    const before=layout(m,engine);
    assert.equal(before.lines[1].row,changed.lines[1].row);
    for(const i of [2,3]){
      assert.notEqual(before.lines[i].row,prior.lines[i].row);
      assert.equal(before.lines[i].row,layout(m,engine).lines[i].row);
    }
    prior=before;
  }
});

test('typing at either edge of a hidden CJK line end never exposes an extra space',()=>{
  const source='哈\r\n  哈',text=m=>layout(m).lines[0].cells.map(c=>c.text).join('');
  for(const pos of [1,source.length-1]){
    const m=new Manuscript(source);
    m.selection=caret(pos);
    for(let i=1;i<=3;i++){
      const op=textChange(m,layout(m),' ');
      assert.ok(m.apply(op.edits,op.next));
      assert.equal(text(m),'哈'+' '.repeat(i)+'哈');
      assert.equal(m.source,pos===1?'哈'+'\\ '.repeat(i)+'%\r\n  哈':'哈%\r\n  '+'\\ '.repeat(i)+'哈');
    }
    const full=m.source;
    for(let i=2;i>=0;i--){
      const op=remove(m,layout(m),true);
      assert.ok(m.apply(op.edits,op.next));
      assert.equal(text(m),'哈'+' '.repeat(i)+'哈');
    }
    for(let i=0;i<6;i++)assert.ok(m.history());
    assert.equal(m.source,source);
    for(let i=0;i<3;i++)assert.ok(m.history(true));
    assert.equal(m.source,full);
    const mixed=new Manuscript(source);
    mixed.selection=caret(pos);
    const op=textChange(mixed,layout(mixed),'ABC');
    mixed.apply(op.edits,op.next);
    assert.equal(text(mixed),'哈ABC哈');
    assert.match(mixed.source,/%\r\n  /);
  }
  const m=new Manuscript('汉字');
  m.selection=caret(1);
  const op=textChange(m,layout(m),'  ');
  m.apply(op.edits,op.next);
  assert.equal(m.source,'汉\\ \\ 字');
  assert.equal(text(m),'汉  字');
});

test('deleting a glyph between two physical line endings cannot expose a blank paragraph',()=>{
  for(const [anchor,head,after] of [[2,3,'甲X丙'],[0,3,'X丙'],[2,5,'甲X']]){
    const source='甲\n乙\n丙',m=new Manuscript(source);
    m.selection={anchor,head};
    const del=remove(m,layout(m),true);
    assert.ok(m.apply(del.edits,del.next));
    const type=textChange(m,layout(m),'X');
    assert.ok(m.apply(type.edits,type.next));
    const doc=layout(m);
    assert.equal(doc.lines.length,1);
    assert.equal(doc.lines[0].cells.map(c=>c.text).join(''),after);
    assert.ok(m.history()&&m.history());
    assert.equal(m.source,source);
  }
});
