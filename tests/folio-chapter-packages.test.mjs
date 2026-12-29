import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {format,textChange} from '../apps/web/folio/operations.mjs';
import {missingProjectPackage,withPackages} from '../apps/web/folio/prose.mjs';

const entry=preamble=>'\\documentclass{article}\r\n'+preamble+'\r\n\\begin{document}\\input{b/body}\\end{document}';
const chapter=(preamble,source='First Body last.\r\n')=>new Manuscript(source,{xe:true,inherited:projectProfile(entry(preamble),true)});
const resize=m=>proseCommandEdit(m,'resizebox',{width:'1cm',height:'!',text:'probe'});
const reference=m=>proseCommandEdit(m,'eqref',{key:'eq:a'});

test('missing chapter packages leave the caret, reverse selection and redo intact',()=>{
  const m=chapter('% \\usepackage{graphicx,xcolor}\r\n\\iffalse\\usepackage{amsmath,ulem}\\fi');
  m.selection=caret(5);
  const edit=textChange(m,null,'!');
  m.apply(edit.edits,edit.next);
  m.history();
  const revision=m.revision;
  assert.equal(missingProjectPackage(m,['graphicx']),'graphicx');
  assert.equal(missingProjectPackage(m,['amsmath']),'amsmath');
  assert.equal(missingProjectPackage(m,['bold','strike']),'ulem');
  assert.equal(missingProjectPackage(m,['color:red']),'xcolor');
  const noop={edits:[],next:caret(0)};
  assert.equal(withPackages(m,noop,['graphicx']),noop);
  assert.equal(resize(m),undefined);
  assert.equal(reference(m),undefined);
  assert.deepEqual(m.selection,caret(5));
  m.selection={anchor:10,head:6};
  assert.equal(resize(m),undefined);
  for(const mark of ['strike','color:red','background:blue']){
    const op=format(m,mark);
    assert.ok(op);
    assert.equal(withPackages(m,op,[mark]),undefined);
  }
  assert.deepEqual(m.selection,{anchor:10,head:6});
  assert.equal(m.revision,revision);
  assert.equal(m.source,'First Body last.\r\n');
  assert.ok(m.history(true));
  assert.equal(m.source,'First! Body last.\r\n');
});

test('chapter commands reuse package providers or user definitions without editing the preamble',()=>{
  for(const preamble of ['\\usepackage{graphicx,amsmath,ulem,xcolor}',
    '\\usepackage{graphics,mathtools,ulem,color}',
    '\\let\\eqref\\ref\r\n\\newcommand{\\resizebox}[3]{#3}\r\n\\let\\sout\\emph\r\n\\usepackage{xcolor}']){
    const m=chapter(preamble);
    m.selection=caret(5);
    for(const make of [resize,reference]){
      const op=make(m);
      assert.equal(op.edits.length,1);
      assert.equal(op.edits[0].from,5);
      assert.ok(m.apply(op.edits,op.next));
      assert.equal(m.source,'First'+(make===resize?'\\resizebox{1cm}{!}{probe}':'\\eqref{eq:a}')+' Body last.\r\n');
      assert.ok(m.history());
    }
    m.selection={anchor:10,head:6};
    for(const mark of ['strike','color:red','background:blue']){
      const op=format(m,mark);
      assert.ok(op);
      assert.equal(withPackages(m,op,[mark]),op);
    }
  }
});

test('explicit source, plain fragments, removal and standalone package insertion keep their semantics',()=>{
  const m=chapter('');
  const raw='\\sout{Body}';
  m.apply([{from:6,to:10,insert:raw}],caret(12));
  assert.equal(m.source,'First '+raw+' last.\r\n');
  m.selection={anchor:12,head:16};
  const remove=format(m,'strike');
  assert.ok(remove);
  assert.equal(withPackages(m,remove,['strike']),remove);
  assert.ok(resize(new Manuscript('Body')));
  const full=new Manuscript(entry('').replace('\\input{b/body}','Body'),{xe:true,inherited:m.doc.inherited});
  const op=reference(full);
  assert.equal(op.edits[0].insert,'\\usepackage{amsmath}\r\n');
  assert.ok(full.apply(op.edits,op.next));
  assert.ok(full.history());
  assert.equal(full.source,entry('').replace('\\input{b/body}','Body'));
});
