import {commonPackageSpecimens as examples} from './common-package-specimens.mjs';

// For each provider, pair an isolated command with a second use that tests
// placement, multiple source ranges, a nested argument or a sibling command.
const pairs=String.raw`
fr-fancy|Figure|\wshadowbox{Figure text}|Second|\wshadowbox{First} \wshadowbox{Second}
framed|frame|\begin{framed}A frame.\end{framed}|Second|\begin{framed}Second frame.\end{framed}
ifthen|Yes|\ifthenelse{\equal{a}{a}}{Yes}{No}|Other|\ifthenelse{\equal{x}{y}}{Wrong}{Other}
todonotes|Check|\todo[inline]{Check}|proof
graphics|Text|\rotatebox{0}{Text}|More|\rotatebox{180}{More}
adjustbox|Small|\adjustbox{width=20mm,frame}{Small}|framed
caption|Label|\begin{figure}\captionbox{Label}{Diagram}\end{figure}|Example
subcaption|Label|\begin{figure}\subcaptionbox{Label}{Diagram}\end{figure}|First
bookmark|Text|\hypertarget{simple}{Text}\bookmark[dest=simple]{Bookmark}|content
tcolorbox|Small|\tcbox{Small}|small
xfrac|1|\sfrac{1}{2}|5|Cost \sfrac{5}{7} total.
units|m|\unit[2]{m}|s
relsize|Large|\textlarger{Large}|ABC
pbox|First|\pbox{20mm}{First}|Second
dashrule|Line|Line \hdashrule{15mm}{1pt}{2pt 2pt}|Line
eqparbox|Entry|\eqparbox{group}{Entry}|Second
makebox|Label|\makebox*{Reference}{Label}|Label
fancybox|Shadow|\shadowbox{Shadow}|Double
`;
export const boxExamples=pairs.trim().split('\n').flatMap(line=>{
  const [name,plain,body,combo,combined]=line.split('|');
  const example=examples[name];
  return [{expected:plain,body},{expected:combo,body:combined||example.body}].map((sample,i)=>({
    name,before:example.before||'',setup:example.setup||'',options:example.opt||'',...sample,combined:Boolean(i),
  }));
});

export const physicsExamples=['$\\norm{v}+\\braket{a}{b}$',examples.physics.body].map((body,i)=>({
  name:'physics',body,combined:Boolean(i),expected:'v',options:'',before:'',setup:'',
}));
const prose={
  babel:['\\foreignlanguage{english}{A short phrase.}','A short phrase.','Language-scoped text.','Language-scoped text.','Scoped phrase.'],
  polyglossia:['\\textenglish{A short phrase.}','A short phrase.','Language-scoped text.','Language-scoped text.','Scoped phrase.'],
  csquotes:['\\enquote{Word}','“Word”','“Outer quote with ‘an inner quote’.”','Outer quote with \\enquote{an inner quote}.','Other \\enquote{phrase}.'],
  eurosym:['\\EUR{9}','€\u20099','Price 12.50\u2009€ and €.','12.50','33.75'],
  pifont:['\\ding{51}','✓','✓ and ✗','51','52','\\ding{51} and \\ding{55}'],
};
export const proseExamples=Object.entries(prose).flatMap(([name,[plain,first,second,from,to,body]])=>{
  const example=examples[name];
  return [first,second].map((label,i)=>({
    name,body:i?(body||example.body):plain,label,from,to,combined:Boolean(i),
    expected:label.replace(/\s/g,''),options:name==='eurosym'&&!i?'':example.opt||'',
    before:example.before||'',setup:example.setup||'',
  }));
});
export const viewExamples=[...boxExamples,...physicsExamples,...proseExamples];
