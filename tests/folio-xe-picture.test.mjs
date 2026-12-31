import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {objectEdit,objectState} from '../apps/web/folio/object-tools.mjs';
import {pictureDrag,resizePicture,cropPicture} from '../apps/web/folio/xe-picture.mjs';

function fixture(options){
  const source=['\\documentclass{article}','\\usepackage{graphicx}','\\begin{document}',
    '\\includegraphics['+options+']{stamp.png}','','Keep this % comment','\\end{document}'].join('\r\n');
  const m=new Manuscript(source,{xe:true});
  const atom=m.doc.blocks[0];
  assert.equal(atom.type,'image');
  m.selection={anchor:atom.from,head:atom.to};
  const obj={atom,from:atom.from,to:atom.to,x:10,y:10,width:100,height:50,measure:400,viewport:{width:200,height:100}};
  const layout={revision:m.revision,objects:[obj]};
  const patch=value=>objectEdit(m,layout,atom,'imagePatch',value);
  function verify(op,expected){
    assert.ok(op);
    m.apply(op.edits,op.next);
    assert.ok(m.source.includes(expected),m.source);
    assert.ok(m.source.endsWith('Keep this % comment\r\n\\end{document}'));
    assert.equal(m.selection.anchor,m.doc.blocks[0].from);
    assert.equal(m.selection.head,m.doc.blocks[0].to);
    m.history();assert.equal(m.source,source);
  }
  return {m,atom,obj,layout,patch,verify};
}

test('Xe picture handles use local width, honor direction and keep the selection',()=>{
  const {m,obj,layout,verify}=fixture('width=4cm,height=2cm');
  for(const dir of ['nw','n','ne','e','se','s','sw','w']){
    const next=pictureDrag(obj,dir,dir.includes('w')?-20:20,dir.includes('n')?-10:10);
    assert.equal(next.ratio,.3);
    assert.equal(next.height,60);
    if(dir.includes('w'))assert.equal(next.x,-10);
    if(dir.includes('n'))assert.equal(next.y,0);
  }
  assert.equal(pictureDrag(obj,'n',20,0),undefined);
  assert.equal(pictureDrag(obj,'e',1000,0).ratio,1);
  verify(resizePicture(m,layout,obj,.3),'[width=0.300\\linewidth]');
});

test('Xe crop accumulates existing margins in natural, not screen units',()=>{
  const {m,obj,layout,verify}=fixture('width=4cm,trim=1in 0pt 2pt 3pt,clip');
  const box={x:15,y:15,width:90,height:40};
  assert.equal(cropPicture(m,layout,{...obj,viewport:null},box),undefined);
  assert.equal(cropPicture(m,layout,obj,{...box,x:-1}),undefined);
  assert.equal(cropPicture(m,layout,obj,obj),undefined);
  verify(cropPicture(m,layout,obj,box),'trim=82.27pt 10pt 12pt 13pt');
  assert.equal(cropPicture(m,layout,obj,box),undefined,'discard stale crop after undo');
});

test('Only bare figure wrappers can be removed from the Image tab',()=>{
  for(const kind of ['figure','wrap']){
    const {m,patch}=fixture('width=4cm'),source=m.source;
    const op=patch({[kind]:true});
    m.apply(op.edits,op.next);
    const atom=m.doc.blocks[0],layout={objects:[{atom}],revision:m.revision};
    assert.ok(objectState(m,layout,atom).picture.canUnwrap);
    const undo=objectEdit(m,layout,atom,'imagePatch',{[kind]:false});
    m.apply(undo.edits,undo.next);
    assert.equal(m.source.slice(m.doc.from),source.slice(source.indexOf('\\begin{document}')+'\\begin{document}'.length));
  }
  const {m,patch}=fixture('width=4cm');
  const op=patch({captionEnabled:true,figure:true});
  m.apply(op.edits,op.next);
  const atom=m.doc.blocks[0],layout={objects:[{atom}],revision:m.revision};
  assert.equal(objectEdit(m,layout,atom,'imagePatch',{figure:false}),undefined);
});

test('Xe Image tab only patches the selected picture and refuses a stale layout',()=>{
  const {m,obj,atom,layout,patch,verify}=fixture('width=0.6\\linewidth');
  const state=objectState(m,layout,atom);
  assert.equal(state.picture.attrs.width,'0.6\\linewidth');
  assert.equal(state.picture.measure,obj.measure);
  assert.equal(patch({width:'-4cm'}),undefined);
  verify(patch({width:'0.45\\linewidth'}),'width=0.45\\linewidth');
  assert.equal(patch({angle:'45'}),undefined);
});
