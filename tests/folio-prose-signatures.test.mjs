import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,fields,moveBlock,caret} from '../apps/web/folio/model.mjs';
import {textChange,split,leaveEnvironment,format,blockStyle,insertObject,remove} from '../apps/web/folio/operations.mjs';
import {parse} from '../apps/web/folio/parse.mjs';

const preamble=String.raw`\documentclass{article}
\usepackage{amsthm,tcolorbox,mdframed,multicol}
\newtheorem{claim}{Claim}
\newenvironment{aside}[2][E]{\begin{quotation}\emph{#1: #2}}{\end{quotation}}
\NewDocumentEnvironment{callout}{O{color}m}{\begin{quote}}{\end{quote}}
\newtcolorbox{note}[1][]{title=#1}
\newmdenv{grey}
\newcommand{\signature}[2][Mr.]{\textbf{#1 #2}}
\newcommand{\repeatme}[1]{#1#1}
\newcommand{\target}[1]{\url{#1}}
\newcommand{\mathonly}[1]{$#1$}
\newcommand{\badge}[1]{\fbox{#1}}
\begin{document}
`;
const setup=body=>new Manuscript((preamble+body+'\n\\end{document}\n').replaceAll('\n','\r\n'),{xe:true});
function check(m,op,after){
  const initial=m.source,before=m.selection;
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,after);
  m.history();
  assert.equal(m.source,initial);
  assert.deepEqual(m.selection,before);
  m.history(true);
  assert.equal(m.source,after);
  m.history();
}
test('Xe prose excludes environment arguments, labels, column breaks and structural delimiters',()=>{
  const m=setup(String.raw`\part[Short]{Title}
\begin{claim}[Special]\label{thm:a}Prose.\end{claim}
\begin{aside}[A]{hidden}
First.

\begin{note}[Header]Second.\end{note}

Third.
\end{aside}
\begin{callout}{another}Fourth.\end{callout}
\begin{multicols}{2}[Span]Left.\columnbreak Right.\end{multicols}
\begin{grey}Fifth.\end{grey}
\begin{proof}[Arg]Proof.\end{proof}
\begin{minipage}[c]{3cm}Sixth.\end{minipage}`);
  const {source}=m;
  assert.deepEqual(fields(m.doc).map(b=>source.slice(b.bodyFrom,b.bodyTo)),
    ['Title','Prose.','First.','Second.','Third.','Fourth.','Left.','Right.','Fifth.','Proof.','Sixth.']);
  assert.ok(parse(source).blocks.some(b=>b.type==='raw'&&source.startsWith('\\begin{aside}',b.from)));
  assert.equal(moveBlock(source,m.doc.blocks,2,3),undefined);
  m.selection=caret(source.indexOf('Second.'));
  assert.equal(inside(m.doc,m.selection.head).block.container.parent.name,'aside');
  check(m,textChange(m,null,'中'),source.replace('Second.','中Second.'));
  check(m,split(m),source.replace('Second.','\\strut{}\r\n\r\nSecond.'));
  assert.equal(leaveEnvironment(m,true).next.head,source.indexOf('Fourth.'));
  m.selection={anchor:source.indexOf('First.'),head:source.indexOf('Third.')+6};
  assert.equal(blockStyle(m,'enumerate'),undefined);
});
test('text arguments have independent ownership, selection, formatting and history',()=>{
  const m=setup(String.raw`Before \signature[Title]{surname} \footnote[9]{a \badge{word} here} after.
\begin{description}\item[Label]Item.\end{description}`);
  const {source}=m;
  assert.deepEqual(fields(m.doc).filter(p=>p.argument).map(p=>source.slice(p.from,p.to)),
    ['surname','a \\badge{word} here','word']);
  const at=source.indexOf('word');
  const {part}=inside(m.doc,at);
  assert.equal(part.argument,true);
  m.selection=caret(at);
  check(m,textChange(m,null,'A'),source.replace('word','Aword'));
  assert.equal(split(m),undefined);
  assert.equal(insertObject(m,'\\begin{tabular}{l}A\\end{tabular}'),undefined);
  assert.equal(blockStyle(m,'section'),undefined);
  assert.equal(remove(m,null,true),undefined);
  assert.equal(leaveEnvironment(m).next.head,at+5);
  m.selection={anchor:at,head:at+4};
  check(m,format(m,'bold'),source.replace('word','\\textbf{word}'));
  const layout=()=>({lines:[{part:inside(m.doc,at).part,cells:[{from:at,to:at+4}]}]});
  check(m,textChange(m,layout(),'new'),source.replace('word','new'));
  check(m,textChange(m,layout(),''),source.replace('word',''));
  m.selection=caret(source.indexOf('Item.'));
  assert.equal(inside(m.doc,m.selection.head).part.label,'Label');
  check(m,textChange(m,null,'B'),source.replace('Item.','BItem.'));
  assert.equal(blockStyle(m,'enumerate'),undefined);
});
test('unproven arguments, literal environments and unknown grammar stay opaque',()=>{
  const m=setup(String.raw`\begin{unknown}[x]Body.\end{unknown}
\begin{aside}[x]missing required argument\end{aside}
\begin{verbatim}
\begin{claim}literal\end{claim}
\end{verbatim}
A \repeatme{duplicate} \url{example} \target{file} \mathonly{math} \bad{unknown} end.`);
  assert.deepEqual(m.doc.blocks.map(b=>b.type),['raw','raw','raw','paragraph']);
  assert.equal(fields(m.doc).some(p=>p.argument),false);
});

test('Xe keeps metadata, equation tags, alignment tabs and merged column declarations out of math and text edits',()=>{
  const m=setup(String.raw`\maketitle
First line. {\bfseries Styled words}.

\begin{align}
 a&=c\label{eq:first}\\[2pt]
 \intertext{Between.}
 g&=\frac a b\notag
\end{align}
\begin{equation}\label{other} x+y=z \end{equation}
\begin{tabular}{lc}\multicolumn{2}{c}{Merged}\\ A&B\\\end{tabular}`);
  const {source,doc}=m;
  const parts=fields(doc).map(p=>source.slice(p.bodyFrom,p.bodyTo));
  assert.deepEqual(parts,['First line. {\\bfseries Styled words}.','a','=c','Between.','g','=\\frac a b','x+y=z','Merged','A','B']);
  assert.equal(inside(doc,source.indexOf('Styled')).run.marks[0],'bold');
  assert.ok(doc.blocks.at(-1).fixedGrid);
  m.selection=caret(source.indexOf('Merged')+2);
  check(m,textChange(m,null,'X'),source.replace('Merged','MeXrged'));
  m.selection=caret(source.indexOf('=c'));
  assert.equal(split(m),undefined);
  assert.equal(textChange(m,null,'text'),undefined);
});
