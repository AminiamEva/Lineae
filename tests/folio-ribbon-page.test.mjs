import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {pageControls,pageEdit} from '../apps/web/folio/ribbon-page.mjs';
import {folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';

const body='\\begin{document}\r\nAlpha $x$\n\nBeta\r\n\\end{document}\r\n';
const head='% \\documentclass{book}\r\n\\documentclass[11pt]{article}\r\n% owner\r\n';
test('each global layout control makes one reversible preamble change',()=>{
  const source=head+body,m=new Manuscript(source);
  m.selection={anchor:source.indexOf('Beta')+4,head:source.indexOf('Alpha')};
  const selection=m.selection;
  const values={paper:'a5',orientation:'landscape',preset:'narrow',top:'22mm',bottom:'30pt',
    left:'1in',right:'1.4cm',columns:'2',columnsep:'22',columnseprule:'0.5'};
  for(const [field,value] of Object.entries(values)){
    const op=pageEdit(m,{field,value});
    assert.ok(op,field);
    m.apply(op.edits,op.next);
    assert.equal(pageControls(m)[field],value);
    assert.ok(m.source.endsWith(body));
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Alpha $x$\n\nBeta');
  }
  const after=m.source;
  assert.equal(after.match(/\{geometry\}/g).length,1);
  assert.ok(after.includes('% owner\r\n'));
  assert.doesNotMatch(after.slice(0,m.doc.from),/(?<!\r)\n/);
  for(const field of Object.keys(values))m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  for(const field of Object.keys(values))m.history(true);
  assert.equal(m.source,after);
});

test('a missing owner or unsafe value does not produce a layout transaction',()=>{
  for(const source of ['Body',body,head+'\\geometry{margin=2cm}\n'+body,
    head+'\\documentclass{book}\n'+body,head+'\\begingroup\\usepackage{geometry}\\endgroup\n'+body]){
    const m=new Manuscript(source);
    m.selection=caret(m.doc.from);
    assert.equal(pageControls(m),null);
    assert.equal(pageEdit(m,{field:'paper',value:'a4'}),undefined);
  }
  const m=new Manuscript(head+body);
  m.selection=caret(m.doc.from);
  for(const [field,value] of [['left','99in'],['top','22mm%\n'],['paper','custom'],['columnsep','73'],
    ['columnseprule','-5'],['columns','3'],['orientation','1'],['__proto__','x']])
    assert.equal(pageEdit(m,{field,value}),undefined);
  m.selection=caret(2);
  assert.equal(pageControls(m),null);
});

test('the ribbon reports the committed value separately from the proposed change',()=>{
  const pagePaper={dataset:{},value:'letter'};
  const control=state=>folioControl('layout',pagePaper,{pagePaper},state);
  assert.ok(control({}).disabled);
  assert.deepEqual(control({pageSetup:{paper:'a4'}}),{
    key:'pageSetup',disabled:false,value:{field:'paper',value:'letter'},displayValue:'a4'});
});
