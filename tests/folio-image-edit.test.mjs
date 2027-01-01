import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {remove,resizeImage,textChange} from '../apps/web/folio/operations.mjs';
import {copyPicture,pastePicture,editPicture,imageSelectionState,extendImageSelection,appendSubfigure} from '../apps/web/folio/image-edit.mjs';

const picture='\\includegraphics[width=.3\\linewidth]{plot.png}';
const document=body=>'\\documentclass{article}\r\n\\usepackage{graphicx}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
function selected(m){
  return m.doc.blocks.find(node=>node.type==='image'&&node.from===Math.min(m.selection.anchor,m.selection.head));
}
function choose(m,index=0){
  const node=m.doc.blocks.filter(b=>b.type==='image')[index];
  assert.ok(node);
  m.selection={anchor:node.to,head:node.from};
  return m;
}
function edit(m,patch,command='imageEdit'){
  const {edits,next}=editPicture(m,selected(m),command,patch)??{};
  assert.ok(edits?.length,JSON.stringify(patch));
  m.apply(edits,next);
  assert.equal(m.selection.anchor,selected(m)?.to);
  assert.doesNotMatch(m.source,/(?<!\r)\n/);
}
function state(m){
  return imageSelectionState(m,selected(m),{objects:[],width:640},{loaded:()=>null});
}

test('paper copy preserves image source and selection but never duplicates a label or accepts a foreign token',()=>{
  const image='\\begin{figure}[t]\r\n\\centering '+picture+'\r\n\\caption{图 1}\\label{fig:one}\r\n\\end{figure}';
  const source=document('Before.\r\n\r\n'+image+'\r\n\r\nAfter.');
  const m=choose(new Manuscript(source)),node=selected(m);
  const layout={objects:[{from:node.from,to:node.to,atom:node}]};
  const item=copyPicture(m,layout);
  assert.equal(item.source,image);
  assert.equal(pastePicture(new Manuscript(source),item),undefined);
  assert.equal(pastePicture(m,{source:image}),undefined);
  const paste=pastePicture(m,item);
  m.apply(paste.edits,paste.next);
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),image.replace('\\label{fig:one}',''));
  assert.equal(m.source.split('\\label{fig:one}').length,2);
  assert.equal(m.doc.blocks.filter(b=>b.type==='image').length,2);
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,{anchor:node.to,head:node.from});
  const cut=remove(m,layout,false);
  m.apply(cut.edits,cut.next);
  const restore=pastePicture(m,item);
  m.apply(restore.edits,restore.next);
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),image);
  assert.equal(m.source.split('\\label{fig:one}').length,2);
  m.selection={anchor:m.source.indexOf('Before'),head:m.source.indexOf('Before')+3};
  assert.equal(pastePicture(m,item),undefined,'an image cannot consume prose');
});

test('duplicate one inline image then delete and type at that address',()=>{
  const source=document('Before '+picture+' after.');
  const m=new Manuscript(source);
  const atom=m.doc.blocks[0].runs.find(r=>r.type==='image');
  m.selection={anchor:atom.from,head:atom.to};
  const layout={objects:[{...atom,atom}],lines:[]};
  const paste=pastePicture(m,copyPicture(m,layout));
  m.apply(paste.edits,paste.next);
  assert.equal(m.source,source.replace(picture,picture+picture));
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),picture);
  const part=m.doc.blocks[0];
  layout.lines=[{part,cells:part.runs}];
  const del=remove(m,layout,false);
  m.apply(del.edits,del.next);
  assert.equal(m.source,source);
  const type=textChange(m,layout,'Q');
  m.apply(type.edits,type.next);
  assert.equal(m.source,source.replace(picture,picture+'Q'));
  for(let i=0;i<3;i++)m.history();
  assert.equal(m.source,source);
});
function checkHistory(m,source){
  const final=m.source,count=m.undo.length;
  for(let i=0;i<count;i++)m.history();
  assert.equal(m.source,source);
  assert.equal(m.selection.anchor,selected(m)?.to);
  for(let i=0;i<count;i++)m.history(true);
  assert.equal(m.source,final);
  assert.equal(m.selection.anchor,selected(m)?.to);
}

test('an inspector input belongs to one image occurrence and one manuscript revision',()=>{
  const m=choose(new Manuscript(document(picture+'\r\n\r\n'+picture)));
  const first=state(m).imageKey;
  assert.equal(state(m).imageKey,first);
  choose(m,1);
  const second=state(m).imageKey;
  assert.notEqual(second,first);
  edit(m,{angle:'15'});
  const edited=state(m).imageKey;
  assert.notEqual(edited,second);
  m.history();
  assert.notEqual(state(m).imageKey,edited);
});

test('picture inspector edits only the selected occurrence and keeps the reversed selection',()=>{
  const source=document(picture+'\r\n\r\nText.\r\n\r\n'+picture);
  const m=choose(new Manuscript(source),1);
  for(const patch of [{width:'0.4\\textwidth'},{angle:'45'},{origin:'c'},{flipH:true},{flipV:true},
    {border:true},{borderWidth:'0.8pt'},{background:'#00FF00'}])edit(m,patch);
  assert.ok(m.source.includes(picture+'\r\n\r\nText.'));
  assert.ok(m.source.includes('\\usepackage{xcolor}\r\n'));
  assert.ok(m.source.includes('\\colorbox[HTML]{00FF00}{{\\setlength{\\fboxrule}{0.8pt}\\fbox{\\scalebox{1}[-1]{\\reflectbox{'));
  assert.ok(m.source.includes('[width=0.4\\textwidth,angle=45,origin=c]'));
  checkHistory(m,source);
});

test('caption, label, fixed placement and wrapping are reversible source edits',()=>{
  const source=document(picture);
  const m=choose(new Manuscript(source));
  for(const patch of [{figure:true,align:'center',centered:true},{fixed:true,placement:null},
    {captionEnabled:true,figure:true},{caption:'中文 图'},{captionPosition:'above'},
    {label:'fig:key'},{align:'right',centered:false}])edit(m,patch);
  assert.ok(m.source.includes('\\usepackage{float}'));
  assert.equal(state(m).imageCaption,'中文 图');
  assert.ok(m.source.indexOf('\\caption{')<m.source.indexOf(picture));
  assert.equal(editPicture(m,selected(m),'imageEdit',{captionEnabled:false}),undefined);
  for(const patch of [{wrap:true},{wrapSide:'l'},{wrapLines:'3'},{wrapOverhang:'1mm'}])edit(m,patch);
  assert.ok(m.source.includes('\\begin{wrapfigure}[3]{l}[1mm]{.3\\linewidth}'));
  assert.ok(m.source.includes('\\includegraphics[width=\\linewidth]{plot.png}'));
  assert.ok(m.source.includes('\\label{fig:key}'));
  edit(m,{wrap:false});
  assert.ok(m.source.includes('\\begin{figure}'));
  assert.ok(m.source.includes(picture));
  checkHistory(m,source);
});

test('unrelated authored options, short caption, comments and keys survive numeric edits',()=>{
  const source=document('\\begin{figure}[htbp]\r\n% no edit\r\n\\centering\r\n'+picture+
    '\r\n\\caption[Short]{Long text}\\label{fig:full}\r\n\\end{figure}');
  const m=choose(new Manuscript(source));
  edit(m,{width:'2cm'});
  assert.equal(m.source,source.replace('.3\\linewidth','2cm'));
  for(const patch of [{angle:'25\\relax'},{captionEnabled:false},{captionNumbered:false},{width:'4cm,angle=13'}])
    assert.equal(editPicture(m,selected(m),'imageEdit',patch),undefined);
  checkHistory(m,source);
});

test('a chapter can apply a style only when the root provides its package',()=>{
  const m=choose(new Manuscript(picture,{inherited:projectProfile(document('First.'))}));
  assert.equal(editPicture(m,selected(m),'imageEdit',{wrap:true}),undefined);
  const withPackage=choose(new Manuscript(picture,{inherited:projectProfile(document('First.').replace('{graphicx}','{graphicx,wrapfig}'))}));
  const op=editPicture(withPackage,selected(withPackage),'imageEdit',{wrap:true});
  assert.ok(op?.edits);
  withPackage.apply(op.edits,op.next);
  assert.doesNotMatch(withPackage.source,/usepackage/);
  checkHistory(withPackage,picture);
});

test('spacing changes affect the preamble and keep the selected picture',()=>{
  const source=document(picture);
  const m=choose(new Manuscript(source));
  edit(m,{...state(m).imageSpacing,textfloatsep:'17pt'},'imageSpacing');
  assert.ok(m.source.includes('\\setlength{\\textfloatsep}{17pt}'));
  assert.ok(m.source.endsWith('\\begin{document}\r\n'+picture+'\r\n\\end{document}'));
  checkHistory(m,source);
});


test('adjacent images combine into individually editable subfigures, then split without losing labels',()=>{
  const source=document(picture+'\r\n\r\n'+picture);
  const m=choose(new Manuscript(source));
  m.selection=extendImageSelection(m,m.doc.blocks[1]);
  assert.equal(imageSelectionState(m).imageCount,2);
  const op=editPicture(m,null,'imageGroup');
  assert.ok(op?.edits);
  m.apply(op.edits,op.next);
  assert.ok(m.source.includes('\\usepackage{subcaption}'));
  const group=m.doc.blocks[0];
  assert.equal(group.pictures.length,2);
  const second=group.pictures[1];
  m.selection={anchor:second.from,head:second.to};
  for(const patch of [{width:'0.3\\textwidth'},{pos:'b'},{captionEnabled:true,caption:'乙图'},{label:'fig:second'}]){
    const target=m.doc.blocks[0].pictures[1];
    const op=editPicture(m,target,'imageSubfigure',patch);
    assert.ok(op?.edits,JSON.stringify(patch));
    m.apply(op.edits,op.next);
    assert.equal(m.selection.head,m.doc.blocks[0].pictures[1].to);
  }
  assert.ok(m.source.includes('\\begin{subfigure}[b]{0.3\\textwidth}'));
  const {edits,next}=editPicture(m,m.doc.blocks[0].pictures[1],'imageUngroup');
  m.apply(edits,next);
  assert.equal(m.doc.blocks.length,2);
  assert.ok(m.source.includes('\\caption{乙图}\\label{fig:second}'));
  assert.equal(m.doc.blocks[1].width,'0.3\\textwidth');
  assert.equal(m.selection.head,m.doc.blocks[1].to);
  while(m.undo.length)m.history();
  assert.equal(m.source,source);
});
test('grouping never sweeps text, comments or an authored group caption into a replacement',()=>{
  for(const gap of ['prose','% keep']){
    const m=choose(new Manuscript(document(picture+'\r\n\r\n'+gap+'\r\n\r\n'+picture)));
    assert.equal(extendImageSelection(m,m.doc.blocks.at(-1)),undefined);
  }
  const child='\\begin{subfigure}{.45\\textwidth}'+picture+'\\end{subfigure}';
  const m=new Manuscript(document('\\begin{figure}'+child+'\\hfill '+child+'\\caption{Combined}\\end{figure}'));
  const target=m.doc.blocks[0].pictures[0];
  m.selection={anchor:target.from,head:target.to};
  assert.equal(editPicture(m,target,'imageUngroup'),undefined);
});
test('ungroup keeps exact absolute sizes and carries an unclaimed outer caption and label to the last picture',()=>{
  const child=(width,caption='')=>'\\begin{subfigure}{.45\\textwidth}\r\n\\centering\r\n'+
    picture.replace('.3\\linewidth',width)+caption+'\r\n\\end{subfigure}';
  const suffix='\r\n\\caption[Short]{图题 1}\r\n\\label{fig:pair}\r\n';
  const make=(width,last,tail='')=>{
    const source=document('\\begin{figure}\r\n\\centering\r\n'+child(width)+'\\hfill '+child('\\linewidth',last)+tail+'\\end{figure}');
    const m=new Manuscript(source);
    const first=m.doc.blocks[0].pictures[0];
    m.selection={anchor:first.from,head:first.to};
    return [m,first,source];
  };
  const [m,first,source]=make('1cm','',suffix);
  assert.equal(imageSelectionState(m,first).imageSubfigure.canSplit,true);
  const op=editPicture(m,first,'imageUngroup');
  assert.ok(op?.edits);
  m.apply(op.edits,op.next);
  assert.equal(m.doc.blocks.length,2);
  assert.equal(m.doc.blocks[0].width,'1cm');
  assert.equal(m.doc.blocks[1].width,'.45\\textwidth');
  assert.ok(m.source.includes(suffix+'\\end{figure}'));
  const split=m.source;
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,{anchor:first.from,head:first.to});
  m.history(true);
  assert.equal(m.source,split);
  for(const [model,pic] of [make('.5\\linewidth',''),make('1cm','\\caption{other}',suffix),
    make('1cm','','% keep\r\n'+suffix)]){
    assert.equal(imageSelectionState(model,pic).imageSubfigure.canSplit,false);
    assert.equal(editPicture(model,pic,'imageUngroup'),undefined);
  }
});
test('editing a subfigure label preserves delimiter comments and protects nonliteral keys',()=>{
  const body=label=>document('\\begin{figure}\\begin{subfigure}{.4\\textwidth}'+picture+
    '\\caption{Example}'+label+'\\end{subfigure}\\end{figure}');
  const source=body('\\label% keep\r\n{fig:x}');
  const m=new Manuscript(source);
  const first=()=>m.doc.blocks[0].pictures[0];
  m.selection={anchor:first().from,head:first().to};
  for(const label of ['fig:y',null]){
    const op=editPicture(m,first(),'imageSubfigure',{label});
    m.apply(op.edits,op.next);
    assert.equal(m.source,label?source.replace('fig:x','fig:y'):body('% keep\r\n'));
  }
  m.history();m.history();
  assert.equal(m.source,source);
  const nonliteral=new Manuscript(body('\\label{fig:x% inner\r\n}'));
  const pic=nonliteral.doc.blocks[0].pictures[0];
  nonliteral.selection={anchor:pic.from,head:pic.to};
  assert.equal(editPicture(nonliteral,pic,'imageSubfigure',{label:'clean'}),undefined);
});
test('append a child before the group caption and edit only its long title and label',()=>{
  const body='\\begin{figure}\r\n\\centering\r\n\\begin{subfigure}{.45\\textwidth}'+picture+
    '\\caption{child}\\label{fig:first}\\end{subfigure}\r\n';
  const tail='\\caption[Short]{中文题注}% keep\r\n\\label{fig:all}\r\n\\end{figure}';
  const source=document(body+tail).replace('{graphicx}','{graphicx,subcaption}');
  const m=new Manuscript(source);
  const first=m.doc.blocks[0].pictures[0];
  m.selection={anchor:first.to,head:first.from};
  const add=appendSubfigure(m,first,'files/plot.png');
  assert.ok(add);
  m.apply(add.edits,add.next);
  const second=()=>m.doc.blocks[0].pictures[1];
  assert.deepEqual(m.selection,{anchor:second().from,head:second().to});
  assert.ok(m.source.includes('files/plot.png'));
  assert.ok(m.source.includes(tail));
  assert.equal(appendSubfigure(m,first,'stale.png'),undefined);
  const group=patch=>editPicture(m,second(),'imageSubfigure',{group:patch});
  assert.equal(group({label:'fig:first'}),undefined);
  assert.equal(group({captionEnabled:false}),undefined);
  assert.equal(group({captionEnabled:false,caption:''}),undefined);
  const append=m.source;
  for(const patch of [{caption:'新题注'},{label:'fig:both'}]){
    const op=group(patch);
    m.apply(op.edits,op.next);
  }
  assert.equal(m.source,append.replace('中文题注','新题注').replace('fig:all','fig:both'));
  const final=m.source;
  for(let i=0;i<3;i++)m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,{anchor:first.to,head:first.from});
  for(let i=0;i<3;i++)m.history(true);
  assert.equal(m.source,final);
});
test('a group field never flattens a styled title or guesses between multiple labels',()=>{
  const body='\\begin{figure}\\begin{subfigure}{.45\\textwidth}'+picture+'\\end{subfigure}';
  for(const title of ['\\caption{\\textit{Styled}}','\\caption{Title\\label{a}}','\\caption{Title}\\label{a}\\label{b}']){
    const source=document(body+title+'\\end{figure}');
    const m=new Manuscript(source),node=m.doc.blocks[0].pictures[0];
    m.selection={anchor:node.from,head:node.to};
    assert.equal(editPicture(m,node,'imageSubfigure',{group:{caption:'new'}}),undefined);
    if(title.includes('\\label')){
      assert.equal(appendSubfigure(m,node,'new.png'),undefined);
      assert.equal(editPicture(m,node,'imageSubfigure',{group:{label:'new'}}),undefined);
    }
    assert.equal(m.source,source);
  }
});
test('resizing a wrapped image updates the outer and inner dimensions in a single edit',()=>{
  const m=choose(new Manuscript(document('\\begin{wrapfigure}{r}{.4\\textwidth}\r\n'+picture+'\r\n\\end{wrapfigure}')));
  const {edits,next}=resizeImage(m,m.doc.blocks[0],.52);
  assert.equal(edits.length,1);
  m.apply(edits,next);
  assert.equal(m.doc.blocks[0].width,'0.520\\textwidth');
  assert.ok(m.source.includes('\\begin{wrapfigure}{r}{0.520\\textwidth}'));
  choose(m);
  edit(m,{width:'0.6\\textwidth',wrapWidth:'0.6\\textwidth'});
  assert.ok(m.source.includes('\\begin{wrapfigure}{r}{0.6\\textwidth}'));
});

test('wrap a decorated image without reconstructing the frame or applying linewidth twice',()=>{
  const source=document('\\begin{figure}\r\n\\centering\r\n'+picture+'\r\n\\caption{Test}\\label{fig:1}\r\n\\end{figure}\r\n\r\nText');
  const m=choose(new Manuscript(source));
  for(const patch of [{border:true},{borderWidth:'0.8pt'},{borderColor:'#1030EF'},{background:'#FFDDCC'}])edit(m,patch);
  const framed=m.source.slice(selected(m).from,selected(m).to);
  edit(m,{wrap:true});
  const wrapped=framed.replace('\\begin{figure}','\\begin{wrapfigure}{r}{.3\\linewidth}')
    .replace('width=.3\\linewidth','width=\\linewidth').replace('\\end{figure}','\\end{wrapfigure}');
  assert.equal(m.source.slice(selected(m).from,selected(m).to),wrapped);
  assert.equal(state(m).imageAttrs.width,'.3\\linewidth');
  edit(m,{width:'0.45\\linewidth',wrapWidth:'0.45\\linewidth'});
  assert.equal(m.source.slice(selected(m).from,selected(m).to),wrapped.replace('.3\\linewidth','0.45\\linewidth'));
  edit(m,{wrap:false});
  assert.equal(m.source.slice(selected(m).from,selected(m).to),framed.replace('.3\\linewidth','0.45\\linewidth'));
  edit(m,{wrap:true});
  // The panel only supplies wrapWidth on growth. A smaller physical width
  // must not become a relative width inside the existing narrow wrapper.
  edit(m,{width:'0.2\\linewidth'});
  assert.equal(m.source.slice(selected(m).from,selected(m).to),wrapped.replace('.3\\linewidth','0.2\\linewidth'));
  edit(m,{wrap:false});
  assert.equal(m.source.slice(selected(m).from,selected(m).to),framed.replace('.3\\linewidth','0.2\\linewidth'));
  checkHistory(m,source);
});
test('resizing a graphic with explicit dimensions clears the free height and preserves the crop',()=>{
  const source=document('\\includegraphics[width=3cm,height=2cm,clip,trim=1pt 0pt 0pt 0pt]{plot.png}');
  const m=choose(new Manuscript(source));
  const {edits,next}=resizeImage(m,selected(m),.45);
  m.apply(edits,next);
  assert.equal(m.source,source.replace('width=3cm,height=2cm','width=0.450\\linewidth'));
  m.history();
  assert.equal(m.source,source);
});
