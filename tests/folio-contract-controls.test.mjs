import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret} from '../apps/web/folio/model.mjs';
import {ruleState,changeRule} from '../apps/web/folio/table-rules.mjs';
import {graphicSpacing,changeGraphicSpacing,graphicEdit,graphicValues} from '../apps/web/folio/graphic-edit.mjs';
import {cropDrag} from '../apps/web/src/editor/image-crop.mjs';

const table=String.raw`\begin{table}[ht]
\centering
\renewcommand{\arraystretch}{1.25}
\begin{tabular}{l c r}
\toprule
A & B & C \\
\midrule
D & E & F \\
G & H & I \\
\bottomrule
\end{tabular}
\caption{Keep me}\label{tab:key}
\end{table}`.replaceAll('\n','\r\n');

test('ribbon rules patch verified boundaries, keep the current cell and undo exactly',()=>{
  const m=new Manuscript(table);
  m.selection=caret(table.indexOf('E & F'));
  const actions=[['leftRule',true],['rightRule',true],['middleVerticalRule',true],
    ['topRule',false],['bottomRule',false],['midRuleMode','all'],['arrayStretch','1.5'],
    ['midRuleMode','none'],['middleVerticalRule',false],['topRule',true],['bottomRule',true]];
  for(const [key,value] of actions){
    const result=changeRule(m,key,value);
    assert.ok(result,key);
    m.apply(result.edits,result.next);
    const {block}=inside(m.doc,m.selection.head);
    assert.equal(block.type,'table');
    assert.equal(ruleState(m.source,block)[key],value,key);
    assert.equal(m.source[m.selection.head],'E');
    assert.ok(m.source.endsWith('\\caption{Keep me}\\label{tab:key}\r\n\\end{table}'));
  }
  for(const _ of actions)m.history();
  assert.equal(m.source,table);
  assert.equal(changeRule(m,'arrayStretch','9'),undefined);
  const mixed=new Manuscript(table.replace('l c r','l|c r'));
  assert.equal(changeRule(mixed,'middleVerticalRule',false),undefined);
});

test('rotations, nested reflections and crop coexist with resize and exact undo',()=>{
  const original='\\begin{figure}\r\n\\includegraphics[width=3cm]{x.png}% keep\r\n\\caption{Test}\\end{figure}';
  const m=new Manuscript(original);
  const edits=[{flipH:true},{flipV:true},{angle:'-30'},{origin:'rb'},{width:'4cm'},
    {flipH:false},{flipV:false},{trim:['1.500bp','0.000bp','3.000bp','0.000bp']}];
  for(const patch of edits){
    const op=graphicEdit(m,m.doc.blocks[0],patch);
    assert.ok(op,JSON.stringify(patch));
    m.apply(op.edits,op.next);
    const node=m.doc.blocks[0];
    assert.equal(node.type,'image');
    assert.equal(m.selection.head,node.to);
    assert.ok(m.source.endsWith('% keep\r\n\\caption{Test}\\end{figure}'));
    const values=graphicValues(m.source,node);
    for(const [k,v] of Object.entries(patch))assert.deepEqual(values[k],v);
  }
  assert.doesNotMatch(m.source,/reflectbox|scalebox/);
  for(const _ of edits)m.history();
  assert.equal(m.source,original);
  for(const patch of [{flipV:'false'},{angle:'370'},{origin:'bad'},{trim:['1cm']},{angle:'0,clip'}])
    assert.equal(graphicEdit(m,m.doc.blocks[0],patch),undefined);
  const start={width:100,height:60,left:0,right:0,top:0,bottom:0};
  assert.deepEqual(cropDrag(start,'se',-200,-100),{left:0,right:84,top:0,bottom:44});
});

test('figure, alignment, caption, label and wrap patches protect the graphic and its comment',()=>{
  const nl='\r\n',graphic='\\includegraphics[width=0.48\\textwidth]{example.png}% preserve';
  const source=['\\begin{center}',graphic,'\\end{center}'].join(nl);
  const m=new Manuscript(source);
  const op=patch=>{
    const action=graphicEdit(m,m.doc.blocks[0],patch);
    assert.ok(action,JSON.stringify(patch));
    m.apply(action.edits,action.next);
    assert.equal(m.doc.blocks[0].type,'image');
    assert.equal(m.doc.blocks[0].to,m.selection.head);
    assert.ok(!m.source.replaceAll(nl,'').includes('\n'));
    return graphicValues(m.source,m.doc.blocks[0]);
  };
  assert.ok(op({figure:true}).figure);
  assert.equal(op({align:'right',centered:false}).align,'right');
  assert.ok(op({captionEnabled:true,figure:true}).captionEnabled);
  assert.equal(op({captionPosition:'above'}).captionPosition,'above');
  assert.equal(op({captionNumbered:false}).captionNumbered,false);
  op({captionNumbered:true});
  assert.equal(op({label:'fig:one'}).label,'fig:one');
  assert.equal(graphicEdit(m,m.doc.blocks[0],{captionEnabled:false,figure:true}),undefined);
  op({label:null});
  op({captionEnabled:false,figure:true});
  op({figure:false});
  assert.equal(op({wrap:true,figure:false}).wrapWidth,'0.48\\textwidth');
  assert.equal(op({wrapSide:'l'}).wrapSide,'l');
  op({wrap:false});
  assert.ok(m.source.includes(graphic));
  while(m.undo.length)m.history();
  assert.equal(m.source,source);
});

test('global graphic spacing edits only the active preamble and restores CRLF exactly',()=>{
  const source=['\\documentclass{article}','% untouched','\\begin{document}','Hello','\\end{document}'].join('\r\n');
  const m=new Manuscript(source);
  m.selection=caret(source.indexOf('Hello'));
  for(const value of ['17pt','23pt']){
    const op=changeGraphicSpacing(m,{intextsep:value});
    m.apply(op.edits,op.next);
    assert.equal(graphicSpacing(m).intextsep,value);
    assert.equal(m.selection.head,m.source.indexOf('Hello'));
    assert.equal(m.source.split('% lineae:image-spacing:start').length,2);
    assert.ok(m.source.endsWith(source.slice(source.indexOf('\\begin'))));
    assert.doesNotMatch(m.source,/(?<!\r)\n/);
  }
  assert.equal(changeGraphicSpacing(m,{intextsep:'-1pt'}),undefined);
  assert.equal(graphicSpacing(new Manuscript(m.source.replace('spacing:start','spacing:start\r\n% annotation'))),undefined);
  m.history();m.history();assert.equal(m.source,source);
});
