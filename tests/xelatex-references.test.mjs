import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {externalAuxLabels} from '../apps/web/latex/reference-commands.mjs';
import {hyperrefConfiguration} from '../apps/web/latex/packages.mjs';

const fixtures=dirname(fileURLToPath(import.meta.url));
const source=name=>join(fixtures,'fixtures','xelatex-references',name);
const haveXeLaTeX=()=>{
  try{execFileSync('xelatex',['--version'],{stdio:'ignore'});return true;}catch{return false;}
};
const havePdftotext=()=>{
  try{execFileSync('pdftotext',['-v'],{stdio:'ignore'});return true;}catch{return false;}
};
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
