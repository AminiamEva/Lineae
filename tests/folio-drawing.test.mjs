import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {drawingTarget,drawingEditTarget} from '../apps/web/folio/drawing.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';
import {TikzEditor} from '../apps/web/src/tikz/controllers/tikzEditor.js';
import {parseLibrary} from '../apps/web/src/tikz/components/symbols-meta.js';
import {readFileSync} from 'node:fs';

const document=(body='BeforeAfter',prefix='')=>'\\documentclass{article}\r\n'+prefix+
  '\\begin{document}\r\n'+body+'\r\n\\end{document}';
const drawing='\\begin{tikzpicture}\n\\draw(0,0)--(1,1);\n\\end{tikzpicture}';
const capture=(m,parent,current=()=>true)=>drawingTarget(m,parent,current,op=>m.apply(op.edits,op.next));
const picture=drawing.replaceAll('\n','\r\n');

test('a cached circuit export cannot pass the visual import check if commands would disappear',async()=>{
  const editor=new TikzEditor();
  editor.componentDefs=parseLibrary(readFileSync(new URL('../apps/web/assets/tikz-symbols.svg',import.meta.url),'utf8')).defs;
  editor.recomputeSnap=editor.render=()=>{};
  editor.canvas={setTextwidthCm(){},fit(){}};
  editor.buildDom=()=>{editor.overlay={remove(){}};};
  editor.loadSymbolArtwork=async()=>{};
  const body=picture.replace('\\draw(0,0)--(1,1);',
    '\\unrecognized{keep this} % preserve\r\n\\draw (0,0) to[american resistor] (2,0);');
  let fallback=false;
  editor.open(assert.fail,body,()=>{fallback=true;});
  await Promise.resolve();
  assert.equal(editor.exportCode(),body);
  assert.notEqual(editor.rebuildCode(),body.replaceAll('\r\n','\n'));
  assert.ok(fallback);
  assert.equal(editor.overlay,null);
});

test('reopen only the second picture, keeping mixed line endings, comments and the preamble',()=>{
  const raw=picture.replace('\\draw','% original\n\\unrecognized\\draw');
  const original=document(raw+'\r\n\r\n'+raw,'\\usepackage{tikz}\r\n% preserve\r\n');
  const m=new Manuscript(original);
  const from=original.lastIndexOf(raw),to=from+raw.length;
  const capture=()=>drawingEditTarget(m,null,{drawing:true,from,to},()=>true,op=>m.apply(op.edits,op.next));
  assert.equal(capture(),undefined);
  m.selection={anchor:from,head:to};
  const edit=capture();
  const body=raw.replaceAll('\r\n','\n');
  assert.ok(edit.replace(body));
  assert.equal(m.undo.length,0);
  assert.equal(m.source,original);
  const changed=raw.replace('(1,1)','(2,12)');
  assert.ok(edit.replace(body.replace('(1,1)','(2,12)'),'\\usetikzlibrary{calc}'));
  const after=original.slice(0,from).replace('\\begin{document}','\\usetikzlibrary{calc}\r\n\\begin{document}')+
    changed+original.slice(to);
  assert.equal(m.source,after);
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),changed);
  m.history(false);assert.equal(m.source,original);
  assert.deepEqual(m.selection,{anchor:from,head:to});
  assert.equal(edit.replace(body),false);
  m.history(true);assert.equal(m.source,after);
});

test('drawing, library and package form one CRLF-safe source transaction',()=>{
  const original=document(),m=new Manuscript(original);
  m.selection=caret(original.indexOf('After'));
  const target=capture(m);
  assert.ok(target.insert(drawing,'\\usetikzlibrary{calc}'));
  const expected=document('Before\r\n\r\n'+picture+'\r\n\r\nAfter','\\usepackage{tikz}\r\n\\usetikzlibrary{calc}\r\n');
  assert.equal(m.source,expected);
  assert.equal(m.selection.head,m.source.indexOf('After'));
  assert.equal(target.insert(drawing,''),false);
  m.history(false);assert.equal(m.source,original);
  assert.equal(m.selection.head,m.source.indexOf('After'));
  m.history(true);assert.equal(m.source,expected);
});

test('at a paragraph end or empty line the next keystroke is outside the drawing',()=>{
  for(const body of ['Before','\\strut{}']){
    const m=new Manuscript(document(body,'\\usepackage{circuitikz}\r\n'));
    const part=m.doc.blocks[0];
    m.selection=caret(body==='Before'?part.bodyTo:part.bodyFrom);
    assert.ok(capture(m).insert(drawing,'',true));
    assert.equal(m.source.split('\\usepackage').length,2);
    const {head}=m.selection;
    assert.ok(m.source.startsWith('\\strut{}',head));
    assert.equal(inside(m.doc,head).part.type,'paragraph');
  }
});

test('stale host, moved caret, edited source and existing selection cannot redirect a modal insertion',()=>{
  const m=new Manuscript(document()),at=m.source.indexOf('After');
  m.selection=caret(at);
  const original=m.source;
  assert.equal(capture(m,null,()=>false).insert(drawing,''),false);
  const before=capture(m);
  m.selection=caret(at+1);
  assert.equal(before.insert(drawing,''),false);
  m.selection={anchor:at+1,head:at};
  assert.equal(capture(m),undefined);
  assert.equal(m.source,original);
  assert.equal(m.undo.length,0);
  m.selection=caret(at);
  m.apply([{from:at,insert:'Z'}],caret(at));
  assert.equal(before.insert(drawing,''),false);
  assert.equal(m.source,original.replace('After','ZAfter'));
});

test('chapter drawing needs an existing provider and never writes declarations to the chapter',()=>{
  const parent=document('Root','\\usepackage{tikz}\r\n');
  const child=new Manuscript('BeforeAfter',{inherited:projectProfile(parent)});
  child.selection=caret(6);
  const target=capture(child,parent);
  assert.equal(target.insert(drawing,'',true),false);
  assert.equal(target.insert(drawing,'\\usetikzlibrary{arrows}'),false);
  assert.equal(child.undo.length,0);
  assert.ok(target.insert(drawing,''));
  assert.equal(child.source,'Before\n\n'+drawing+'\n\nAfter');
});

test('studio controls stay local to the Lua paper and do not consume selections',()=>{
  for(const sourceAction of ['TikZ','CircuiTikZ']){
    const button={dataset:{sourceAction}};
    const control=state=>folioControl('insert',button,{}, {lua:true,paragraphReady:true,...state});
    assert.equal(control({view:'paper'}).disabled,false);
    for(const state of [{lua:false},{math:true},{view:'source'},{paragraphReady:false},{hasSelection:true}])
      assert.equal(control(state).disabled,true);
  }
});
