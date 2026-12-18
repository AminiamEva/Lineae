import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {externalAuxLabels} from '../apps/web/latex/reference-commands.mjs';
import {hyperrefConfiguration} from '../apps/web/latex/packages.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {bibliographyEntries,citationTargets} from '../apps/web/src/editor/references.js';

const fixtures=dirname(fileURLToPath(import.meta.url));
const source=name=>join(fixtures,'fixtures','xelatex-references',name);
const haveXeLaTeX=()=>{
  try{execFileSync('xelatex',['--version'],{stdio:'ignore'});return true;}catch{return false;}
};
const havePdftotext=()=>{
  try{execFileSync('pdftotext',['-v'],{stdio:'ignore'});return true;}catch{return false;}
};
function bboxPdftotext(){
  const candidates=[process.env.LINEAE_PDFTOTEXT,'C:/texlive/2025/bin/windows/pdftotext',
    '/c/texlive/2025/bin/windows/pdftotext','pdftotext'].filter(Boolean);
  for(const command of candidates){
    const probe=spawnSync(command,['-v'],{encoding:'utf8'});
    const output=(probe.stdout??'')+(probe.stderr??'');
    if(probe.status===0&&/Poppler|version 2[0-9]\./i.test(output))return command;
  }
  return null;
}
function compile(directory,name,runs=2){
  for(let index=0;index<runs;index++){
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,result.stdout+result.stderr);
  }
}
function pdfText(directory,name){
  return execFileSync('pdftotext',[name.replace(/\.tex$/,'.pdf'),'-'],{cwd:directory,encoding:'utf8'});
}
function compileResult(directory,name,runs=1){
  let result;
  for(let index=0;index<runs;index++)
    result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name],
      {cwd:directory,encoding:'utf8'});
  return result;
}
function sourceOptions(name){
  const file=readFileSync(source(name),'utf8');
  return {source:file,options:/\\usepackage\[([^\]]*)\]\{hyperref\}/.exec(file)?.[1]??''};
}

test('real XeLaTeX resolves section, equation and table labels twice',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-xelatex-refs-'));
  try{
    copyFileSync(source('main.tex'),join(directory,'main.tex'));
    compile(directory,'main.tex');
    const aux=readFileSync(join(directory,'main.aux'),'utf8');
    const labels=externalAuxLabels(aux,'');
    const byKey=Object.fromEntries(labels.map(label=>[label.key,label]));
    assert.ok(byKey['sec:intro'],'section label recorded');
    assert.equal(byKey['sec:intro'].number,'1');
    assert.equal(byKey['eq:one'].type,'equation');
    assert.ok(byKey['tab:one']);
    if(havePdftotext()){
      const text=pdfText(directory,'main.tex');
      assert.match(text,/section 1/);
      assert.match(text,/eq\. \(1\)/);
      assert.match(text,/table 1/);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('steps 9-11 keep authored hyperref options and match XeLaTeX driver verdicts',{skip:!haveXeLaTeX()},()=>{
  const authored=[
    ['hyperref/P303-colorlinks.tex','colorlinks=true,linkcolor=blue,citecolor=red'],
    ['hyperref/P304-bookmarks.tex','raiselinks=true, bookmarks=true, bookmarksopenlevel=1, bookmarksopen=true, bookmarksnumbered=true, breaklinks, hyperindex=true, plainpages=false, pdfpagelabels=true, pdfborder={0 0 0.5}'],
    ['hyperref/P305-unicode.tex','unicode=true'],
    ['hyperref/P870-metadata.tex','bookmarks=true,bookmarksopen=true,colorlinks=true,hyperfootnotes=false,filecolor=black,linkcolor=blue,urlcolor=blue,pdfauthor={Christian Tellechea},pdftitle={xstring},pdfsubject={package for strings of tokens},pdfkeywords={xstring,latex,string},pdfcreator={LaTeX}'],
    ['hyperref/driver-xetex.tex','xetex'],
    ['hyperref/driver-tex4ht.tex','tex4ht'],
    ['hyperref/driver-pdftex.tex','pdftex'],
    ['hyperref/driver-dvips.tex','dvips,bookmarksopen'],
  ];
  for(const [name,expected] of authored){
    const {source:file,options}=sourceOptions(name);
    assert.equal(options,expected,name);
    assert.ok(file.includes('\\usepackage['+expected+']{hyperref}'),name+' keeps the authored preamble');
  }
  assert.equal(hyperrefConfiguration('\\usepackage['+authored[0][1]+']{hyperref}').options
    .join(','),'colorlinks=true,linkcolor=blue,citecolor=red');
  assert.equal(hyperrefConfiguration('\\usepackage[dvips,bookmarksopen]{hyperref}').conflict,true);
  assert.equal(hyperrefConfiguration('\\usepackage[tex4ht]{hyperref}').conflict,false);
  const directory=mkdtempSync(join(tmpdir(),'lineae-hyperref-options-'));
  try{
    for(const [name] of authored)copyFileSync(source(name),join(directory,name.split('/').at(-1)));
    for(const name of ['P303-colorlinks.tex','P304-bookmarks.tex','P305-unicode.tex','P870-metadata.tex','driver-xetex.tex','driver-tex4ht.tex']){
      const result=compileResult(directory,name);
      assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
    }
    const tex4htLog=readFileSync(join(directory,'driver-tex4ht.log'),'utf8');
    assert.match(tex4htLog,/Driver: htex4ht/);
    for(const [name,pattern] of [['driver-pdftex.tex',/Wrong driver option `pdftex'/],
      ['driver-dvips.tex',/Wrong DVI mode driver option `dvips'/]]){
      const result=compileResult(directory,name);
      assert.notEqual(result.status,0,name);
      assert.match(readFileSync(join(directory,name.replace(/\.tex$/,'.log')),'utf8'),pattern,name);
    }
    if(havePdftotext()){
      assert.match(pdfText(directory,'P303-colorlinks.tex'),/Colored Links/);
      const info=execFileSync('pdfinfo',['P870-metadata.pdf'],{cwd:directory,encoding:'utf8'});
      assert.match(info,/Title:\s+xstring/);
      assert.match(info,/Author:\s+Christian Tellechea/);
      assert.match(info,/Subject:\s+package for strings of tokens/);
      assert.match(info,/Keywords:\s+xstring,latex,string/);
      assert.match(info,/Creator:\s+LaTeX/);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('real XeLaTeX xr imports an external document label',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-xelatex-xr-'));
  try{
    copyFileSync(source('other.tex'),join(directory,'other.tex'));
    copyFileSync(source('main-external.tex'),join(directory,'main-external.tex'));
    compile(directory,'other.tex');
    compile(directory,'main-external.tex');
    const external=externalAuxLabels(readFileSync(join(directory,'other.aux'),'utf8'),'ext-');
    assert.equal(external.find(label=>label.key==='ext-sec:ext').number,'1');
    if(havePdftotext()){
      const text=pdfText(directory,'main-external.tex');
      assert.doesNotMatch(text,/\?\?/);
      assert.match(text,/1/);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 2 handwritten thebibliography matches XeLaTeX without invoking BibTeX',{skip:!haveXeLaTeX()||!bboxPdftotext()},()=>{
  const poppler=bboxPdftotext();
  const textOf=(directory,name)=>execFileSync(poppler,
    ['-enc','UTF-8',name.replace(/\.tex$/,'.pdf'),'-'],{cwd:directory,encoding:'utf8'});
  const directory=mkdtempSync(join(tmpdir(),'lineae-xelatex-bibliography-'));
  try{
    const article=String.raw`\documentclass{article}
\begin{document}
Numeric \cite{alpha}; explicit \cite{beta}; multi \cite{alpha,gamma}; missing \cite{missing}; duplicate \cite{dup}.
\begin{thebibliography}{99}
\bibitem{alpha} Alpha entry.
\bibitem[Explicit]{beta} Beta entry.
\bibitem{gamma} Gamma entry.
\bibitem{dup} First duplicate.
\bibitem{dup} Second duplicate.
\end{thebibliography}
\end{document}
`;
    writeFileSync(join(directory,'numeric.tex'),article);
    compileResult(directory,'numeric.tex',1);
    const aux=readFileSync(join(directory,'numeric.aux'),'utf8');
    compileResult(directory,'numeric.tex',1);
    assert.equal(readFileSync(join(directory,'numeric.aux'),'utf8'),aux,'aux stable after rerun');
    const pairs=[...aux.matchAll(/\\bibcite\{([^}]+)\}\{([^}]*)\}/g)].map(([,key,label])=>[key,label]);
    assert.deepEqual(pairs.filter(([key],index)=>key!=='dup'||index===3),
      [['alpha','1'],['beta','Explicit'],['gamma','2'],['dup','3']]);
    assert.equal(pairs.at(-1)[1],'4');
    const bibSource=article.slice(article.indexOf('\\begin{thebibliography}'),
      article.indexOf('\\end{thebibliography}')+'\\end{thebibliography}'.length);
    const blocks=importBlocks(bibSource,{engine:'xelatex'});
    assert.equal(blocks.length,1);
    assert.equal(blocks[0].type,'orderedList');
    assert.equal(serialize(blocks[0]),bibSource+'\n\n');
    const doc={content:blocks};
    const entries=bibliographyEntries(doc);
    assert.deepEqual(entries.map(entry=>[entry.key,entry.label,entry.ambiguous]),[
      ['alpha','1',false],['beta','Explicit',false],['gamma','2',false],['dup',null,true],['dup',null,true]]);
    assert.deepEqual(citationTargets('alpha, beta, gamma, dup, missing',null,doc)
      .map(target=>[target.key,target.status,target.label]),[
      ['alpha','resolved','1'],['beta','resolved','Explicit'],['gamma','resolved','2'],
      ['dup','ambiguous',null],['missing','missing',null]]);
    const flat=textOf(directory,'numeric.tex').replace(/\s+/g,' ');
    assert.match(flat,/Numeric \[1\]; explicit \[Explicit\]; multi \[1, 2\]; missing \[\?\]; duplicate \[4\]\./);
    assert.match(flat,/References/);
    assert.match(flat,/\[1\] Alpha entry\./);
    assert.match(flat,/\[Explicit\] Beta entry\./);
    assert.match(flat,/\[2\] Gamma entry\./);
    assert.equal(existsSync(join(directory,'numeric.bbl')),false);
    assert.equal(existsSync(join(directory,'numeric.blg')),false);
    assert.doesNotMatch(readFileSync(join(directory,'numeric.log'),'utf8'),/Running [`']?bibtex|Biber/i);

    const chinese=String.raw`\documentclass[UTF8,fontset=fandol]{ctexart}
\begin{document}
中文引用\cite{zh}与英文\cite{en}及混排\cite{mix}；多键\cite{alpha,beta}。
\begin{thebibliography}{99}
\bibitem{zh} 中文条目。
\bibitem[显式]{beta} 显式标签条目。
\bibitem{en} English entry.
\bibitem{mix} 中英 mixed 条目.
\bibitem{alpha} 默认标签.
\end{thebibliography}
\end{document}
`;
    writeFileSync(join(directory,'chinese.tex'),chinese);
    compileResult(directory,'chinese.tex',1);
    const chineseAux=readFileSync(join(directory,'chinese.aux'),'utf8');
    compileResult(directory,'chinese.tex',1);
    assert.equal(readFileSync(join(directory,'chinese.aux'),'utf8'),chineseAux,'chinese aux stable');
    const chinesePairs=Object.fromEntries([...chineseAux.matchAll(/\\bibcite\{([^}]+)\}\{([^}]*)\}/g)]
      .map(([,key,label])=>[key,label]));
    assert.deepEqual(chinesePairs,{zh:'1',beta:'显式',en:'2',mix:'3',alpha:'4'});
    const chineseBib=chinese.slice(chinese.indexOf('\\begin{thebibliography}'),
      chinese.indexOf('\\end{thebibliography}')+'\\end{thebibliography}'.length);
    const chineseBlocks=importBlocks(chineseBib,{engine:'xelatex'});
    assert.equal(serialize(chineseBlocks[0]),chineseBib+'\n\n');
    const chineseDoc={content:chineseBlocks};
    assert.deepEqual(bibliographyEntries(chineseDoc).map(entry=>[entry.key,entry.label]),[
      ['zh','1'],['beta','显式'],['en','2'],['mix','3'],['alpha','4']]);
    const chineseFlat=textOf(directory,'chinese.tex').replace(/\s+/g,' ');
    for(const expected of ['中文引用','与英文','及混排','[4, 显式]','中文条目','显式标签条目',
      '中英 mixed 条目','默认标签','[1] 中文条目','[2] English entry'])
      assert.ok(chineseFlat.includes(expected),'PDF missing '+expected);
    const fonts=spawnSync('pdffonts',['chinese.pdf'],{cwd:directory,encoding:'utf8'});
    if(fonts.status===0)assert.match(fonts.stdout,/fandol|song|simsun/i);
    const bboxTool=bboxPdftotext();
    if(bboxTool){
      const bbox=execFileSync(bboxTool,['-enc','UTF-8','-bbox-layout','numeric.pdf','-'],
        {cwd:directory,encoding:'utf8'});
      assert.match(bbox,/<word xMin="[0-9.]+" yMin="[0-9.]+" xMax="[0-9.]+" yMax="[0-9.]+">/);
    }

    const elsarticle=String.raw`\documentclass[preprint,12pt]{elsarticle}
\begin{document}
\begin{frontmatter}
\title{Handwritten bibliography}
\author{Test}
\end{frontmatter}
See \cite{alpha} and \cite{beta}.
\begin{thebibliography}{00}
\bibitem{alpha} Alpha entry.
\bibitem[Named]{beta} Beta entry.
\end{thebibliography}
\end{document}
`;
    writeFileSync(join(directory,'els.tex'),elsarticle);
    compileResult(directory,'els.tex',1);
    const elsAux=readFileSync(join(directory,'els.aux'),'utf8');
    compileResult(directory,'els.tex',1);
    assert.equal(readFileSync(join(directory,'els.aux'),'utf8'),elsAux,'elsarticle aux stable');
    const elsFlat=textOf(directory,'els.tex').replace(/\s+/g,' ');
    assert.match(elsFlat,/See \[1\] and \[Named\]\./);
    assert.match(elsFlat,/\[1\] Alpha entry\./);
    assert.match(elsFlat,/\[Named\] Beta entry\./);
    const elsBib=elsarticle.slice(elsarticle.indexOf('\\begin{thebibliography}'),
      elsarticle.indexOf('\\end{thebibliography}')+'\\end{thebibliography}'.length);
    const elsBlocks=importBlocks(elsBib,{engine:'xelatex'});
    assert.equal(serialize(elsBlocks[0]),elsBib+'\n\n');
    assert.deepEqual(bibliographyEntries({content:elsBlocks}).map(entry=>[entry.key,entry.label]),
      [['alpha','1'],['beta','Named']]);
    assert.equal(existsSync(join(directory,'els.bbl')),false);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
