// 2B step 1: the block inventory, lossless class/package option views, the
// memoir fragment diagnostics and definition ownership. Later steps extend
// this file; every D/P/E row of the breakdown is accounted for here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {classDeclaration,counterProfile,fragmentClassOptions} from '../apps/web/latex/counter-profile.mjs';
import {readGlobalColumns} from '../apps/web/latex/columns.mjs';
import {readOptionList,packageDeclarations} from '../apps/web/latex/packages.mjs';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const breakdown=readFileSync(join(here,'..','docs','xelatex-documentclass-audit','02-work-breakdown.md'),'utf8');
const block2B=breakdown.slice(breakdown.indexOf('### 块 2B'),breakdown.indexOf('### 块 2C'));
const table=(title,next)=>{
  const from=block2B.indexOf(title),to=next?block2B.indexOf(next,from):-1;
  return block2B.slice(from,to<0?undefined:to);
};
const classes=[...table('#### 文档类（72 项）','#### 宏包（33 项）')
  .matchAll(/^\| (D\d+) \| `([^`]+)` \| ([^|]+?) \| \d+ \| \d+ \|$/gm)]
  .map(([,id,name,options])=>[id,name,options.trim().replaceAll('`','')]);
const packages=[...table('#### 宏包（33 项）','#### 环境（3 项）')
  .matchAll(/^\| (P\d+) \| `([^`]+)` \| ([^|]+?) \| \d+ \| \d+ \|$/gm)]
  .map(([,id,name,options])=>[id,name,options.trim().replaceAll('`','')]);
const environments=[...table('#### 环境（3 项）')
  .matchAll(/^\| (E\d+) \| `([^`]+)` \| \d+ \| \d+ \|$/gm)].map(([,id,name])=>[id,name]);

test('block 2B has one acceptance record for each of its 108 D/P/E rows',()=>{
  assert.deepEqual([classes.length,packages.length,environments.length],[72,33,3]);
  assert.equal(new Set([...classes,...packages,...environments].map(([id])=>id)).size,108);
  for(const [id,name,options] of classes){
    const optionsRaw=options==='—'?null:options;
    const source='\\documentclass'+(optionsRaw?'['+optionsRaw+']':'')+'{'+name+'}';
    const declaration=classDeclaration(source);
    assert.equal(declaration.present,true,id);
    assert.equal(declaration.rawClassName,name,id);
    assert.equal(declaration.classOptionsRaw,optionsRaw,id);
    const profile=counterProfile(source);
    assert.equal(profile.className,name.toLowerCase(),id);
  }
  for(const [id,name,options] of packages){
    const optionsRaw=options==='—'?null:options;
    const use='\\usepackage'+(optionsRaw?'['+optionsRaw+']':'')+'{'+name+'}';
    const [record]=packageDeclarations(use);
    assert.equal(record?.name,name,id);
    assert.equal(record?.optionsRaw,optionsRaw,id);
    assert.equal(record?.opaque,false,id+' keeps literal options');
  }
  assert.deepEqual(environments.map(([,name])=>name),['articleside','EnvFullwidth','vplace']);
});

test('class and package options keep braces, spaces and duplicates byte-for-byte',()=>{
  const declaration=classDeclaration(
    '\\documentclass[enablepatch={chapter,listoffigures},a4paper, enablepatch={x,y}]{scrartcl}');
  assert.deepEqual(declaration.options,
    ['enablepatch={chapter,listoffigures}','a4paper','enablepatch={x,y}']);
  assert.equal(declaration.classOptionsRaw,
    'enablepatch={chapter,listoffigures},a4paper, enablepatch={x,y}');
  const [list]=packageDeclarations('\\usepackage[enablepatch={chapter,listofigure}]{tocbasic}');
  assert.equal(list?.optionsRaw,'enablepatch={chapter,listofigure}');
  const options=readOptionList('enablepatch={chapter,listofigures},tablecaptionabove');
  assert.deepEqual(options.map(option=>option.semantic),
    ['enablepatch={chapter,listofigures}','tablecaptionabove']);
  // A key-value list inside braces is one option for the class, not two.
  const keyed=readOptionList('paper=6in:9in,10pt,chapterprefix=true');
  assert.deepEqual(keyed.map(option=>[option.key,option.value]),
    [['paper','6in:9in'],['10pt',null],['chapterprefix','true']]);
});

test('memoir syntax examples stay fragments with an explicit diagnosis',()=>{
  for(const raw of ['...','...*pt...','twocolumn...']){
    const source='\\documentclass['+raw+']{memoir}';
    const declaration=classDeclaration(source);
    assert.equal(declaration.classOptionsRaw,raw,raw);
    assert.deepEqual(declaration.options,[raw],raw+' is one option');
    assert.ok(declaration.unsupportedClassOptions.includes(raw),raw+' is diagnosed');
    assert.deepEqual(fragmentClassOptions(source),
      [{option:raw,reason:'Document fragment, not a compilable document.'}],raw);
    // 'twocolumn...' must not be read as the exact twocolumn option.
    if(raw==='twocolumn...')assert.equal(readGlobalColumns(source,'xelatex'),1,raw);
  }
  assert.deepEqual(fragmentClassOptions('\\documentclass[10pt]{memoir}'),[]);
});

test('preamble environment definitions carry origin, arity and source span',()=>{
  const source=[
    '\\newenvironment{articleside}[1][x]{BEGIN #1}{END}',
    '\\newtcolorbox{sidebox}[1][]{blanker,sidebyside}',
  ].join('\n');
  const {definitions}=parseEnvironmentDefinitions(source);
  const environment=definitions.get('articleside');
  assert.equal(environment?.kind,'environment');
  assert.equal(environment?.origin,'document');
  assert.deepEqual(environment?.arity,['1','x']);
  assert.equal(environment?.source,source.split('\n')[0]);
  const box=definitions.get('sidebox');
  assert.equal(box?.kind,'tcolorbox');
  assert.equal(box?.source,source.split('\n')[1]);
});

const fixture=name=>join(here,'fixtures','xelatex-2b',name);
const haveXeLaTeX=()=>{try{execFileSync('xelatex',['--version'],{stdio:'ignore'});return true;}catch{return false;}};

test('memoir controls compile under real XeLaTeX',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const names=['memoir-valid.tex','memoir-10pt.tex','memoir-twocolumn.tex'];
  try{
    for(const name of names)copyFileSync(fixture(name),join(directory,name));
    for(const name of names){
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
      assert.doesNotMatch(readFileSync(join(directory,name.replace(/\.tex$/,'.log')),'utf8'),
        /Undefined control sequence/,name);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 2 rows measured on the real classes (XeLaTeX 2026 probe): scrbook and
// memoir are twoside/openright, scrreprt is oneside/openany, memoir keeps
// \chapter with the article option but numbers only to sections (1/1),
// tufte-book shows chapters only (-1/0) and tufte-handout has no chapter.
const step2=[
  ['D013','scrartcl',null,{chapters:false}],
  ['D015','scrbook',null,{chapters:true,openRight:true,twoside:true,secnumdepth:2,tocdepth:2}],
  ['D020','scrartcl','a4paper',{chapters:false}],
  ['D024','scrartcl','a4paper,9pt',{chapters:false}],
  ['D034','scrartcl','twoside',{chapters:false,twoside:true}],
  ['D037','memoir',null,{chapters:true,openRight:true,twoside:true,secnumdepth:1,tocdepth:1}],
  ['D046','scrreprt',null,{chapters:true,openRight:false,twoside:false,secnumdepth:2,tocdepth:2}],
  ['D226','memoir','article',{chapters:true,secnumdepth:1}],
  ['D236','mwrep',null,{chapters:true,secnumdepth:2,tocdepth:2}],
  ['D271','scrguide','english',{chapters:true,openRight:true,twoside:true}],
  ['D272','scrguide','ngerman',{chapters:true,language:'german'}],
  ['D288','thesis','12pt,a4paper',{chapters:false}],
  ['D289','tufte-book',null,{chapters:true,secnumdepth:-1,tocdepth:0}],
  ['D290','tufte-handout',null,{chapters:false,secnumdepth:-1}],
];

test('step 2 class skeletons carry the measured per-class defaults',()=>{
  for(const [id,name,options,expected] of step2){
    const source='\\documentclass'+(options?'['+options+']':'')+'{'+name+'}';
    const profile=counterProfile(source,'xelatex');
    for(const [key,value] of Object.entries(expected))assert.equal(profile[key],value,id+' '+key);
    const declaration=classDeclaration(source);
    // The unidentified thesis class keeps its options diagnosed instead of
    // guessing book/report semantics; every measured class accepts its row.
    assert.deepEqual(declaration.unsupportedClassOptions,
      id==='D288'?['12pt','a4paper']:[],id+' options');
  }
  // The gate itself is case-insensitive and does not widen ctex handling.
  assert.equal(counterProfile('\\documentclass{Memoir}').chapters,true);
  assert.equal(counterProfile('\\documentclass{scrguide}').chapters,true);
  assert.equal(counterProfile('\\documentclass{ctexart}').chapters,false);
  // Cross-class skeleton: KOMA book/report agree with their ctex counterparts
  // on chapter level and depths; article-like scrartcl matches article, and
  // tufte-handout only shares the chapterless (editable) skeleton.
  const equal=(a,b,keys)=>{const pa=counterProfile('\\documentclass{'+a+'}'),pb=counterProfile('\\documentclass{'+b+'}');
    for(const key of keys)assert.deepEqual(pa[key],pb[key],a+' vs '+b+' '+key);};
  equal('scrbook','ctexbook',['chapters','secnumdepth','tocdepth']);
  equal('scrreprt','ctexrep',['chapters','secnumdepth','tocdepth']);
  equal('scrartcl','article',['chapters','secnumdepth','tocdepth']);
  equal('tufte-handout','article',['chapters']);
});

test('step 2 classes compile part/chapter/section samples',{skip:!haveXeLaTeX()},()=>{
  const samples=[
    ['scrartcl',null,false],['scrartcl','twoside',false],
    ['scrbook',null,true],['scrreprt',null,true],['memoir',null,true],
    ['memoir','article',true],['tufte-book',null,true],['tufte-handout',null,false],
    ['mwrep',null,true],['artikel3',null,false],
  ];
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const sectioning=chapter=>'\\part{Part One}\n'+(chapter?'\\chapter{Chapter One}\n':'')+
    '\\section{Section One}\n\\subsection{Subsection One}\n';
  try{
    for(const [name,option,chapter] of samples){
      const file=name+(option?'-'+option:'')+'.tex';
      const source='\\documentclass'+(option?'['+option+']':'')+'{'+name+'}\n'+
        '\\begin{document}\n'+sectioning(chapter)+
        '中文 mixed with Latin and $E=mc^2$.\n\\end{document}\n';
      writeFileSync(join(directory,file),source);
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,file+'\n'+result.stdout+result.stderr);
      const log=readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
      assert.doesNotMatch(log,/Undefined control sequence|LaTeX Error/,file);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});
