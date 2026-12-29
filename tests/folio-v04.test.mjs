import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {graphicEdit,graphicValues,selectedGraphic} from '../apps/web/folio/graphic-edit.mjs';
import {resizeImage} from '../apps/web/folio/operations.mjs';
import {changedFolioGroups,folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';
import {proseCommands} from '../apps/web/folio/commands.mjs';

test('graphic properties preserve captions, duplicate paths, opaque options and CRLF',()=>{
  const cmd='\\includegraphics[width=0.50\\linewidth,trim=1pt 2pt 3pt 4pt,clip]{same.png}';
  const source=[cmd,'','\\begin{figure}[ht]','\\centering',cmd,
    '% keep','\\caption{A $b$}','\\label{fig:test}','\\end{figure}'].join('\r\n');
  const m=new Manuscript(source);
  const node=m.doc.blocks[1];
  m.selection={anchor:node.from,head:node.to};
  assert.equal(selectedGraphic(m,node),node);
  assert.equal(selectedGraphic(m,m.doc.blocks[0]),undefined);
  assert.equal(graphicValues(source,node).width,'0.50\\linewidth');
  const op=graphicEdit(m,node,{width:'0.38\\linewidth'});
  m.apply(op.edits,op.next);
  assert.equal(m.source,source.slice(0,node.from)+source.slice(node.from).replace('0.50','0.38'));
  assert.equal(selectedGraphic(m,m.doc.blocks[1]),m.doc.blocks[1]);
  assert.ok(m.history(false));
  assert.equal(m.source,source);
  const drag=resizeImage(m,m.doc.blocks[1],0.38);
  m.apply(drag.edits,drag.next);
  assert.equal(m.source,source.slice(0,node.from)+source.slice(node.from).replace('0.50','0.380'));
});

test('graphic controls can add options and reject malformed values',()=>{
  const m=new Manuscript('\\includegraphics{image.png}'),node=m.doc.blocks[0];
  for(const patch of [{angle:15},{path:'other.png'},{width:'0pt'},{height:'3pt]junk'},{scale:'-1'}])
    assert.equal(graphicEdit(m,node,patch),undefined);
  const op=graphicEdit(m,node,{height:'2cm',keepAspect:true});
  m.apply(op.edits,op.next);
  assert.equal(m.source,'\\includegraphics[height=2cm,keepaspectratio]{image.png}');
  assert.equal(graphicValues(m.source,m.doc.blocks[0]).keepAspect,true);
});

test('ribbon routes are scoped to the foreground selection and group',()=>{
  const route=(group,sourceAction,state={})=>folioControl(group,{dataset:{sourceAction}},{align:{}},state);
  for(const [group,names] of [['reference',['ref','eqref','label','cite','fn','toc']],
    ['insert',['newpage','appendix']],['format',['\\TeX','\\LaTeX']]]){
    for(const name of names){
      const action=route(group,name);
      assert.equal(action.key,'prose');
      assert.ok(proseCommands.includes(action.value));
      for(const blocked of ['loading','composing','math','hasSelection','paperBlocked'])
        assert.ok(route(group,name,{[blocked]:true}).disabled);
    }
  }
  assert.equal(route('table','label'),null);
  assert.ok(route('home','B',{image:true}).disabled);
  assert.ok(!route('home','↶',{image:true,canUndo:true}).disabled);
  assert.ok(route('home','B',{paperBlocked:true}).disabled);
  assert.ok(!route('home','↶',{paperBlocked:true,canUndo:true}).disabled);
});

test('layout announcements skip command scans while unknown editing state fails closed',()=>{
  const base={page:1,pages:3,canExport:true,math:false,canUndo:false};
  assert.deepEqual([...changedFolioGroups({...base,page:2,pages:4,phase:'pending'},base)],[]);
  assert.deepEqual([...changedFolioGroups({...base,canExport:false,canUndo:true},base)].sort(),['files','home']);
  assert.equal(changedFolioGroups({...base,math:true},base),undefined);
  assert.equal(changedFolioGroups({...base,newPermission:true},base),undefined);
  assert.equal(changedFolioGroups(null,base),undefined);
});

test('single wrapped and wide figures keep float geometry, caption and label on resize',()=>{
  for(const [env,opts] of [['wrapfigure','[12]{R}[2pt]{.4\\textwidth}'],['figure*','[tb]']]){
    const source=String.raw`\begin{${env}}${opts}
% preserve me
\centering
\includegraphics[width=.4\textwidth]{img.png}
\caption{Test}
\label{fig:demo}
\end{${env}}`;
    const m=new Manuscript(source),node=m.doc.blocks[0];
    assert.equal(node.type,'image');
    const change=resizeImage(m,node,.3);
    m.apply(change.edits,change.next);
    assert.equal(m.source,source.replace('width=.4','width=0.300'));
    assert.ok(m.history(false));
    assert.equal(m.source,source);
  }
  for(const args of ['{bad}{3cm}','{l}{3cm}\\includegraphics{second}']){
    const m=new Manuscript(String.raw`\begin{wrapfigure}${args}\includegraphics{img}\end{wrapfigure}`);
    assert.equal(m.doc.blocks[0].type,'raw');
  }
});
