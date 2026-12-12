import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {wrapParameters,wrapPlacement} from '../apps/web/latex/images.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {wrapLineWidthAt} from '../apps/web/src/typesetting/paragraph-layout.js';

const image=side=>String.raw`\begin{${side}}\includegraphics{a.png}\end{${side}}`;
const importNode=(source,options={})=>{
  const nodes=importBlocks(source,options);
  assert.equal(nodes.length,1,source);
  return nodes[0];
};

test('P1066 wrapfig[verbose] is a log switch and the declaration stays in the preamble',()=>{
  const parameters=wrapParameters('\\documentclass{article}\n\\usepackage[verbose]{wrapfig}\n');
  assert.equal(parameters.wrapfig,true);
  assert.equal(parameters.wrapfigVerbose,true);
  const plain=wrapParameters('\\documentclass{article}\n\\usepackage{wrapfig}\n');
  assert.equal(plain.wrapfig,true);
  assert.equal(plain.wrapfigVerbose,false);
  const start='\\documentclass{article}\n\\usepackage[verbose]{wrapfig}\n\\begin{document}\n';
  assert.equal(exportDocument({start,end:'\\end{document}\n',eol:'\n'},'Text.\n',{}),
    start+'Text.\n'+'\\end{document}\n');
});

test('P077/E298 wrapfigure records lines, raw placement, movability, overhang and width',()=>{
  const source=String.raw`\begin{wrapfigure}[12]{O}[3em]{0pt}
\includegraphics[width=3cm]{a.png}
\caption{Outside}
\label{fig:outside}
\end{wrapfigure}`;
  const node=importNode(source);
  assert.equal(node.type,'documentImage');
  assert.equal(node.attrs.wrap,true);
  assert.equal(node.attrs.wrapKind,'wrapfigure');
  assert.equal(node.attrs.wrapSide,'O');
  assert.equal(node.attrs.wrapPosition,'O');
  assert.equal(node.attrs.wrapLogicalSide,'outside');
  assert.equal(node.attrs.wrapMovable,true);
  assert.equal(node.attrs.wrapLines,'12');
  assert.equal(node.attrs.wrapOverhang,'3em');
  assert.equal(node.attrs.wrapWidth,'0pt');
  assert.equal(node.attrs.caption,'Outside');
  assert.equal(node.attrs.label,'fig:outside');
  const exported=serialize(node);
  assert.match(exported,/\\begin\{wrapfigure\}\[12\]\{O\}\[3em\]\{0pt\}/);
  const again=importNode(exported);
  for(const key of ['wrapKind','wrapSide','wrapLogicalSide','wrapMovable','wrapLines','wrapOverhang','wrapWidth','caption','label'])
    assert.equal(again.attrs[key],node.attrs[key],key);

  const pixels=importNode(String.raw`\begin{wrapfigure}{r}[3em]{150px}\includegraphics{a.png}\end{wrapfigure}`);
  assert.equal(pixels.type,'documentImage');
  assert.equal(pixels.attrs.wrapWidth,'150px');
  assert.equal(pixels.attrs.wrapOverhang,'3em');

  const here=importNode(String.raw`\begin{wrapfigure}{r}{40mm}\includegraphics{a.png}\end{wrapfigure}`);
  assert.equal(here.attrs.wrapMovable,false);
  assert.equal(here.attrs.wrapLogicalSide,'right');
  assert.equal(here.attrs.wrapLines,null);
  assert.equal(here.attrs.wrapOverhang,null);
});

test('P077 placement letters resolve inside/outside and floatflt override',()=>{
  assert.deepEqual(wrapPlacement('i',{twoside:true,oddPage:true}),{side:'left',logical:'inside',movable:false});
  assert.deepEqual(wrapPlacement('i',{twoside:true,oddPage:false}),{side:'right',logical:'inside',movable:false});
  assert.deepEqual(wrapPlacement('O',{twoside:true,oddPage:true}),{side:'right',logical:'outside',movable:true});
  assert.deepEqual(wrapPlacement('O',{twoside:true,oddPage:false}),{side:'left',logical:'outside',movable:true});
  assert.equal(wrapPlacement('i',{twoside:false}).side,'left');
  assert.equal(wrapPlacement('o',{twoside:false}).side,'right');
  assert.equal(wrapPlacement('v',{twoside:true,oddPage:false,floatfltDefault:'vflt'}).side,'left');
  assert.equal(wrapPlacement('v',{twoside:true,oddPage:false,floatfltDefault:'vflt'}).side,'left');
  assert.equal(wrapPlacement('v',{twoside:true,oddPage:false,floatfltDefault:'rflt'}).side,'right');
  assert.equal(wrapPlacement('v',{twoside:true,oddPage:true,floatfltDefault:'lflt'}).side,'left');
  assert.equal(wrapPlacement('p',{twoside:true,oddPage:false}).side,'left');
  assert.equal(wrapPlacement('r',{twoside:true,oddPage:false}).side,'right');
  assert.equal(wrapPlacement('l',{twoside:true,oddPage:true}).side,'left');
});

test('E819 wrapfloat uses an actual float type and stays Raw for an unknown type',()=>{
  const definitions=parseEnvironmentDefinitions(String.raw`\newfloat{example}{htbp}{lox}`);
  const node=importNode(String.raw`\begin{wrapfloat}{example}[6]{r}[2pt]{0.25\textwidth}
\includegraphics{a.png}
\caption{Example}
\end{wrapfloat}`,{engine:'xelatex',environmentDefinitions:definitions});
  assert.equal(node.type,'documentImage');
  assert.equal(node.attrs.wrapKind,'wrapfloat');
  assert.equal(node.attrs.wrapFloatType,'example');
  assert.equal(node.attrs.floatType,'example');
  assert.equal(node.attrs.wrapSide,'r');
  assert.equal(node.attrs.wrapLines,'6');
  assert.match(serialize(node),/\\begin\{wrapfloat\}\{example\}\[6\]\{r\}\[2pt\]\{0\.25\\textwidth\}/);

  const figure=importNode(String.raw`\begin{wrapfloat}{figure}{l}{3cm}\includegraphics{a.png}\end{wrapfloat}`);
  assert.equal(figure.type,'documentImage');
  assert.equal(figure.attrs.wrapFloatType,'figure');

  const unknown=importNode(String.raw`\begin{wrapfloat}{mystery}{r}{3cm}\includegraphics{a.png}\end{wrapfloat}`,
    {engine:'xelatex',environmentDefinitions:definitions});
  assert.equal(unknown.type,'raw');
  assert.equal(serialize(unknown),String.raw`\begin{wrapfloat}{mystery}{r}{3cm}\includegraphics{a.png}\end{wrapfloat}`);
});

test('P791 floatflt[vflt] defaults odd right/even left while r/l/p/v override it',()=>{
  const parameters=wrapParameters('\\documentclass{article}\n\\usepackage[vflt]{floatflt}\n');
  assert.equal(parameters.floatflt,true);
  assert.equal(parameters.floatfltDefault,'vflt');
  assert.equal(wrapParameters('\\documentclass{article}\n\\usepackage[rflt]{floatflt}\n').floatfltDefault,'rflt');
  assert.equal(wrapParameters('\\documentclass{article}\n\\usepackage[lflt]{floatflt}\n').floatfltDefault,'lflt');

  const bare=importNode(String.raw`\begin{floatingfigure}{44mm}\includegraphics{a.png}\end{floatingfigure}`);
  assert.equal(bare.type,'documentImage');
  assert.equal(bare.attrs.wrapKind,'floatingfigure');
  assert.equal(bare.attrs.wrapSide,'v');
  assert.equal(bare.attrs.wrapMovable,true);
  assert.equal(bare.attrs.wrapWidth,'44mm');
  assert.match(serialize(bare),/\\begin\{floatingfigure\}\[v\]\{44mm\}/);

  const table=importNode(String.raw`\begin{floatingtable}[l]{0.3\textwidth}\includegraphics{a.png}\end{floatingtable}`);
  assert.equal(table.attrs.wrapKind,'floatingtable');
  assert.equal(table.attrs.wrapSide,'l');
  assert.equal(table.attrs.floatType,'table');

  // A document/class definition of the same name owns the meaning.
  const definitions=parseEnvironmentDefinitions(String.raw`\newenvironment{floatingfigure}[2][]{x}{y}`);
  const local=importNode(String.raw`\begin{floatingfigure}{3cm}\includegraphics{a.png}\end{floatingfigure}`,
    {engine:'xelatex',environmentDefinitions:definitions});
  assert.equal(local.type,'raw');
});

test('P973 parpic is a paragraph shape only in the standalone block form',()=>{
  const source=String.raw`\parpic(0pt,0pt)(0pt,0pt)[r]{\includegraphics[width=3cm]{a.png}}`;
  const node=importNode(source);
  assert.equal(node.type,'documentImage');
  assert.equal(node.attrs.wrap,true);
  assert.equal(node.attrs.wrapKind,'parpic');
  assert.equal(node.attrs.wrapSide,'r');
  assert.equal(node.attrs.wrapMovable,false);
  assert.equal(node.attrs.wrapWidth,'3cm');
  assert.equal(serialize(node),source);

  const inline=importNode(String.raw`\parpic[r]{\includegraphics{a.png}} Paragraph text follows.`);
  assert.equal(inline.type,'raw');
  assert.equal(serialize(inline),String.raw`\parpic[r]{\includegraphics{a.png}} Paragraph text follows.`);

  const framed=importNode(String.raw`\parpic[fr]{\includegraphics{a.png}}`);
  assert.equal(framed.type,'raw');
  assert.equal(serialize(framed),String.raw`\parpic[fr]{\includegraphics{a.png}}`);
});

test('P759 cutwin window shaping stays Raw when the cut rows and window sizes are unknown',()=>{
  const source=String.raw`\begin{cutout}{2}{0pt}{0pt}{4}
\includegraphics{a.png}
\end{cutout}`;
  const node=importNode(source);
  assert.equal(node.type,'raw');
  assert.equal(serialize(node),source);
  const shaped=importNode(String.raw`\begin{shapedcutout}{1}{2}{0.3\textwidth,0.2\textwidth}
\includegraphics{a.png}
\end{shapedcutout}`);
  assert.equal(shaped.type,'raw');
});

test('per-line widths subtract the figure, columnsep and overhang from the declaration line',()=>{
  const wraps=[{rect:{top:20,bottom:60,width:200},width:200,side:'r',columnsep:10,overhang:6,forceLineZero:true}];
  const width=line=>wrapLineWidthAt(line,{elementTop:0,lineHeight:20,baseWidth:400,wraps,zoom:1});
  assert.equal(width(0),400-200-10+6);
  assert.equal(width(2),400-200-10+6);
  assert.equal(width(3),400);
});
