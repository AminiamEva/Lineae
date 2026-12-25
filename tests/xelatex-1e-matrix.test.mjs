import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {hyperrefConfiguration} from '../apps/web/latex/packages.mjs';
import {cleverefConfig} from '../apps/web/latex/reference-commands.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const matrix=JSON.parse(readFileSync(join(here,'fixtures','xelatex-references','1e-p-packages.json'),'utf8'));
const haveXeLaTeX=()=>{
  try{execFileSync('xelatex',['--version'],{stdio:'ignore'});return true;}catch{return false;}
};
const havePdftotext=()=>{
  try{execFileSync(pdftotextBinary(),['-v'],{stdio:'ignore'});return true;}catch{return false;}
};
function documentRows(){
  const text=readFileSync(join(here,'..','docs','xelatex-documentclass-audit','02-work-breakdown.md'),'utf8');
  const block=text.slice(text.indexOf('### 块 1E'),text.indexOf('### 块 1F'));
  const rows=[];
  for(const line of block.split(/\r?\n/)){
    const fields=line.split('|').map(value=>value.trim());
    if(fields.length<6||!/^P\d+$/.test(fields[1]))continue;
    rows.push({id:fields[1],pkg:fields[2].replaceAll('`',''),options:fields[3]==='—'?'':fields[3].replaceAll('`','')});
  }
  return rows;
}
function splitOptions(value){
  if(!value)return [];
  const parts=[];let depth=0,start=0;
  for(let index=0;index<value.length;index++){
    const char=value[index];
    if(char==='{')depth++;
    else if(char==='}')depth=Math.max(0,depth-1);
    else if(char===','&&!depth){parts.push(value.slice(start,index));start=index+1;}
  }
  parts.push(value.slice(start));
  return parts.map(option=>option.trim());
}
const useLine=entry=>'\\usepackage'+(entry.options?'['+entry.options+']':'')+'{'+entry.pkg+'}';
const fixture=name=>join(here,'fixtures','xelatex-references',name);
function compile(directory,name,runs=1){
  let result;
  for(let index=0;index<runs;index++)
    result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name],
      {cwd:directory,encoding:'utf8'});
  return result;
}
function pdfText(directory,name){
  return execFileSync(pdftotextBinary(),[name.replace(/\.tex$/,'.pdf'),'-'],{cwd:directory,encoding:'utf8'});
}

test('step 14 matrix covers every block 1e P ID with its exact authored options',()=>{
  const rows=documentRows();
  assert.equal(rows.length,125);
  assert.deepEqual(matrix,rows);
  const german=new Set(['P399','P400','P746','P747']);
  for(const entry of matrix){
    const use=useLine(entry);
    const preamble='\\documentclass{article}\n'+use+'\n\\begin{document}\nEnglish 中文 mixed.\n\\end{document}\n';
    assert.ok(parseDocument(preamble,{fragment:true}).start.includes(use),entry.id+' keeps '+use);
    if(entry.pkg==='hyperref'){
      const config=hyperrefConfiguration(preamble);
      assert.deepEqual(config.options,splitOptions(entry.options),entry.id+' option order');
      const driver=splitOptions(entry.options).map(option=>option.toLowerCase())
        .find(option=>/^(?:pdftex|dvips|tex4ht|xetex|luatex)$/.test(option))??null;
      assert.equal(config.conflict,['pdftex','dvips','luatex'].includes(driver),entry.id+' driver verdict');
      assert.equal(config.unknown,splitOptions(entry.options).includes('...'),entry.id+' placeholder');
    }
    if(entry.pkg==='cleveref'){
      const config=cleverefConfig(preamble);
      assert.equal(config.language,german.has(entry.id)?'german':'english',entry.id);
      if(entry.id==='P398')assert.equal(config.nosort,true);
      if(['P401','P402','P746','P747'].includes(entry.id))assert.equal(config.nameinlink,true,entry.id);
    }
  }
});

test('step 14 every block 1e P fixture gets the expected real XeLaTeX verdict',{skip:!haveXeLaTeX()},()=>{
  const failures=new Map([
    ['P151',/Wrong driver option `pdftex'/],
    ['P218',/Undefined control sequence|headerps/],
    ['P472',/keyval Error: \.\.\. undefined/],
    ['P513',/Wrong driver option `pdftex'/],
    ['P514',/Wrong driver option `pdftex'/],
    ['P866',/requires pdfTeX or luaTeX/],
    ['P888',/Wrong DVI mode driver option `dvips'/],
    ['P891',/Wrong driver option `pdftex'/],['P892',/Wrong driver option `pdftex'/],
    ['P893',/Wrong driver option `pdftex'/],['P894',/Wrong driver option `pdftex'/],
    ['P895',/Wrong driver option `pdftex'/],
  ]);
  const hyperrefFirst=new Set(['P218','P301','P302','P471']);
  const directory=mkdtempSync(join(tmpdir(),'lineae-1e-p-matrix-'));
  try{
    for(const entry of matrix){
      for(const extension of ['aux','log','pdf','out','toc','dvi','xdv'])rmSync(join(directory,'main.'+extension),{force:true});
      const lines=['\\documentclass{article}'];
      if(hyperrefFirst.has(entry.id))lines.push('\\usepackage{hyperref}');
      lines.push(useLine(entry),'\\begin{document}','English 中文 mixed.',
        '\\section{Scope}\\label{sec:p}','See \\ref{sec:p}.','\\end{document}','');
      writeFileSync(join(directory,'main.tex'),lines.join('\n'));
      const result=compile(directory,'main.tex');
      const log=readFileSync(join(directory,'main.log'),'utf8');
      const expected=failures.get(entry.id);
      if(expected){
        assert.notEqual(result.status,0,entry.id+' should be rejected by XeLaTeX');
        assert.match(log,expected,entry.id);
      }else{
        const firstError=/^!.*$/m.exec(log)?.[0]??'';
        assert.equal(result.status,0,entry.id+' '+useLine(entry)+' '+firstError);
      }
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 14 E074, E324 and E619 fixtures compile to real English/Chinese/mixed output',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-1e-environments-'));
  try{
    for(const name of ['E074-reference.tex','E324-refcontext.tex','E619-references.tex'])
      copyFileSync(fixture('environments/'+name),join(directory,name));
    for(const name of ['E074-reference.tex','E324-refcontext.tex','E619-references.tex']){
      const result=compile(directory,name,2);
      assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
    }
    if(havePdftotext()){
      const e074=pdfText(directory,'E074-reference.tex');
      assert.match(e074,/English 中文 mixed/);
      assert.match(e074,/See 1 and 2/);
      assert.doesNotMatch(e074,/Not typeset|不应出现/);
      const e324=pdfText(directory,'E324-refcontext.tex');
      assert.match(e324,/English 中文 mixed/);
      assert.match(e324,/See 1/);
      assert.doesNotMatch(e324,/\?\?/);
      const e619=pdfText(directory,'E619-references.tex');
      assert.match(e619,/References/);
      assert.match(e619,/English 中文 mixed/);
      assert.match(e619,/third/);
    }
    const e074Aux=readFileSync(join(directory,'E074-reference.aux'),'utf8');
    assert.doesNotMatch(e074Aux,/inside/);
    assert.match(e074Aux,/\\newlabel\{a\}/);
    assert.match(e074Aux,/\\newlabel\{b\}/);
    const e324Aux=readFileSync(join(directory,'E324-refcontext.aux'),'utf8');
    assert.match(e324Aux,/\\newlabel\{sec:scope\}/);
    assert.match(e324Aux,/\\newlabel\{sec:sorted\}/);
    const e619Aux=readFileSync(join(directory,'E619-references.aux'),'utf8');
    assert.match(e619Aux,/\\contentsline \{section\}\{References\}/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
