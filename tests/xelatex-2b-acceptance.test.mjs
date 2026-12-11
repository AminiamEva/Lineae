// 2B steps 1-3: the block inventory, lossless class/package option views, the
// memoir fragment diagnostics, definition ownership and the KOMA/memoir page
// register model. Later steps extend this file; every D/P/E row of the
// breakdown is accounted for here.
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
import {typeareaRegisters,memoirRegisters} from '../apps/web/latex/typearea.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readPageSetup,writePageSetup,PAGE_PAPERS} from '../apps/web/latex/geometry.mjs';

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

// Step 3 rows: typearea and memoir page registers measured on XeLaTeX 2026 by
// compiling each row with a \typeout probe of \paperwidth..\parindent (sp) and
// \f@size (pt). The fixture stores the exact sources and register values.
const layoutFixture=JSON.parse(readFileSync(fixture('step3-layout.json'),'utf8'));
const registersFor=source=>(/\\documentclass(?:\[[^\]]*\])?\{memoir\}/.test(source)?memoirRegisters:typeareaRegisters)(source);

test('step 3 KOMA/memoir page registers match the measured XeLaTeX layout',()=>{
  const {rows,oracle}=layoutFixture;
  assert.equal(Object.keys(rows).length,46);
  for(const [id,source] of Object.entries(rows)){
    const o=oracle[id];
    const registers=registersFor(source);
    assert.ok(registers&&!registers.diagnostics.length,id+' has a certified layout');
    const eq=(name,actual,expected)=>assert.equal(actual,expected,id+' '+name);
    eq('paperWidth',registers.paperWidth,Number(o.paper.split('/')[0]));
    eq('paperHeight',registers.paperHeight,Number(o.paper.split('/')[1]));
    eq('twoside',registers.twoside?1:0,o.twoside);
    eq('twocolumn',registers.twocolumn?1:0,o.twocol);
    eq('textWidth',registers.textWidth,o.tw);
    eq('textHeight',registers.textHeight,o.th);
    eq('oddsidemargin',registers.oddsidemargin,o.odem);
    eq('evensidemargin',registers.evensidemargin,o.edem);
    eq('topmargin',registers.topmargin,o.tm);
    eq('headHeight',registers.headHeight,o.hh);
    eq('headSep',registers.headSep,o.hs);
    eq('footSkip',registers.footSkip,o.fs);
    eq('marginparwidth',registers.marginparwidth,o.mpw);
    eq('marginparsep',registers.marginparsep,o.mps);
    eq('columnSep',registers.columnSep,o.cs);
  }
});

test('step 3 registers reach the class page layout and paragraph metrics',()=>{
  const {rows,oracle}=layoutFixture;
  const cssSp=css=>Math.round(Number.parseFloat(css)*72.27/72*65536);
  const IN=4736286;
  for(const [id,source] of Object.entries(rows)){
    const o=oracle[id];
    const profile=typesetProfile(source);
    const layout=profile.pageLayout;
    const paperWidth=Number(o.paper.split('/')[0]),paperHeight=Number(o.paper.split('/')[1]);
    const left=IN+o.odem,top=IN+o.tm+o.hh+o.hs;
    assert.equal(profile.classSizeAuthoritative,true,id);
    assert.equal(profile.paragraphContext.frame,'class',id);
    assert.equal(layout.paper,registersFor(source).paper,id+' paper');
    assert.equal(Math.round(layout.paperWidth*65536),paperWidth,id+' paperWidth');
    assert.equal(Math.round(layout.paperHeight*65536),paperHeight,id+' paperHeight');
    assert.equal(Math.round(layout.textWidth*65536),o.tw,id+' textWidth');
    assert.equal(Math.round(layout.textHeight*65536),o.th,id+' textHeight');
    assert.equal(Math.round(layout.columnSep*65536),o.cs,id+' columnSep');
    assert.equal(Math.round(layout.leftMargin*65536),left,id+' left');
    assert.equal(Math.round(layout.rightMargin*65536),paperWidth-left-o.tw,id+' right');
    assert.equal(Math.round(layout.topMargin*65536),top,id+' top');
    assert.ok(Math.abs(cssSp(profile.fontSize)-Math.round(o.fsize*65536))<=8,id+' fontSize');
    assert.ok(Math.abs(cssSp(profile.lineHeight)-o.bs)<=8,id+' lineHeight');
    // parskip=half zeroes \parindent at class level; paragraph spacing itself
    // is modeled with the KOMA heading step.
    if(!/parskip/.test(source))
      assert.ok(Math.abs(cssSp(profile.paragraphIndent)-o.pi)<=8,id+' paragraphIndent');
  }
});

test('step 3 authored page setup reports the derived class margins',()=>{
  const {rows,oracle}=layoutFixture;
  const mm=sp=>(sp/65536*25.4/72.27).toFixed(3)+'mm';
  const IN=4736286;
  for(const [id,source] of Object.entries(rows)){
    const o=oracle[id];
    const registers=registersFor(source);
    if(!PAGE_PAPERS[registers.paper])continue;
    const paperWidth=Number(o.paper.split('/')[0]),paperHeight=Number(o.paper.split('/')[1]);
    const left=IN+o.odem,top=IN+o.tm+o.hh+o.hs;
    const setup=readPageSetup(source,'xelatex');
    assert.equal(setup.paper,registers.paper,id+' paper');
    assert.equal(setup.orientation,registers.orientation,id+' orientation');
    assert.deepEqual(setup.margins,{
      top:mm(top),right:mm(paperWidth-left-o.tw),bottom:mm(paperHeight-top-o.th),left:mm(left),
    },id);
  }
  // paper=6in:9in has no authored paper record; export keeps the exact frame
  // and the page-setup UI keeps its display fallback.
  assert.equal(readPageSetup(
    '\\documentclass[paper=6in:9in,10pt,twoside]{scrbook}','xelatex').paper,'letter');
});

test('step 3 exporting an untouched derived page setup inserts no geometry',()=>{
  for(const [id,source] of Object.entries(layoutFixture.rows))
    assert.equal(writePageSetup(source,readPageSetup(source,'xelatex'),'xelatex'),source,id);
});

test('step 3 typearea keys are interpreted and unmodeled keys stay diagnosed',()=>{
  const unsupported=source=>classDeclaration(source).unsupportedClassOptions;
  assert.deepEqual(unsupported('\\documentclass[10pt,twoside,BCOR=12mm,DIV=calc]{scrreprt}'),[]);
  assert.deepEqual(unsupported('\\documentclass[DIV15,BCOR12mm]{scrbook}'),[]);
  assert.deepEqual(unsupported('\\documentclass[a4paper,headlines=2.1]{scrartcl}'),[]);
  assert.deepEqual(unsupported('\\documentclass[paper=a5,pagesize]{scrartcl}'),[]);
  assert.deepEqual(unsupported('\\documentclass[DIV=18,parskip=half]{scrartcl}'),['parskip=half']);
  assert.deepEqual(unsupported('\\documentclass[pagesize=auto, fontsize=12pt, DIV=9, parskip=half]{scrartcl}'),
    ['parskip=half']);
  assert.deepEqual(unsupported('\\documentclass[paper=6in:9in,10pt,twoside,pagesize=pdftex,openright,headings=twolinechapter,chapterprefix=true]{scrbook}'),
    ['headings=twolinechapter','chapterprefix=true']);
  assert.deepEqual(unsupported('\\documentclass[paper=a4, pagesize, DIV=20, english, headings=small,11pt, titlepage=false, numbers=noendperiod]{scrreprt}'),
    ['english','headings=small','titlepage=false','numbers=noendperiod']);
  // memoir owns landscape, fullptlayout and the a3/b5/executive papers.
  assert.deepEqual(unsupported('\\documentclass[a3paper,landscape,fullptlayout]{memoir}'),[]);
  assert.deepEqual(unsupported('\\documentclass[b5paper]{memoir}'),[]);
  // Unmodeled pages keep the display fallback instead of a wrong layout.
  for(const source of [
    '\\documentclass[fontsize=13pt]{scrartcl}',
    '\\documentclass[paper=bogus]{scrartcl}',
    '\\documentclass[14pt]{memoir}',
  ]){
    assert.equal(typesetProfile(source).paragraphContext.frame,'display',source);
  }
});

// A representative row per branch of the register model: calculated and
// classic type areas, legacy DIV/BCOR tokens, furniture lines, 9pt landscape,
// a5 retry, custom paper, memoir letter/12pt and article+typearea customs.
const step3Probe=String.raw`\makeatletter
\begin{document}
\typeout{KX paper=\number\paperwidth/\number\paperheight}
\typeout{KX twoside=\if@twoside 1\else 0\fi\space twocol=\if@twocolumn 1\else 0\fi}
\typeout{KX tw=\number\textwidth\space th=\number\textheight}
\typeout{KX odem=\number\oddsidemargin\space edem=\number\evensidemargin\space tm=\number\topmargin}
\typeout{KX hh=\number\headheight\space hs=\number\headsep\space fs=\number\footskip}
\typeout{KX mpw=\number\marginparwidth\space mps=\number\marginparsep\space cs=\number\columnsep}
\typeout{KX ts=\number\topskip\space bs=\number\baselineskip\space pi=\number\parindent\space fsize=\f@size}
\typeout{KX end}
\end{document}
`;

test('step 3 register oracle reproduces under real XeLaTeX',{skip:!haveXeLaTeX()},()=>{
  const {rows,oracle}=layoutFixture;
  const sample=['D047','D060','D119','D120','D255','D258','D270','D224','D230','P599','P1058'];
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const id of sample){
      const file='r-'+id+'.tex';
      writeFileSync(join(directory,file),rows[id]+'\n'+step3Probe);
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      const log=readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
      const record={};
      for(const line of log.split(/\r?\n/)){
        if(!line.startsWith('KX '))continue;
        for(const pair of line.slice(3).split(' ')){
          const eq=pair.indexOf('=');
          if(eq<0)continue;
          const key=pair.slice(0,eq),value=pair.slice(eq+1);
          if(key!=='end')record[key]=Number.isNaN(Number(value))?value:Number(value);
        }
      }
      for(const key of ['twoside','twocol','tw','th','odem','edem','tm','hh','hs','fs','mpw','mps','cs','ts','bs','pi'])
        assert.equal(record[key],oracle[id][key],id+' '+key);
      assert.equal(record.paper,oracle[id].paper,id+' paper');
      assert.equal(record.fsize,oracle[id].fsize,id+' fsize');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});
