import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext,colorHex,mixedColor,texColor,bodyColorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {resolvePackages} from '../apps/web/latex/packages.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const setup=preamble=>{
  const environmentDefinitions=loadEnvironmentDefinitions(preamble);
  return {environmentDefinitions,colors:colorContext(preamble,environmentDefinitions.packages)};
};
const css=(name,context)=>colorHex(texColor(name,context.colors));

test('color models, definitions, local scope and exact source through a math run',()=>{
  const preamble=String.raw`\documentclass{article}
\usepackage{xcolor}
\definecolor{mint}{HTML}{22BB88}
\colorlet{lightmint}{mint!50}
\begin{document}`+'\n';
  const options=setup(preamble);
  assert.equal(css('mint',options),'#22bb88');
  assert.equal(css('lightmint',options),'#90ddc3');
  assert.equal(css('red!30!green!40!blue',options),'#1f4799');
  const body=String.raw`Before {\color{mint}English 中文 $x+y$} after.`;
  const source=preamble+body+'\n\\end{document}';
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(raw=>importBlocks(raw,options))};
  assert.equal(serialize(doc.content[0]).trim(),body);
  const formula=doc.content[0].content.find(node=>node.type==='math');
  assert.equal(formula.marks[0].attrs.stack[0].color,'#22bb88');
  const projection=sourceProjection(source,doc);
  formula.attrs.latex='x+z';
  const changes=richSourceChanges(projection,doc);
  assert.equal(changes?.length,1);
  const [{from,to,insert}]=changes;
  assert.equal(source.slice(0,from)+insert+source.slice(to),source.replace('x+y','x+z'));
});

test('name tables stay distinct and obsolete options do not load additional packages',()=>{
  assert.equal(css('RubineRed',setup('\\usepackage[dvipsnames]{xcolor}')),'#ff00de');
  assert.equal(css('RubineRed',setup('\\usepackage[usenames]{xcolor}')),null);
  assert.equal(css('AliceBlue',setup('\\usepackage[hyperref,svgnames]{xcolor}')),'#f0f8ff');
  assert.equal(css('Orange',setup('\\usepackage[svgnames,dvipsnames]{xcolor}')),'#ff6321');
  assert.equal(css('AliceBlue',setup('\\PassOptionsToPackage{svgnames}{xcolor}\n\\usepackage{xcolor}')),'#f0f8ff');
  assert.equal(css('aliceblue',setup('\\usepackage[svgnames]{xcolor}')),null);
  assert.equal(css('AntiqueWhite2',setup('\\usepackage[x11names]{xcolor}')),'#eedfcc');
  assert.equal(css('RubineRed',setup('\\usepackage[usenames,dvipsnames]{color}')),'#ff00de');
  assert.deepEqual(resolvePackages('\\usepackage{color}','\\textcolor{red}{X}'),[]);
});

test('table colors apply cell, row and column precedence from the declared xcolor options',()=>{
  const options=setup('\\usepackage[table,svgnames]{xcolor}');
  options.colors=bodyColorContext(String.raw`\rowcolors{2}{AliceBlue}{yellow}`,options.colors);
  const source=String.raw`\begin{tabular}{>{\columncolor{red}}ll}
One & Two\\
\rowcolor{green}Three & \cellcolor[HTML]{112233}Four \\
Five & Six\\\hline
\end{tabular}`;
  const [table]=importBlocks(source,options);
  assert.equal(table.type,'table');
  assert.deepEqual(table.content.map(r=>r.content.map(c=>c.attrs.tblrStyle.backgroundColor??null)),
    [['#ff0000',null],['#00ff00','#112233'],['#f0f8ff','#f0f8ff']]);
  assert.equal(serialize(table),source);
});

test('XeLaTeX pdfrender keeps text and formulas visible and authored settings intact',()=>{
  const options=setup('\\usepackage{pdfrender}');
  for(let mode=0;mode<=7;mode++){
    const source=String.raw`\textpdfrender{TextRenderingMode=${mode},LineWidth=1pt}{English 中文 $a+b$}`;
    const [paragraph]=importBlocks(source,options);
    assert.equal(paragraph.type,'paragraph');
    assert.equal(paragraph.content.find(node=>node.type==='math').attrs.latex,'a+b');
    assert.equal(serialize(paragraph).trim(),source);
  }
});

test('xxcolor registers mixins in source order and nests colormixin scopes',()=>{
  const options=setup(String.raw`\usepackage{pgf,xxcolor}
\newcolormixin\first
\def\first{!50!white}
\newcolormixin{\second}
\def\second{!50!red}`);
  assert.equal(colorHex(mixedColor(texColor('blue',options.colors),options.colors)),'#bf4080');
  const source=String.raw`\begin{color}{red}
\begin{colormixin}{50!black}
\begin{colormixin}{50!white}\color{blue}English 中文\end{colormixin}
\end{colormixin}
After.
\end{color}`;
  const [container]=importBlocks(source,options);
  assert.equal(container.type,'blockquote');
  assert.equal(container.content[0].attrs.environmentColor,'#df4040');
  assert.equal(container.content[0].content[0].content[0].content[0].marks[0].attrs.stack[0].color,'#cf5060');
  assert.equal(serialize(container),source);
});

const has=(command,args)=>spawnSync(command,args,{stdio:'ignore'}).status===0;
const latex=has('xelatex',['--version'])&&['ctex','pdfrender','xcolor','colortbl','xxcolor','pgf']
  .every(name=>has('kpsewhich',[name+'.sty']));
test('XeLaTeX PDF reference preserves pdfrender layout in all eight modes', {
  skip:!latex||!has(pdftotextBinary(),['-v']),
},()=>{
  const directory=resolve('test-results');
  mkdirSync(directory,{recursive:true});
  const cwd=mkdtempSync(join(directory,'1f-pdfrender-'));
  const text=['English $a+b$.','中文 $x+y$。','Mixed 英文 $z$ and text.'];
  for(const usePackage of [true,false]){
    const body=Array.from({length:8},(_,mode)=>text.map(line=>usePackage
      ? '\\textpdfrender{TextRenderingMode='+mode+',LineWidth=1pt,FillColor=red,StrokeColor=blue}{'+line+'}'
      : line).join('\n\n')).join('\n\n');
    const preamble='\\documentclass{article}\n\\usepackage[fontset=fandol]{ctex}\n';
    const name=usePackage?'pdfrender':'control';
    writeFileSync(join(cwd,name+'.tex'),preamble+(usePackage?'\\usepackage{pdfrender}\n':'')+'\\begin{document}\n'+body+'\n\\end{document}\n');
    execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],{cwd});
    execFileSync(pdftotextBinary(),['-bbox',name+'.pdf',name+'.html'],{cwd});
  }
  const words=name=>readFileSync(join(cwd,name+'.html'),'utf8').match(/<word [^>]+>[^<]*<\/word>/g);
  assert.ok(words('control').some(word=>word.includes('Mixed')));
  assert.deepEqual(words('pdfrender'),words('control'));
});
