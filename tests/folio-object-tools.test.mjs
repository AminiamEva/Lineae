import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {objectState,objectEdit} from '../apps/web/folio/object-tools.mjs';
import {resizeImage,tableAction} from '../apps/web/folio/operations.mjs';
import {xeRanges} from '../apps/web/folio/xe-source.mjs';

const R=String.raw;
const manuscript=(body,preamble='')=>new Manuscript(
  ['\\documentclass{article}',preamble,'\\begin{document}',body,'\\end{document}'].join('\r\n'),{xe:true});
const grid=(cols,body='A & B\\\\ C & D')=>manuscript('\\begin{tabular}{'+cols+'}'+body+'\\end{tabular}');
const layoutFor=m=>({revision:m.revision,objects:[],lines:m.doc.blocks.flatMap(block=>
  (block.rows??[]).flat().map(part=>({block,part,cells:part.runs})))});
function select(m,r,c,y=r,x=c){
  const {rows}=m.doc.blocks[0];
  m.selection={anchor:rows[r][c].bodyFrom,head:rows[y][x].bodyTo};
}
function commit(m,op){
  const {source,selection}=m;
  assert.ok(op?.edits.length);
  m.apply(op.edits,op.next);
  const result=m.source;
  assert.notEqual(result,source);
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  m.history(true);
  assert.equal(m.source,result);
}
const perform=(m,key)=>commit(m,objectEdit(m,layoutFor(m),null,key));

test('Merge and split source-backed cells preserve the float, boundaries and label',()=>{
  const m=manuscript(R`\begin{table}[ht]\centering\begin{tabular}{|c|r|}A & B\\ C & D\end{tabular}\caption{Cap}\label{t}\end{table}`);
  select(m,0,0,0,1);
  const old=m.source;
  const state=objectState(m,layoutFor(m));
  assert.equal(state.canMergeCells,true);
  perform(m,'mergeCells');
  assert.equal(m.source,old.replace('A & B',R`\multicolumn{2}{|c|}{A B}`));
  assert.equal(m.selection.head,m.doc.blocks[0].rows[0][0].bodyTo);
  perform(m,'splitCell');
  assert.equal(m.doc.blocks[0].rows[0].length,2);
  assert.ok(m.source.includes(R`\multicolumn{1}{|c|}{A B}`));
});

test('Only an observed linear range may own a span, including a reverse selection',()=>{
  const m=grid('lll','A & B & C\\\\ D & E & F');
  select(m,0,0,1,2);
  assert.equal(objectEdit(m,layoutFor(m),null,'mergeCells'),undefined);
  select(m,0,0,0,2);
  const layout=layoutFor(m);
  layout.lines.splice(1,1);
  assert.equal(objectEdit(m,layout,null,'mergeCells'),undefined);
  m.selection={anchor:m.selection.head,head:m.selection.anchor};
  perform(m,'mergeCells');
  assert.equal(m.doc.blocks[0].rows[0][0].columns,3);
});

test('A vertical merge adds multirow in the owning preamble and split restores cells',()=>{
  const m=grid('cc');
  select(m,0,0,1,0);
  perform(m,'mergeCells');
  assert.match(m.source,/\\usepackage\{multirow\}\r\n\\begin\{document\}/);
  assert.ok(m.source.includes(R`\multirow{2}{*}{A C}`));
  perform(m,'splitCell');
  assert.ok(!m.source.includes('\\multirow'));
  const child=new Manuscript(R`\begin{tabular}{ll}A&B\\C&D\end{tabular}`,{xe:true});
  select(child,0,0,1,0);
  assert.equal(objectEdit(child,layoutFor(child),null,'mergeCells'),undefined);
});

test('Fit uses TeX line width and preserves alignment on paragraph columns',()=>{
  const m=grid('|c|r|');
  select(m,0,0);
  perform(m,'fitTable');
  assert.deepEqual(m.doc.blocks[0].align,['c','r']);
  assert.ok(m.source.includes(R`\dimexpr(\linewidth-3\arrayrulewidth)/2-2\tabcolsep\relax`));
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),'A');
  perform(m,'leftCell');
  assert.deepEqual(m.doc.blocks[0].align,['l','r']);
  assert.equal((m.source.match(/usepackage\{array\}/g)??[]).length,1);
});

test('Distributing text columns preserves the original rules, total width and cell bytes',()=>{
  const m=grid('p{12pt}|p{18pt}');
  select(m,0,0);
  const old=m.source;
  perform(m,'distribute');
  assert.equal(m.source,old.replace('p{12pt}|p{18pt}','p{15.0000pt}|p{15.0000pt}'));
});

test('Adding or removing a fitted column adjusts every width and the bar budget',()=>{
  const m=grid('|c|r|');
  select(m,0,0);
  perform(m,'fitTable');
  const before=m.source;
  for(const [key,column] of [['columnLeft',0],['column',1]]){
    select(m,0,0);
    commit(m,tableAction(m,key));
    const t=m.doc.blocks[0];
    assert.equal(t.align.length,3);
    assert.equal((t.columns.match(/4\\arrayrulewidth\)\/3/g)??[]).length,3);
    assert.equal(m.selection.head,t.rows[0][column].bodyFrom);
    commit(m,tableAction(m,'removeColumn'));
    assert.equal(m.source,before);
  }
});

function picture(m,index=0){
  const image=m.doc.blocks[index];
  assert.equal(image.type,'image');
  m.selection={anchor:image.from,head:image.to};
  const layout={objects:[{atom:image}],revision:m.revision};
  assert.equal(objectState(m,layout,image).canImageSettings,true);
  return value=>objectEdit(m,layout,image,'imageSettings',value);
}
const packages=R`\usepackage{graphicx,subcaption,wrapfig}`;
const graphic=R`\includegraphics[width=2cm]{pic.png}`;
test('Picture transforms and crop keep unrelated source and reject invalid options atomically',()=>{
  const m=manuscript(graphic,packages);
  const edit=picture(m);
  for(const values of [{width:'12\\textwidth'},{height:'0pt'},{width:'1cm',angle:'abc'},{width:'1cm',caption:'No float'},{scale:'3'}])
    assert.equal(edit(values),undefined);
  commit(m,edit({width:'1cm',angle:'90',origin:'c',keepAspect:true}));
  assert.ok(m.source.includes('width=1cm,angle=90,origin=c,keepaspectratio'));
  assert.equal(edit({width:'4cm'}),undefined);
  commit(m,picture(m)({trim:['1pt','2pt','3pt','4pt']}));
  assert.ok(m.source.includes('trim=1pt 2pt 3pt 4pt'));
  assert.ok(m.source.includes('clip'));
});
test('Creating a float and updating its caption preserve a verified image path',()=>{
  const m=manuscript(graphic,packages);
  commit(m,picture(m)({mode:'figure',caption:'A & B',label:'fig:test',align:'center',placement:'h'}));
  assert.ok(m.source.includes(R`\begin{figure}[h]`));
  assert.ok(m.source.includes(R`\caption{A \& B}`));
  assert.ok(m.source.includes(graphic));
  commit(m,picture(m)({caption:'New',placement:'t'}));
  assert.ok(m.source.includes(R`\caption{New}`));
  assert.ok(m.source.includes(R`\label{fig:test}`));
});
test('Wrapped image resize updates both widths and preserves options, comments and short captions',()=>{
  const source=R`\begin{wrapfigure}[5]{r}[1pt]{.3\textwidth}% notes
\centering\includegraphics[width=.3\textwidth]{pic.png}
\caption[Short]{Caption}\label{fig:a}\end{wrapfigure}`;
  const m=manuscript(source,packages);
  const before=m.source;
  commit(m,resizeImage(m,m.doc.blocks[0],.5));
  assert.equal(m.source,before.replaceAll('.3\\textwidth','0.500\\textwidth'));
  commit(m,picture(m)({wrapSide:'l',caption:'X'}));
  assert.equal(m.source,before.replaceAll('.3\\textwidth','0.500\\textwidth').replace('{r}','{l}').replace('{Caption}','{X}'));
});
test('Subfigures with duplicate assets have separate source ownership and captions',()=>{
  const child=R`\begin{subfigure}{.4\linewidth}`+graphic+R`\caption{A}\end{subfigure}`;
  const m=manuscript('\\begin{figure}'+child+child.replace('{A}','{B}')+'\\caption{All}\\end{figure}',packages);
  const old=m.source;
  const index=old.lastIndexOf('2cm');
  assert.deepEqual(xeRanges(old,m.doc).map(r=>old.slice(r.start,r.end)),[graphic,'A',graphic,'B','All']);
  const edit=picture(m,2);
  assert.equal(edit({mode:'figure'}),undefined);
  commit(m,edit({width:'1cm'}));
  assert.equal(m.source,old.slice(0,index)+'1cm'+old.slice(index+3));
});

test('Fit width can be disabled without losing rules or alignment',()=>{
  const m=grid('|r|c|');
  select(m,0,0);
  perform(m,'fitTable');
  assert.equal(objectState(m,layoutFor(m)).fitted,true);
  perform(m,'fitTable');
  assert.equal(m.doc.blocks[0].columns,'|r|c|');
  assert.equal(objectState(m,layoutFor(m)).fitted,false);
});

test('Adding a subfigure, deleting it, and undo preserve original asset paths',()=>{
  const m=manuscript('After');
  const layout={lines:[{part:m.doc.blocks[0],stops:[{pos:m.selection.head}]}]};
  const add=paths=>objectEdit(m,layout,null,'subfigures',{paths});
  assert.equal(add(['../bad.png']),undefined);
  commit(m,add(['plot.png','图/chart.jpeg']));
  const before=m.source;
  const paths=()=>m.doc.blocks.filter(b=>b.type==='image').map(b=>b.path);
  assert.deepEqual(paths(),['plot.png','图/chart.jpeg']);
  assert.ok(m.source.includes('\\usepackage{graphicx,subcaption}'));
  const edit=(i,key,path)=>{
    picture(m,i);
    const img=m.doc.blocks[i];
    return objectEdit(m,{objects:[{atom:img}]},img,key,{path});
  };
  commit(m,edit(0,'addSubfigure','extra.jpg'));
  assert.deepEqual(paths(),['plot.png','extra.jpg','图/chart.jpeg']);
  commit(m,edit(1,'removeSubfigure'));
  assert.equal(m.source,before);
  commit(m,edit(1,'removeSubfigure'));
  assert.deepEqual(paths(),['plot.png']);
  assert.equal(edit(0,'removeSubfigure'),undefined);
});

test('The image hit rectangle ends exactly at a verified rectangular PDF crop',async()=>{
  const {OPS,Util}=await import('../apps/web/vendor/pdfjs/legacy/build/pdf.mjs');
  const {xePage,bindXePage}=await import('../apps/web/folio/xe-geometry.mjs');
  const read=x=>xePage({OPS,Util},{
    getViewport:()=>({width:100,height:100,transform:[1,0,0,-1,0,100]}),
    getOperatorList:()=>({
      fnArray:[OPS.constructPath,OPS.clip,OPS.endPath,OPS.transform,OPS.paintImageXObject],
      argsArray:[[[OPS.rectangle],[10,20,20,25],[10,20,30,45]],null,null,[60,0,0,80,x,0],['photo']]
    })
  });
  const page=await read(0),[g]=page.ink;
  assert.deepEqual([g.x,g.y,g.width,g.up,g.invalid],[10,80,20,25,false]);
  assert.ok((await read(40)).ink[0].invalid);
  assert.equal(bindXePage(page,await read(2)),false);
});

test('Styled grids retain the complete float, scale and local styles during merge and split',()=>{
  const body=R`\begin{table}{\setlength{\arrayrulewidth}{0.8pt}\scalebox{0.8}{{\footnotesize {\renewcommand{\arraystretch}{1.2}
\begin{tabular}{|l|r|}A & B\\C & D\end{tabular}
}}}}\caption{Cap}\end{table}`;
  const m=manuscript(body,packages);
  const before=m.source;
  select(m,0,0,0,1);
  perform(m,'mergeCells');
  assert.equal(m.source,before.replace('A & B',R`\multicolumn{2}{|l|}{A B}`));
  assert.equal(m.selection.head,m.doc.blocks[0].rows[0][0].bodyTo);
  perform(m,'splitCell');
  assert.equal(m.doc.blocks[0].rows[0].length,2);
  assert.deepEqual(m.doc.blocks[0].tableAttrs,{borderWidth:'0.8pt',tableScale:.8,fontSize:'footnotesize',arrayStretch:1.2});
});

test('Editing a paragraph rebases all child ranges. The removal command never consumes a label or comment',()=>{
  const child=R`\begin{subfigure}{.4\linewidth}`+graphic+R`\end{subfigure}`;
  for(const extra of ['','\\caption{C% keep\nD}',R`\caption{Text}\label{fig:keep}`]){
    const named=child.replace('\\end',extra+'\\end');
    const group='\\begin{figure}'+named+'\\hfill'+child+'\\end{figure}';
    const m=manuscript('Before\n\n'+group,packages);
    const at=m.source.indexOf('Before')+1;
    m.apply([{from:at,to:at,insert:'XYZ'}],caret(at+3));
    const before=m.source;
    const image=m.doc.blocks[1];
    picture(m,1);
    const op=objectEdit(m,{objects:[{atom:image}]},image,'removeSubfigure');
    if(extra)assert.equal(op,undefined);
    else{
      commit(m,op);
      assert.equal(m.source,before.replace(named+'\\hfill',''));
    }
  }
});

test('Caption settings guard rich TeX, reject duplicate labels and keep the short title and wrap extent',()=>{
  const m=manuscript(R`\begin{wrapfigure}[4]{r}[2pt]{.4\linewidth}
\includegraphics[width=4cm]{pic.png}
\caption[Short]{A \textbf{B}}\end{wrapfigure}

Text\label{fig:other}`,packages);
  const edit=picture(m);
  assert.equal(edit({caption:'C'}),undefined);
  assert.equal(edit({label:'fig:other'}),undefined);
  const old=m.source;
  commit(m,edit({wrapLines:'6'}));
  assert.equal(m.source,old.replace('[4]','[6]'));
});

test('Subfigure frame, position, caption and label edit just the selected child',()=>{
  const child='\\begin{subfigure}[b]{.4\\linewidth}'+graphic+'\\caption[Short]{B}\\end{subfigure}';
  const m=manuscript('\\begin{figure}'+child+'\\hfill'+child+'\\caption{All}\\end{figure}',packages);
  const edit=picture(m,2);
  assert.equal(edit({subWidth:'0pt'}),undefined);
  assert.equal(edit({pos:'r'}),undefined);
  const before=m.source;
  commit(m,edit({pos:'t',subWidth:'.35\\linewidth',label:'fig:b',caption:'A & B'}));
  const last=m.source.lastIndexOf('\\begin{subfigure}');
  assert.equal(m.source.slice(0,last),before.slice(0,last));
  assert.ok(m.source.slice(last).includes('\\begin{subfigure}[t]{.35\\linewidth}'));
  assert.ok(m.source.slice(last).includes('\\caption[Short]{A \\& B}'));
  assert.ok(m.source.slice(last).includes('\\label{fig:b}'));
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),graphic);
  assert.ok(m.source.includes('\\caption{All}'));
});

test('Group adjacent verified pictures then ungroup without changing dimensions or surrounding prose',()=>{
  const second=graphic.replace('pic','other').replace('2cm','.35\\linewidth');
  const m=manuscript(['Before',graphic,second,'After'].join('\r\n\r\n'),packages);
  const before=m.source;
  const group=()=>{
    const images=m.doc.blocks.filter(b=>b.type==='image');
    const layout={objects:images.map(atom=>({atom}))};
    const selected=images[0].subfigure?images[1]:images[0];
    m.selection={anchor:selected.from,head:selected.to};
    assert.equal(objectEdit(m,{objects:layout.objects.slice(0,1)},selected,'groupPictures'),undefined);
    return objectEdit(m,layout,selected,'groupPictures');
  };
  commit(m,group());
  assert.ok(m.source.includes('\\begin{subfigure}{2cm}'));
  assert.ok(m.source.includes('\\begin{subfigure}{.35\\linewidth}'));
  commit(m,group());
  assert.equal(m.source,before);
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),second);
});

test('Grouping a selected range never consumes an intervening note or an unmapped child',()=>{
  for(const between of ['% keep','Some text','']){
    const m=manuscript(graphic+'\n\n'+between+'\n\n'+graphic+'\n\n'+graphic,packages);
    const images=m.doc.blocks.filter(b=>b.type==='image');
    const layout={objects:images.map(atom=>({atom}))};
    m.selection={anchor:images[0].from,head:images.at(-1).to};
    const op=objectEdit(m,layout,null,'groupPictures');
    if(between)assert.equal(op,undefined);
    else{
      commit(m,op);
      assert.equal(m.doc.blocks.filter(b=>b.subfigure).length,3);
    }
  }
});

test('Xe package grid edits only touch their own cells and respect declared ownership',()=>{
  for(const [env,pkg,options] of [['tblr','tabularray','{colspec={lc}}'],['NiceTabular','nicematrix','{lc}']]){
    const body='\\begin{'+env+'}'+options+'A & B\\\\ C & D\\\\\\end{'+env+'}';
    const pre='\\usepackage{'+pkg+'}',m=manuscript(body,pre);
    const t=m.doc.blocks[0];
    assert.equal(t.family,env);
    assert.deepEqual(t.rows.flat().map(c=>m.source.slice(c.bodyFrom,c.bodyTo)),['A','B','C','D']);
    assert.equal(xeRanges(m.source,m.doc).filter(e=>!e.atom).length,4);
    assert.notEqual(manuscript(body).doc.blocks[0].type,'table');
    assert.notEqual(manuscript(body,pre+'\\renewenvironment{'+env+'}{}{}').doc.blocks[0].type,'table');
    select(m,0,0);
    if(env==='tblr'){
      perform(m,'row');
      assert.equal(m.doc.blocks[0].rows.length,3);
      assert.equal(m.selection.head,m.doc.blocks[0].rows[1][0].bodyFrom);
      perform(m,'removeRow');
      assert.equal(m.doc.blocks[0].rows.length,2);
      select(m,0,0);
      perform(m,'column');
      assert.equal(m.doc.blocks[0].rows[0].length,3);
      perform(m,'removeColumn');
      assert.equal(m.doc.blocks[0].rows[0].length,2);
    }else assert.equal(objectEdit(m,layoutFor(m),null,'row'),undefined);
  }
});
test('Picture appearance and global spacing keep the original image argument and one undo record',()=>{
  const graphic='\\includegraphics[width=2cm]{a.png}';
  const m=manuscript(graphic,'\\usepackage{graphicx}');
  const edit=values=>{
    const node=m.doc.blocks[0];
    assert.equal(node.type,'image');
    assert.equal(m.source.slice(node.bodyFrom,node.bodyTo),'a.png');
    m.selection={anchor:node.from,head:node.to};
    return objectEdit(m,{objects:[{atom:node}]},node,'imageSettings',values);
  };
  assert.equal(edit({spacing:{columnsep:'5pt\\par'}}),undefined);
  commit(m,edit({border:true,flipH:true,flipV:true,borderColor:'#112233',background:'#AABBCC',
    borderWidth:'1pt',spacing:{columnsep:'5pt'}}));
  assert.ok(m.source.includes('\\usepackage{xcolor}'));
  assert.ok(m.source.includes('\\setlength{\\columnsep}{5pt}'));
  assert.ok(m.source.includes('\\reflectbox{'+graphic+'}'));
  assert.ok(m.source.includes('\\fcolorbox[HTML]{112233}{FFFFFF}'));
  commit(m,edit({border:false,background:null,flipH:false,flipV:false}));
  assert.equal(m.source.slice(m.doc.from,m.doc.to).trim(),graphic);
});
