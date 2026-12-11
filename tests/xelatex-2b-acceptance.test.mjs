// 2B step 1: the block inventory, lossless class/package option views, the
// memoir fragment diagnostics and definition ownership. Later steps extend
// this file; every D/P/E row of the breakdown is accounted for here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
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
