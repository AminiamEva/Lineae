import {resizePlan} from '../apps/web/folio/image-drag.mjs';
import {theoremWrap} from '../apps/web/folio/prose.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {graphicEdit,graphicReplace,graphicValues,selectedGraphic} from '../apps/web/folio/graphic-edit.mjs';
import {blockStyle,format,resizeImage,split,tableAction,tableFirstRow,tableFit,tableOptions,tableCaption} from '../apps/web/folio/operations.mjs';
import {fitPageTableColumns,paragraphColumnWidths} from '../apps/web/src/editor/table-columns.mjs';
import {changedFolioGroups,folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';
import {proseCommandEdit,proseCommands} from '../apps/web/folio/commands.mjs';
import {clearStyle,withPackages} from '../apps/web/folio/prose.mjs';
import {changeLevel} from '../apps/web/folio/lists.mjs';
import {FONT_FAMILIES} from '../apps/web/src/editor/selection-typography.js';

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
  assert.equal(m.source,source.slice(0,node.from)+source.slice(node.from).replace('0.50\\linewidth','0.380\\textwidth'));
});

test('graphic replacement preserves its wrapper and restores the full selection on redo',()=>{
  const command='\\includegraphics[width=0.5\\textwidth,trim=1pt 2pt 3pt 4pt,clip]{same.png}';
  const original='\\begin{figure}[ht]\r\n\\centering\r\n'+command+'\r\n% keep\r\n'+
    '\\caption{A $b$}\\label{fig:test}\r\n\\end{figure}\r\n\r\n'+command+'\r\n';
  const m=new Manuscript(original),node=m.doc.blocks[0];
  m.selection={anchor:node.from,head:node.to};
  const op=graphicReplace(m,node,'other.png');
  assert.ok(m.apply(op.edits,op.next));
  const replaced=original.replace(command,command.replace('{same.png}','{other.png}'));
  assert.equal(m.source,replaced);
  assert.equal(m.source.split('{same.png}').length,2,'the other same-named instance remains');
  assert.deepEqual(m.selection,{anchor:0,head:m.doc.blocks[0].to});
  assert.ok(m.history(false));assert.equal(m.source,original);
  assert.ok(m.history(true));assert.equal(m.source,replaced);
  assert.deepEqual(m.selection,{anchor:0,head:m.doc.blocks[0].to});
  for(const path of ['',null,'bad%name.png','bad\\name.png','bad{name}.png'])
    assert.equal(graphicReplace(m,m.doc.blocks[0],path),undefined);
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

test('graphic width, height, scale, units and aspect flags remain exact reversible edits',()=>{
  const original='\\includegraphics[angle=12,trim=1pt 2pt 3pt 4pt,clip]{same.png}\r\n\r\n'+
    '\\includegraphics[width=0.5\\textwidth]{same.png}\r\n';
  const m=new Manuscript(original);
  const apply=patch=>{
    const op=graphicEdit(m,m.doc.blocks[0],patch);
    assert.ok(op,JSON.stringify(patch));
    assert.ok(m.apply(op.edits,op.next));
    assert.ok(m.source.endsWith('\r\n\\includegraphics[width=0.5\\textwidth]{same.png}\r\n'),
      'the duplicate graphic instance is untouched');
    assert.ok(m.source.includes('angle=12,trim=1pt 2pt 3pt 4pt,clip'),'opaque options survive');
  };
  apply({width:'0.375\\linewidth'});
  assert.ok(m.source.startsWith('\\includegraphics[angle=12,trim=1pt 2pt 3pt 4pt,clip,width=0.375\\linewidth]{same.png}'));
  apply({height:'22mm'});assert.ok(m.source.includes('width=0.375\\linewidth,height=22mm'));
  apply({width:'3cm'});assert.ok(m.source.includes('width=3cm,height=22mm'));
  apply({width:'72pt'});assert.ok(m.source.includes('width=72pt,height=22mm'));
  apply({width:'1.25in'});assert.ok(m.source.includes('width=1.25in,height=22mm'));
  apply({scale:'0.75'});assert.ok(m.source.includes('scale=0.75'));
  apply({keepAspect:true});assert.ok(m.source.includes('keepaspectratio'));
  apply({keepAspect:false});assert.ok(m.source.includes('keepaspectratio=false'));
  assert.equal(graphicValues(m.source,m.doc.blocks[0]).keepAspect,false);
  assert.ok(m.source.includes('keepaspectratio=false'));
  assert.ok(m.history(false));assert.ok(!m.source.includes('keepaspectratio=false'));
  assert.ok(m.history(true));assert.ok(m.source.includes('keepaspectratio=false'));
  apply({height:null,scale:null,width:null});
  assert.ok(m.source.startsWith('\\includegraphics[angle=12,trim=1pt 2pt 3pt 4pt,clip,keepaspectratio=false]{same.png}'));
  while(m.history(false)){}
  assert.equal(m.source,original,'the complete property sequence restores the exact CRLF source');
});

test('v0.4 font and color controls expose only real Folio operations',()=>{
  const refs={align:{}};
  const families={
    'Latin Modern Roman':'roman',Georgia:'roman','Times New Roman':'roman',Cambria:'roman','Palatino Linotype':'roman',SimSun:'roman','Songti SC':'roman',
    Arial:'sans','Segoe UI':'sans','Microsoft YaHei':'sans','Helvetica Neue':'sans',Verdana:'sans',Calibri:'sans',
    'Latin Modern Mono':'mono',Consolas:'mono','Courier New':'mono',monospace:'mono',
  };
  assert.deepEqual(Object.keys(families),[...FONT_FAMILIES]);
  for(const [value,key] of Object.entries(families)){
    const control={dataset:{formatAttribute:'fontFamily'},value};
    const route=folioControl('home',control,refs,{fontFamily:key});
    assert.equal(route?.key,key,value);
    assert.equal(typeof route?.display,'string');
    assert.ok(folioControl('home',control,refs,{math:true}).disabled);
  }
  assert.equal(folioControl('home',{dataset:{formatAttribute:'fontFamily'},value:'Unknown'},refs,{}),null);
  const color={dataset:{zhTitle:'文字颜色'}};
  assert.equal(folioControl('home',color,refs,{})?.key,'colorPalette');
  assert.ok(folioControl('home',color,refs,{math:true}).disabled);
  const highlight={dataset:{}};
  assert.equal(folioControl('home',highlight,{...refs,highlight},{highlight:'red'})?.key,'highlightPalette');
  assert.equal(folioControl('home',highlight,{...refs,highlight},{highlight:'red'})?.pressed,true);
  assert.ok(folioControl('home',highlight,{...refs,highlight},{math:true}).disabled);
});

test('named and custom text colors preserve CRLF, repeated text and exact history',()=>{
  const file=(body,preamble='')=>'\\documentclass{article}\r\n'+preamble+'\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
  for(const [mark,open] of [['color:red','\\textcolor{red}{'],['color:#12ab34','\\textcolor[HTML]{12AB34}{']]){
    const original=file('same and same'),m=new Manuscript(original);
    m.selection={anchor:m.doc.blocks[0].bodyFrom,head:m.doc.blocks[0].bodyFrom+4};
    const operation=withPackages(m,format(m,mark),[mark]);
    assert.ok(m.apply(operation.edits,operation.next));
    const colored=file(open+'same} and same','\\usepackage{xcolor}\r\n');
    assert.equal(m.source,colored);
    assert.equal(m.source.split('same').length,3);
    assert.ok(m.history());
    assert.equal(m.source,original);
    assert.ok(m.history(true));
    assert.equal(m.source,colored);
    const automatic=clearStyle(m,'color');
    assert.ok(m.apply(automatic.edits,automatic.next));
    assert.equal(m.source,file('same and same','\\usepackage{xcolor}\r\n'));
    assert.ok(m.history());
    assert.equal(m.source,colored);
    assert.ok(m.history(true));
    assert.equal(m.source,file('same and same','\\usepackage{xcolor}\r\n'));
  }
  const legacy=new Manuscript('\\colorbox[HTML]{12AB34}{same}');
  assert.equal(legacy.doc.blocks[0].type,'raw');
  assert.equal(format(legacy,'background:#12AB34'),undefined);
});

test('soul highlights support named and custom colors, clearing and exact source splits',()=>{
  const file=(body,preamble='')=>'\\documentclass{article}\r\n'+preamble+'\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
  const packages='\\usepackage{xcolor}\r\n\\usepackage{soul}\r\n';
  for(const [mark,open] of [
    ['highlight:red','{\\sethlcolor{red}\\hl{'],
    ['highlight:#12ab34','{\\definecolor{lineaehl}{HTML}{12AB34}\\sethlcolor{lineaehl}\\hl{'],
  ]){
    const original=file('same and same'),m=new Manuscript(original);
    m.selection={anchor:m.doc.blocks[0].bodyFrom,head:m.doc.blocks[0].bodyFrom+4};
    const operation=withPackages(m,format(m,mark),[mark]);
    assert.ok(m.apply(operation.edits,operation.next));
    const highlighted=file(open+'same}} and same',packages);
    assert.equal(m.source,highlighted);
    assert.ok(m.doc.blocks[0].runs[0].marks.includes(mark==='highlight:#12ab34'?'highlight:#12AB34':mark));
    const automatic=clearStyle(m,'highlight');
    assert.ok(m.apply(automatic.edits,automatic.next));
    assert.equal(m.source,file('same and same',packages));
    assert.ok(m.history());
    assert.equal(m.source,highlighted);
    assert.ok(m.history(true));
    assert.equal(m.source,file('same and same',packages));
  }
  const m=new Manuscript(file('{\\sethlcolor{yellow}\\hl{same}}'));
  m.selection={anchor:m.doc.blocks[0].runs[0].from+2,head:m.doc.blocks[0].runs[0].from+2};
  const operation=split(m);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,file('{\\sethlcolor{yellow}\\hl{sa}}\r\n\r\n{\\sethlcolor{yellow}\\hl{me}}'));
  assert.ok(m.history());
  assert.equal(m.source,file('{\\sethlcolor{yellow}\\hl{same}}'));
  const partial=new Manuscript(file('{\\sethlcolor{red}\\hl{abcdef}}'));
  const run=partial.doc.blocks[0].runs[0];
  partial.selection={anchor:run.from+2,head:run.from+4};
  const cleared=clearStyle(partial,'highlight');
  assert.ok(partial.apply(cleared.edits,cleared.next));
  assert.equal(partial.source,file('{\\sethlcolor{red}\\hl{ab}}cd{\\sethlcolor{red}\\hl{ef}}'));
  assert.ok(partial.history());
  assert.equal(partial.source,file('{\\sethlcolor{red}\\hl{abcdef}}'));
  const bare=new Manuscript('\\hl{same}');
  assert.equal(bare.doc.blocks[0].type,'raw');
  const malformed=new Manuscript('{\\sethlcolor{red}\\hl{same}');
  assert.equal(malformed.doc.blocks[0].type,'raw');
});

test('list conversion and item indentation remain single reversible source edits',()=>{
  const m=new Manuscript('First\r\n\r\nSecond');
  m.selection={anchor:0,head:m.doc.to};
  let operation=blockStyle(m,'itemize');
  assert.ok(m.apply(operation.edits,operation.next));
  const list='\\begin{itemize}\r\n\\item First\r\n\\item Second\r\n\\end{itemize}';
  assert.equal(m.source,list);
  const second=m.doc.blocks[0].items[1];
  m.selection={anchor:second.bodyFrom,head:second.bodyTo};
  operation=changeLevel(m,false);
  assert.ok(m.apply(operation.edits,operation.next));
  const nested='\\begin{itemize}\r\n\\item First\r\n\\begin{itemize}\r\n\\item Second\r\n\\end{itemize}\r\n\\end{itemize}';
  assert.equal(m.source,nested);
  assert.ok(m.history());
  assert.equal(m.source,list);
  assert.ok(m.history(true));
  assert.equal(m.source,nested);
  operation=changeLevel(m,true);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,list);
});

test('first-row rule overrides stay editable and restore the exact table source',()=>{
  const original='\\begin{tabular}{|l|c|r|}\r\n\\hline\r\nA & B & C \\\\\r\nD & E & F \\\\\r\n\\hline\r\n\\end{tabular}';
  const m=new Manuscript(original),cell=m.doc.blocks[0].rows[1][1];
  m.selection={anchor:cell.bodyFrom,head:cell.bodyTo};
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).verticalFirstRow,true);
  const hidden='\\begin{tabular}{|l|c|r|}\r\n\\hline\r\n\\multicolumn{1}{l}{A} & \\multicolumn{1}{c}{B} & \\multicolumn{1}{r}{C} \\\\\r\nD & E & F \\\\\r\n\\hline\r\n\\end{tabular}';
  let operation=tableFirstRow(m,false);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,hidden);
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).verticalFirstRow,false);
  assert.deepEqual(m.doc.blocks[0].rows[0].map(cell=>cell.runs[0].text),['A','B','C']);
  operation=tableFirstRow(m,true);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,original);
  assert.ok(m.history());assert.equal(m.source,hidden);
  assert.ok(m.history());assert.equal(m.source,original);
  assert.ok(m.history(true));assert.equal(m.source,hidden);
  assert.ok(m.history(true));assert.equal(m.source,original);
});

test('fit-page columns preserve rules and alignment, and remain structurally editable',()=>{
  const original='\\begin{tabular}{|l|c|r|}\r\nA & B & C \\\\\r\nD & E & F \\\\\r\n\\end{tabular}';
  const m=new Manuscript(original),cell=m.doc.blocks[0].rows[0][1];
  m.selection={anchor:cell.bodyFrom,head:cell.bodyTo};
  const widths=paragraphColumnWidths(fitPageTableColumns(480,3,1));
  const spec='|p{'+widths[0].toFixed(2)+'pt}|>{\\centering\\arraybackslash}p{'+widths[1].toFixed(2)+
    'pt}|>{\\raggedleft\\arraybackslash}p{'+widths[2].toFixed(2)+'pt}|';
  let operation=tableFit(m,true,480);
  assert.ok(m.apply(operation.edits,operation.next));
  const fitted=original.replace('|l|c|r|',spec);
  assert.equal(m.source,fitted);
  assert.deepEqual(m.doc.blocks[0].align,['l','c','r']);
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).fitPage,true);
  operation=tableAction(m,'rightCell');
  assert.ok(m.apply(operation.edits,operation.next));
  assert.match(m.source,/>{\\raggedleft\\arraybackslash}p\{/);
  assert.ok(m.history());assert.equal(m.source,fitted);
  operation=tableAction(m,'columnLeft');
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.doc.blocks[0].rows[0].length,4);
  assert.ok(m.history());assert.equal(m.source,fitted);
  operation=tableFit(m,false);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,original);
  assert.ok(m.history());assert.equal(m.source,fitted);
  assert.ok(m.history(true));assert.equal(m.source,original);
});

test('fit and column alignment keep first-row overrides synchronized',()=>{
  const original='\\begin{tabular}{|l|c|r|}\r\nA & B & C \\\\\r\nD & E & F \\\\\r\n\\end{tabular}';
  const m=new Manuscript(original),cell=m.doc.blocks[0].rows[0][1];
  m.selection={anchor:cell.bodyFrom,head:cell.bodyTo};
  let operation=tableFirstRow(m,false);
  assert.ok(m.apply(operation.edits,operation.next));
  operation=tableFit(m,true,480);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).verticalFirstRow,false);
  assert.deepEqual(m.doc.blocks[0].rows[0].map(cell=>cell.runs[0].text),['A','B','C']);
  assert.match(m.source,/\\multicolumn\{1\}\{>\{\\centering\\arraybackslash\}p\{[^{}]+\}\}\{B\}/);
  const fitted=m.source;
  operation=tableAction(m,'rightCell');
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).verticalFirstRow,false);
  assert.match(m.source,/\\multicolumn\{1\}\{>\{\\raggedleft\\arraybackslash\}p\{[^{}]+\}\}\{B\}/);
  assert.ok(m.history());assert.equal(m.source,fitted);
  operation=tableFit(m,false);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(tableOptions(m.source,m.doc.blocks[0]).verticalFirstRow,false);
  assert.match(m.source,/\\multicolumn\{1\}\{c\}\{B\}/);
  operation=tableFirstRow(m,true);
  assert.ok(m.apply(operation.edits,operation.next));
  assert.equal(m.source,original);
});

test('table appearance checkboxes route only supported foreground operations',()=>{
  for(const [name,key,state] of [
    ['verticalFirstRow','verticalFirstRow',{verticalFirstRow:true}],
    ['fitPage','fitPage',{fitPage:false,canFitPage:true}],
  ]){
    const control={dataset:{folioAction:name}};
    const action=folioControl('table',control,{align:{}},{table:true,math:false,...state});
    assert.equal(action.key,key);
    assert.equal(action.disabled,false);
    assert.ok(folioControl('table',control,{align:{}},{table:false,math:false,...state}).disabled);
    assert.ok(folioControl('table',control,{align:{}},{table:true,math:true,...state}).disabled);
  }
  const unsupported=folioControl('table',{dataset:{folioAction:'fitPage'}},{align:{}},
    {table:true,math:false,fitPage:false,canFitPage:false});
  assert.ok(unsupported.disabled);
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
  assert.deepEqual([...changedFolioGroups({...base,tableCreations:1},base)],[]);
  assert.deepEqual([...changedFolioGroups({...base,graphicNaturalWidth:140,graphicNaturalHeight:44,graphicTextWidth:606},base)],['image']);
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
    assert.equal(m.source,source.replace('width=.4','width=0.300').replace('{.4','{0.300'));
    assert.ok(m.history(false));
    assert.equal(m.source,source);
  }
  for(const args of ['{bad}{3cm}','{l}{3cm}\\includegraphics{second}']){
    const m=new Manuscript(String.raw`\begin{wrapfigure}${args}\includegraphics{img}\end{wrapfigure}`);
    assert.equal(m.doc.blocks[0].type,'raw');
  }
});

test('columns inserted next to hidden first-row rules stay outside the wrapper',()=>{
  for(const action of ['column','columnLeft'])for(const i of [0,1]){
    const m=new Manuscript(String.raw`\begin{tabular}{|l|r|}
A & B \\
C & D \\
\end{tabular}`);
    const first=m.doc.blocks[0].rows[0][0];
    m.selection={anchor:first.bodyFrom,head:first.bodyFrom};
    const hide=tableFirstRow(m,false);
    m.apply(hide.edits,hide.next);
    const before=m.source,cell=m.doc.blocks[0].rows[i][0];
    m.selection={anchor:cell.bodyFrom,head:cell.bodyFrom};
    const add=tableAction(m,action);
    m.apply(add.edits,add.next);
    const block=m.doc.blocks[0];
    assert.equal(block.type,'table',m.source);
    assert.equal(block.verticalFirstRow,false);
    assert.equal(block.rows[0].length,3);
    const added=block.rows[i][action==='column'?1:0];
    assert.ok(added.from<=m.selection.head&&m.selection.head<=added.to);
    if(!i)assert.equal(m.selection.head,added.bodyFrom);
    assert.ok(m.history(false));
    assert.equal(m.source,before);
  }
});

test('highlight recognition never swallows trailing authored commands',()=>{
  const m=new Manuscript(String.raw`{\sethlcolor{yellow}\hl{first}\textbf{second}}`);
  assert.ok(!m.doc.blocks[0].runs?.some(r=>r.marks?.includes('highlight:yellow')));
});

test('wrap options patch only the selected float and preserve positional case',()=>{
  const figure=['\\begin{wrapfigure}{R}{.45\\textwidth}','% keep',
    '\\includegraphics[width=.4\\textwidth]{same.png}',
    '\\caption{Original}\\label{fig:kept}','\\end{wrapfigure}'].join('\r\n');
  const before=figure+'\r\n\r\n'+figure,m=new Manuscript(before);
  const edit=patch=>{
    const node=m.doc.blocks[1],op=graphicEdit(m,node,patch);
    m.apply(op.edits,op.next);
    assert.equal(m.selection.head,m.source.length);
  };
  edit({wrapWidth:'0.52\\textwidth',width:'0.52\\textwidth',wrapSide:'l',wrapLines:'14',wrapOverhang:'-2pt'});
  const expected=figure.replace('{R}{.45','[14]{L}[-2pt]{0.52').replace('width=.4','width=0.52');
  assert.equal(m.source,figure+'\r\n\r\n'+expected);
  assert.equal(graphicValues(m.source,m.doc.blocks[1]).wrapSide,'l');
  edit({wrapLines:null,wrapOverhang:null});
  assert.equal(m.source,figure+'\r\n\r\n'+expected.replace('[14]{L}[-2pt]','{L}'));
  for(const patch of [{wrapWidth:'0pt'},{wrapSide:'left'},{wrapLines:'1]'},{wrapOverhang:'x'}])
    assert.equal(graphicEdit(m,m.doc.blocks[1],patch),undefined);
  m.history(false);m.history(false);
  assert.equal(m.source,before);
});

test('graphic float placement and the unique caption label have independent source ranges',()=>{
  const source=['\\begin{figure*}[htbp]','% keep','\\includegraphics{a.png}',
    '\\caption[Short]{A $b$}','\\label{fig:old}','\\end{figure*}'].join('\r\n');
  const m=new Manuscript(source);
  const edit=patch=>{
    const node=m.doc.blocks[0],op=graphicEdit(m,node,patch);
    m.apply(op.edits,op.next);
    assert.equal(m.selection.head,m.source.length);
  };
  assert.equal(graphicValues(source,m.doc.blocks[0]).placement,'htbp');
  edit({placement:'t',fixed:false});
  edit({label:'fig:new'});
  assert.equal(m.source,source.replace('[htbp]','[t]').replace('fig:old','fig:new'));
  edit({label:null});edit({label:'fig:second'});
  assert.ok(m.source.includes('\\caption[Short]{A $b$}\\label{fig:second}'));
  edit({placement:null,fixed:false});edit({placement:null,fixed:true});
  assert.ok(m.source.startsWith('\\begin{figure*}[H]'));
  assert.equal(graphicEdit(m,m.doc.blocks[0],{label:'a}'}),undefined);
  const dup=new Manuscript(source.replace('fig:old}','fig:old}\\label{fig:other}'));
  assert.equal(graphicEdit(dup,dup.doc.blocks[0],{label:'x'}),undefined);
  while(m.history(false)){}
  assert.equal(m.source,source);
});

test('theorem commands preserve the original preamble, CRLF, selection and history',()=>{
  const source=['\\documentclass{article}','\\newtheorem{lemma}{引理}','\\newtheorem{fact}{Fact}',
    '\\begin{document}','Existing text.','','\\begin{fact}[Title]\\label{fact:one}Body\\end{fact}',
    '\\end{document}'].join('\r\n');
  for(const kind of ['definition','lemma','proof','theorem']){
    const m=new Manuscript(source),pos=source.indexOf('Existing');
    assert.equal(m.doc.blocks[1].proseEnvironment,'fact');
    m.selection={anchor:pos+8,head:pos};
    const op=theoremWrap(m,kind);
    m.apply(op.edits,op.next);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Existing');
    assert.ok(m.source.includes('\\begin{'+kind+'}\r\nExisting text.\r\n\\end{'+kind+'}'));
    assert.equal(m.source.split('\\newtheorem{lemma}').length,2);
    assert.equal(m.source.includes('\\usepackage{amsthm}'),kind==='proof');
    assert.equal(theoremWrap(m,kind),undefined);
    assert.ok(m.history(false));
    assert.equal(m.source,source);
  }
});

test('table caption editor promotes bare tabular and only changes the long caption argument',()=>{
  const tab=['\\begin{tabular}{ll}','one & two \\\\','\\end{tabular}'].join('\r\n');
  const source=['\\begin{table}[tb]','% keep','\\caption[Short]{Old}','\\label{tab:a}',tab,'\\end{table}'].join('\r\n');
  for(const original of [tab,source]){
    const m=new Manuscript(original);
    m.selection={anchor:original.indexOf('two'),head:original.indexOf('two')};
    const apply=v=>{
      const op=tableCaption(m,v);
      m.apply(op.edits,op.next);
      assert.equal(m.source.slice(m.selection.head,m.selection.head+3),'two');
    };
    if(original===tab)apply(true);
    apply('New $x$');
    if(original===source){
      assert.equal(m.source,source.replace('Old','New $x$'));
      assert.equal(tableCaption(m,false),undefined);
    }else{
      assert.ok(m.source.startsWith('\\begin{table}[htbp]\r\n\\centering\r\n'+tab));
      assert.ok(m.source.endsWith('\\caption{New $x$}\r\n\\end{table}'));
      apply(false);
      assert.ok(!m.source.includes('\\caption'));
    }
    assert.equal(tableCaption(m,'broken}'),undefined);
    while(m.history(false)){}
    assert.equal(m.source,original);
  }
});

test('metadata preserves authored breaks, changes only one argument and refuses duplicate owners',()=>{
  const source=['\\documentclass{article}','\\title{Line one\\\\[1em]','  \\large Line two}',
    '\\author{A}','\\begin{document}','\\maketitle','Visible text.','\\end{document}'].join('\r\n');
  const m=new Manuscript(source);
  m.selection={anchor:source.indexOf('Visible'),head:source.indexOf('Visible')};
  assert.equal(proseCommandEdit(m,'title',{text:'Line one\\\\[1em]\n  \\large Line two'}).edits.length,0);
  const op=proseCommandEdit(m,'author',{text:'New name'});
  m.apply(op.edits,op.next);
  assert.equal(m.source,source.replace('{A}','{New name}'));
  assert.ok(m.source.startsWith('Visible',m.selection.head));
  assert.equal(proseCommandEdit(m,'title',{text:'x}oops'}),undefined);
  assert.ok(m.history(false));assert.equal(m.source,source);
  const repeated=new Manuscript(source.replace('\\author{A}','\\author{A}\\author{B}'));
  assert.equal(proseCommandEdit(repeated,'author',{text:'C'}),undefined);
});

test('eight resize directions preserve aspect, edge, bounds and remove explicit height',()=>{
  const obj={atom:{width:'0.4\\textwidth'},x:100,y:200,width:200,height:100};
  for(const dir of ['nw','n','ne','e','se','s','sw','w']){
    const dx=dir.includes('w')?-20:dir.includes('e')?20:0;
    for(const anchor of [0,.5,1]){
      const p=resizePlan(obj,500,dx,dir.includes('n')?-10:10,dir,anchor);
      assert.equal(p.width,220);assert.equal(p.height,110);
      assert.equal(p.x+p.width*anchor,obj.x+obj.width*anchor);
    }
  }
  assert.equal(resizePlan(obj,500,-500,0,'e').width,24);
  assert.equal(resizePlan(obj,500,0,-600,'n').width,500);
  const m=new Manuscript('\\includegraphics[height=1cm,width=3cm,clip]{file.png}');
  const change=resizeImage(m,m.doc.blocks[0],.4);
  m.apply(change.edits,change.next);
  assert.equal(m.source,'\\includegraphics[width=0.400\\textwidth,clip]{file.png}');
});

test('edge padding, header spans and trailing notes survive cell text edits',()=>{
  for(const [columns,header] of [
    ['@{}lcc@{}','Name & Left & Right'],
    ['|l|cc|','\\rule{0pt}{3ex}\\textbf{Name} & \\multicolumn{2}{c|}{Left $x$}']
  ]){
    const source=['\\begin{table}[htbp]','\\centering','\\caption{Test}\\label{tbl:test}',
      '\\begin{tabular}{'+columns+'}',header+' \\\\','Circle $S^1$ & 2 & 3 \\\\',
      '\\end{tabular}','\\smallskip','{\\small Note: $x$.}','\\end{table}'].join('\r\n');
    const m=new Manuscript(source),block=m.doc.blocks[0];
    assert.equal(block.type,'table');
    assert.equal(block.align.length,3);
    const cell=block.rows[0][1];
    assert.equal(source.slice(cell.bodyFrom,cell.bodyFrom+4),'Left');
    m.selection={anchor:cell.bodyFrom,head:cell.bodyFrom};
    if(columns.startsWith('|')){
      assert.equal(cell.colspan,2);
      assert.equal(tableAction(m,'column'),undefined);
      assert.equal(tableOptions(source,block).canFitPage,false);
    }
    const at=cell.bodyFrom;
    m.apply([{from:at,to:at,insert:'A'}],{anchor:at+1,head:at+1});
    assert.equal(m.source,source.replace('Left','ALeft'));
    assert.equal(m.doc.blocks[0].type,'table');
    m.history(false);
    assert.equal(m.source,source);
  }
});
