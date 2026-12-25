// 2B steps 1-6: the block inventory, lossless class/package option views, the
// memoir fragment diagnostics, definition ownership, the KOMA/memoir page
// register model, the KOMA heading/parskip/numbering/titlepage semantics and
// the tocbasic patch/caption keys.
// Later steps extend this file; every D/P/E row of the breakdown is accounted
// for here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {classDeclaration,counterProfile,fragmentClassOptions} from '../apps/web/latex/counter-profile.mjs';
import {headingOutline} from '../apps/web/latex/heading-numbering.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildTocModel,tocbasicProfile,resolveListStyle} from '../apps/web/latex/toc-model.mjs';
import {readGlobalColumns} from '../apps/web/latex/columns.mjs';
import {readOptionList,packageDeclarations,listPenConfiguration,documentPackageOwnership,multivolConfiguration} from '../apps/web/latex/packages.mjs';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {typeareaRegisters,memoirRegisters,scrguideRegisters,classPageRegisters} from '../apps/web/latex/typearea.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readPageFurniture,pageFurnitureText,scrHeadingMarks} from '../apps/web/latex/page-furniture.mjs';
import {readPageSetup,writePageSetup,PAGE_PAPERS} from '../apps/web/latex/geometry.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {serializeTextEnvironment,importTextEnvironment} from '../apps/web/latex/text-environments.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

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
const installedTypeareaVersion=(()=>{
  if(!haveXeLaTeX())return null;
  const directory=mkdtempSync(join(tmpdir(),'lineae-koma-version-'));
  try{
    writeFileSync(join(directory,'version.tex'),'\\documentclass{scrbook}\\begin{document}x\\end{document}\n');
    spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','version.tex'],
      {cwd:directory,encoding:'utf8'});
    const log=readFileSync(join(directory,'version.log'),'utf8');
    return /Package: typearea [^ ]+ v([\d.]+)/.exec(log)?.[1]??null;
  }catch{return null;}
  finally{rmSync(directory,{recursive:true,force:true});}
})();
const komaDeprecatedIgnored=version=>{
  const match=/^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(version??''));
  if(!match)return false;
  const major=Number(match[1]),minor=Number(match[2]),patch=Number(match[3]??0);
  return major>3||(major===3&&minor>49)||(major===3&&minor===49&&patch>=3);
};
// Xpdf's pdftotext -v exits 99; only a missing binary counts as unavailable.
const pdftotext=pdftotextBinary();
const havePdftotext=()=>{try{execFileSync(pdftotext,['-v'],{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};
const havePyMuPDF=()=>{try{execFileSync('python',['-c','import pymupdf'],{stdio:'ignore'});return true;}catch{return false;}};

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
  ['D271','scrguide','english',{chapters:true,openRight:false,twoside:false}],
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
const komaFixture=JSON.parse(readFileSync(fixture('step5-koma.json'),'utf8'));
const step11Fixture=JSON.parse(readFileSync(fixture('step11-classes.json'),'utf8'));
// Step 12 packages: listpen's \ifcase level table and the compile sheets of
// multivol, bringhurst, memlays and memsty were probed on XeLaTeX 2026.
const step12Fixture=JSON.parse(readFileSync(fixture('step12-packages.json'),'utf8'));
// Step 13 environments: XeLaTeX PDF geometry for articleside, EnvFullwidth
// and vplace measured on the real definitions.
const step13Fixture=JSON.parse(readFileSync(fixture('step13-environments.json'),'utf8'));
const registersFor=source=>classPageRegisters(source);

test('KOMA-Script 3.49.3 ignores legacy DIV15, BCOR12mm and 9pt class options',()=>{
  const source='\\documentclass[a4paper,oneside,DIV15,BCOR12mm]{scrbook}';
  const legacy=typeareaRegisters(source);
  const current=typeareaRegisters(source,{komaVersion:'3.49.3'});
  const modern=typeareaRegisters('\\documentclass[a4paper,oneside]{scrbook}');
  assert.equal(legacy.textWidth,29536534);
  assert.equal(current.textWidth,modern.textWidth);
  assert.equal(current.bcor??0,0);
  const nine='\\documentclass[a4paper,landscape,9pt]{scrartcl}';
  const nineLegacy=typeareaRegisters(nine);
  const nineCurrent=typeareaRegisters(nine,{komaVersion:'3.49.3'});
  const landscape=typeareaRegisters('\\documentclass[a4paper,landscape]{scrartcl}');
  assert.equal(nineLegacy.textWidth,13845249);
  assert.equal(nineLegacy.fontSize,9);
  assert.equal(nineCurrent.textWidth,landscape.textWidth);
  assert.equal(nineCurrent.fontSize,11);
  assert.equal(typeareaRegisters('\\documentclass[a4paper,fontsize=9pt]{scrartcl}',
    {komaVersion:'3.49.3'}).fontSize,9);
});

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

test('sectioned KOMA uses the authored typearea registers in both native profiles',()=>{
  for(const name of ['scrartcl','scrreprt','scrbook']){
    for(const [options,paper] of [['','a4'],['[paper=letter]','letter']]){
      const preamble='% \\documentclass{article}\n\\documentclass'+options+'{'+name+'}';
      const xe=readPageSetup(preamble,'xelatex');
      assert.equal(xe.paper,paper,name+options);
      assert.deepEqual(readPageSetup(preamble,'lualatex'),xe,name+options);
      assert.deepEqual(readPageSetup(preamble),xe,name+options);
    }
  }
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
  assert.deepEqual(unsupported('\\documentclass[DIV=18,parskip=half]{scrartcl}'),[]);
  assert.deepEqual(unsupported('\\documentclass[pagesize=auto, fontsize=12pt, DIV=9, parskip=half]{scrartcl}'),
    []);
  assert.deepEqual(unsupported('\\documentclass[paper=6in:9in,10pt,twoside,pagesize=pdftex,openright,headings=twolinechapter,chapterprefix=true]{scrbook}'),
    []);
  assert.deepEqual(unsupported('\\documentclass[paper=a4, pagesize, DIV=20, english, headings=small,11pt, titlepage=false, numbers=noendperiod]{scrreprt}'),
    ['english']);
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
      const liveModel=komaDeprecatedIgnored(installedTypeareaVersion)
        ? typeareaRegisters(rows[id],{komaVersion:installedTypeareaVersion})
        : null;
      const mapped=liveModel&&!liveModel.diagnostics?.length?{
        twoside:liveModel.twoside?1:0,twocol:liveModel.twocolumn?1:0,tw:liveModel.textWidth,th:liveModel.textHeight,
        odem:liveModel.oddsidemargin,edem:liveModel.evensidemargin,tm:liveModel.topmargin,hh:liveModel.headHeight,
        hs:liveModel.headSep,fs:liveModel.footSkip,mpw:liveModel.marginparwidth,mps:liveModel.marginparsep,
        cs:liveModel.columnSep,paper:oracle[id].paper,
        fsize:liveModel.fontSize===11?10.95:liveModel.fontSize,
      }:oracle[id];
      for(const key of ['twoside','twocol','tw','th','odem','edem','tm','hh','hs','fs','mpw','mps','cs','ts','bs','pi'])
        if(mapped[key]!==undefined)assert.equal(record[key],mapped[key],id+' '+key);
      assert.equal(record.paper,mapped.paper??oracle[id].paper,id+' paper');
      assert.equal(record.fsize,mapped.fsize??oracle[id].fsize,id+' fsize');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 5 rows: KOMA headings (body/TOC/mark three-way), parskip, numbering,
// titlepage, captions, headheight and the letter-class diagnostics. The
// fixture stores the exact sources plus the model and \typeout oracle.
test('step 5 KOMA text semantics match the measured class state',()=>{
  assert.equal(Object.keys(komaFixture.rows).length,15);
  for(const [id,expected] of Object.entries(komaFixture.oracle)){
    const source=komaFixture.rows[id];
    const declaration=classDeclaration(source);
    assert.deepEqual(declaration.unsupportedClassOptions,expected.unsupported,id+' unsupported');
    if(expected.className)assert.equal(declaration.rawClassName,expected.className,id+' class');
    const profile=typesetProfile(source);
    assert.deepEqual(counterProfile(source).koma??null,expected.koma,id+' koma');
    assert.equal(profile.classSize,expected.classSize,id+' size');
    assert.equal(profile.paragraphIndent,expected.paragraphIndent,id+' indent');
    assert.equal(profile.paragraphSpacing??null,expected.paragraphSpacing,id+' spacing');
    assert.equal(profile.titlepageEnabled,expected.titlepageEnabled,id+' titlepage');
    const headings=profile.headingParameters;
    if(expected.headings){
      for(const key of ['part','section','subsection'])
        assert.equal(headings[key].size,expected.headings[key],id+' '+key);
      if(expected.chapter)for(const key of Object.keys(expected.chapter))
        assert.equal(headings.chapter[key],expected.chapter[key],id+' chapter '+key);
      else assert.equal(headings.chapter,undefined,id+' chapter');
    }else assert.equal(headings,null,id+' headings');
  }
  // D182's trailing %{scrartcl} is a comment: the class stays artikel3 and the
  // KOMA options stay diagnosed instead of being reclaimed by scrartcl.
  assert.equal(classDeclaration(komaFixture.rows.D182).className,'artikel3');
  // headheight=19.6pt is a typearea furniture key and keeps its exact value.
  const d125=typeareaRegisters(komaFixture.rows.D125);
  assert.ok(d125&&!d125.diagnostics.length,'D125 certified typearea');
  assert.equal(d125.headHeight,Math.round(19.6*65536),'D125 headheight');
  assert.equal(typeareaRegisters(komaFixture.rows.D074).headHeight,17*65536,'scrbook headheight');
});

test('step 5 KOMA headings keep body, TOC and mark texts apart',()=>{
  const fakeDoc=preamble=>({
    attrs:{layoutPreamble:preamble},
    descendants(callback){
      [['chapter','Long Chapter Body','Short Chapter'],['section','Long Section Body','Short Section']]
        .forEach(([command,text,shortTitle],index)=>callback({
          type:{name:'heading'},attrs:{command,shortTitle},textContent:text,nodeSize:1,
        },index+1));
    },
  });
  const outlineFor=id=>headingOutline(fakeDoc(komaFixture.rows[id]));
  const tocFor=id=>buildTocModel(fakeDoc(komaFixture.rows[id])).entries
    .map(entry=>[entry.displayLabel,entry.tocText]);
  const both=outlineFor('D074'),headOnly=outlineFor('D269');
  assert.deepEqual(both.map(item=>[item.tocText,item.markText]),
    [['Short Chapter','Short Chapter'],['Short Section','Short Section']],'optiontotocandhead');
  assert.deepEqual(headOnly.map(item=>[item.tocText,item.markText]),
    [['Long Chapter Body','Short Chapter'],['Long Section Body','Short Section']],'optiontohead');
  assert.deepEqual(tocFor('D074'),[['1','Short Chapter'],['1.1','Short Section']]);
  assert.deepEqual(tocFor('D269'),[['1','Long Chapter Body'],['1.1','Long Section Body']]);
  // numbers=endperiod adds \autodot to the \numberline slot of every level.
  assert.deepEqual(tocFor('XEND'),[['1.','Short Chapter'],['1.1.','Short Section']]);
  // chapterprefix=true gives the chapter label its own block; without it the
  // number stays inline with the title.
  assert.equal(outlineFor('D270')[0].chapterLabel,'Chapter 1');
  assert.equal(both[0].chapterLabel,null);
});

test('step 5 rows keep Chinese/Latin body bytes through the editor parser',()=>{
  for(const [id,row] of Object.entries(komaFixture.rows)){
    const source=row+'\n\\begin{document}\n中文 mixed with Latin $E=mc^2$.\n\\end{document}\n';
    const parsed=parseDocument(source);
    assert.ok(parsed,id);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,id);
  }
});

test('D182 keeps its commented class line diagnosed and byte-identical',()=>{
  const source=readFileSync(fixture('comment-artikel3.tex'),'utf8');
  const parsed=parseDocument(source);
  assert.ok(parsed);
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source);
  assert.match(parsed.start,/\{artikel3\}%\{scrartcl\}/);
  const declaration=classDeclaration(parsed.start);
  assert.equal(declaration.rawClassName,'artikel3');
  assert.equal(declaration.classOptionsRaw,'parskip=false, DIV=8, headings=normal, pagesize=auto');
  assert.deepEqual(declaration.unsupportedClassOptions,
    ['parskip=false','DIV=8','headings=normal','pagesize=auto']);
  assert.equal(counterProfile(parsed.start).koma,undefined);
});

test('D182 compiles untouched under real XeLaTeX',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('comment-artikel3.tex'),join(directory,'comment.tex'));
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','comment.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,'comment.tex\n'+result.stdout+result.stderr);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// One \typeout line per register: values may contain spaces, so each line is a
// single key=value pair. The chapter probe is absent from the article classes.
const step5Probe=String.raw`\makeatletter
\begin{document}
\@ifundefined{if@chapterprefix}{}{%
\begingroup\usekomafont{chapter}\typeout{KX chapter=\f@size}\endgroup
\begingroup\usekomafont{chapterprefix}\typeout{KX chapterprefix=\f@size}\endgroup
\typeout{KX prefix=\if@chapterprefix 1\else 0\fi}%
\typeout{KX cbs=\scr@chapter@beforeskip}%
\typeout{KX cas=\scr@chapter@afterskip}%
}
\typeout{KX titlepage=\if@titlepage 1\else 0\fi}
\begingroup\usekomafont{section}\typeout{KX section=\f@size}\endgroup
\typeout{KX ps=\the\parskip}
\typeout{KX pi=\the\parindent}
\typeout{KX scappos=\scap@pos}
\typeout{KX scapvalign=\scap@valign}
\typeout{KX oneline=\ifonelinecaptions 1\else 0\fi}
\typeout{KX hh=\the\headheight}
\end{document}
`;

test('step 5 KOMA registers reproduce under real XeLaTeX',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [id,expected] of Object.entries(komaFixture.oracle)){
      if(!expected.probe)continue;
      const file='s5-'+id+'.tex';
      writeFileSync(join(directory,file),komaFixture.rows[id]+'\n'+step5Probe);
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      const log=readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
      const record={};
      for(const line of log.split(/\r?\n/)){
        if(!line.startsWith('KX '))continue;
        const pair=line.slice(3),eq=pair.indexOf('=');
        if(eq<0)continue;
        const key=pair.slice(0,eq).trim(),value=pair.slice(eq+1).trim();
        record[key]=Number.isNaN(Number(value))?value:Number(value);
      }
      for(const [key,value] of Object.entries(expected.probe))
        assert.equal(record[key],value,id+' '+key);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 5 scrlttr2 keeps KOMAold and sections as letter-class diagnostics',
  {skip:!haveXeLaTeX()},()=>{
  assert.equal(counterProfile(komaFixture.rows.D274).koma,undefined);
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const id of ['D273','D274']){
      writeFileSync(join(directory,id+'.tex'),
        komaFixture.rows[id]+'\n\\begin{document}\nLetter text. 中文 mixed.\n\\end{document}\n');
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',id+'.tex'],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      const log=readFileSync(join(directory,id+'.log'),'utf8');
      assert.match(log,/Class scrlttr2 Warning: loading of LCO via class option `KOMAold'/);
      assert.equal(/Unused global option\(s\):/.test(log),id==='D274',id+' unused');
      if(id==='D274')assert.match(log,/\[sections\]/);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 5 three-way titles, chapter prefix and endperiod reach the PDF',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const threeWay='\\tableofcontents\n\\chapter[Short Chapter]{Long Chapter Body}\n'+
    '\\section[Short Section]{Long Section Body}\n';
  const pdfDocs=[
    ['P270',komaFixture.rows.D270,'\\chapter{Long Chapter}\nText.\n'],
    ['P276',komaFixture.rows.D276,'\\chapter{Long Chapter}\n\\section{Long Section}\nText.\n'],
    ['XEND',komaFixture.rows.XEND,threeWay+'Text.\n'],
    ['D074',komaFixture.rows.D074,threeWay+'First page text.\n\\newpage\nSecond page text.\n'],
    ['D269',komaFixture.rows.D269,threeWay+'First page text.\n\\newpage\nSecond page text.\n'],
  ];
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [name,head,body] of pdfDocs){
      writeFileSync(join(directory,name+'.tex'),
        head+'\n\\begin{document}\n'+body+'\\end{document}\n');
      const args=['-interaction=nonstopmode','-halt-on-error',name+'.tex'];
      for(let pass=1;pass<=2;pass++){
        const result=spawnSync('xelatex',args,{cwd:directory,encoding:'utf8'});
        assert.equal(result.status,0,name+' pass '+pass+'\n'+result.stdout+result.stderr);
      }
    }
    const pages=name=>spawnSync(pdftotext,['-layout',join(directory,name+'.pdf'),'-'],
      {encoding:'utf8'}).stdout.split('\f')
      .map(page=>page.split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
    const pageWith=(name,marker)=>{
      const page=pages(name).find(lines=>lines.includes(marker));
      assert.ok(page,name+' has '+marker);
      return page;
    };
    // chapterprefix=true draws "Chapter 1" as its own line, twolinechapter.
    const p270=pageWith('P270','Text.');
    assert.ok(p270.includes('Chapter 1')&&p270.includes('Long Chapter'),'D270');
    // headings=small keeps the chapter at 14.4pt and the section at 12pt.
    const p276=pageWith('P276','Text.');
    assert.ok(p276.includes('1 Long Chapter')&&p276.includes('1.1 Long Section'),'D276');
    // numbers=endperiod: body and rendered TOC add the dot, the .toc source
    // keeps \numberline without it.
    const endToc=pageWith('XEND','Contents');
    assert.ok(endToc.some(line=>line.startsWith('1. Short Chapter')),'endperiod chapter');
    assert.ok(endToc.some(line=>line.startsWith('1.1. Short Section')),'endperiod section');
    const endBody=pageWith('XEND','1. Long Chapter Body');
    assert.ok(endBody.includes('1.1. Long Section Body'),'endperiod body');
    const endTocRaw=readFileSync(join(directory,'XEND.toc'),'utf8');
    assert.match(endTocRaw,/\\numberline \{1\}Short Chapter/);
    assert.match(endTocRaw,/\\numberline \{1\.1\}Short Section/);
    // D074 sends the optional argument to both TOC and header; D269 only to
    // the header, so the TOC keeps the mandatory (body) title.
    const toc074=pageWith('D074','Contents');
    assert.ok(toc074.some(line=>line.startsWith('1 Short Chapter')),'D074 TOC short');
    assert.ok(!toc074.some(line=>line.includes('Long Chapter Body')),'D074 TOC long');
    const body074=pageWith('D074','First page text.');
    assert.ok(body074.includes('1 Long Chapter Body')&&body074.includes('1.1 Long Section Body'));
    const mark074=pageWith('D074','Second page text.');
    assert.ok(mark074.includes('1 Short Chapter'),'D074 header mark');
    const toc269=pageWith('D269','Contents');
    assert.ok(toc269.some(line=>line.startsWith('1 Long Chapter Body')),'D269 TOC long');
    const mark269=pageWith('D269','Second page text.');
    assert.ok(mark269.includes('1 Short Chapter'),'D269 header mark');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 6 tocbasic: the option surface keeps every enablepatch name the package
// knows, records unknown spellings without fixing them, and only the 3.46+
// caption keys change caption placement.
const tocbasicFixture=JSON.parse(readFileSync(fixture('step6-tocbasic.json'),'utf8'));

test('step 6 tocbasic keeps patches, unknown names and caption keys apart',()=>{
  assert.equal(Object.keys(tocbasicFixture.rows).length,8);
  for(const [id,row] of Object.entries(tocbasicFixture.rows)){
    const profile=tocbasicProfile(row.preamble);
    const patches=Object.fromEntries(Object.keys(profile.patches)
      .map(name=>[name,row.patches.includes(name)]));
    assert.deepEqual(profile.patches,patches,id+' patches');
    assert.deepEqual(profile.unknown,row.unknown,id+' unknown');
    assert.equal(profile.tableCaptionAbove,row.tableCaptionAbove,id+' caption above');
    assert.equal(profile.komaClass,row.komaClass,id+' koma');
    assert.equal(profile.present,true,id+' present');
    // The TOC model carries the same profile instead of reinterpreting it.
    assert.deepEqual(resolveListStyle(row.preamble,'lof').tocbasic,profile,id+' list style');
    // The original package option text stays byte-for-byte, braces included.
    const [,options]=/\\usepackage(\[[^\]]*\])?\{tocbasic\}/.exec(row.preamble);
    const record=packageDeclarations(row.preamble).find(item=>item.name==='tocbasic');
    assert.equal(record.optionsRaw,options?options.slice(1,-1):null,id+' options');
  }
  // The manual's singular listofigure never enables listoffigures; two
  // enablepatch keys accumulate instead of overwriting each other.
  const p585=tocbasicProfile(tocbasicFixture.rows.P585.preamble);
  assert.equal(p585.patches.listoffigures,false);
  const p589=tocbasicProfile(tocbasicFixture.rows.P589.preamble);
  assert.equal(p589.patches.chapter&&p589.patches.listoffigures,true);
  // KOMA classes refuse the chapter patch; the diagnostic carries that fact.
  const koma=tocbasicProfile(tocbasicFixture.rows.KOMA.preamble);
  assert.equal(koma.diagnostics.length,1);
  assert.match(koma.diagnostics[0].reason,/chapter patch/);
});

// One \typeout line per key so log wrapping cannot split a value. \in@ does
// not expand its macro argument, so each call is pre-expanded under \edef.
const step6Probe=String.raw`\makeatletter
\AtBeginDocument{%
\typeout{KX tb=\csname ver@tocbasic.sty\endcsname}%
\edef\lineae@lo{\meaning\listoffigures}%
\edef\lineae@a{\noexpand\in@{\string\listoftoc}{\lineae@lo}}\lineae@a
\ifin@\typeout{KX lolist=1}\else\typeout{KX lolist=0}\fi
\edef\lineae@b{\noexpand\in@{\string\@starttoc}{\lineae@lo}}\lineae@b
\ifin@\typeout{KX lostart=1}\else\typeout{KX lostart=0}\fi
}
\makeatother
`;
const step6BookBody=String.raw`\begin{document}
\tableofcontents
\listoffigures
\listoftables
\chapter{Alpha}
\section{Alpha One}
Text alpha.
\begin{figure}[h]\centering\rule{1cm}{1cm}\caption{Fig Alpha}\end{figure}
\begin{table}[h]\centering\begin{tabular}{c}x\end{tabular}\caption{Tab Alpha}\end{table}
\chapter{Beta}
\section{Beta One}
Text beta.
\begin{figure}[h]\centering\rule{1cm}{1cm}\caption{Fig Beta}\end{figure}
\begin{table}[h]\centering\begin{tabular}{c}y\end{tabular}\caption{Tab Beta}\end{table}
\end{document}
`;
function step6LogRecord(log){
  const record={};
  for(const line of log.split(/\r?\n/)){
    if(!line.startsWith('KX '))continue;
    const pair=line.slice(3),eq=pair.indexOf('=');
    if(eq<0)continue;
    record[pair.slice(0,eq).trim()]=pair.slice(eq+1).trim();
  }
  return record;
}

test('step 6 tocbasic patches reproduce the measured book behavior',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const patched=['P586','P589','P590'];
  const chapterPatch=['P585','P586','P588','P589'];
  let p261Text=null;
  try{
    for(const id of ['P261','P585','P586','P588','P589','P590']){
      const file='s6-'+id+'.tex';
      writeFileSync(join(directory,file),
        tocbasicFixture.rows[id].preamble+'\n'+step6Probe+step6BookBody);
      for(let pass=0;pass<2;pass++){
        const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
          {cwd:directory,encoding:'utf8'});
        assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      }
      const log=readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
      const lof=readFileSync(join(directory,file.replace(/\.tex$/,'.lof')),'utf8');
      const lot=readFileSync(join(directory,file.replace(/\.tex$/,'.lot')),'utf8');
      const version=/Package: tocbasic [^ ]+ v([\d.]+)/.exec(log);
      assert.match(version?.[1]??'',/^3\.49\.\d+$/,id+' tocbasic version');
      // Only enablepatch=chapter asks for the dangerous note; the singular
      // listofigure is warned and ignored verbatim, typo included.
      assert.equal(log.includes(tocbasicFixture.oracle.chapterInfo),chapterPatch.includes(id),id+' chapter info');
      assert.equal(log.includes(tocbasicFixture.oracle.unknownWarning),id==='P585',id+' unknown patch');
      const record=step6LogRecord(log);
      assert.equal(record.lolist,patched.includes(id)?'1':'0',id+' listoffigures meaning');
      assert.equal(record.lostart,patched.includes(id)?'0':'1',id+' @starttoc meaning');
      // book.cls already writes the chapter skip into both float lists; the
      // tocbasic chapter patch must not double it.
      assert.equal((lof.match(/\\addvspace/g)||[]).length,2,id+' lof skip');
      assert.equal((lot.match(/\\addvspace/g)||[]).length,2,id+' lot skip');
      // The patched \listoffigures goes through \listoftoc and leaves its end
      // marker in the lof only; listoftables was never enabled.
      assert.equal(lof.includes(tocbasicFixture.oracle.endMarker),patched.includes(id),id+' lof end marker');
      assert.equal(lot.includes(tocbasicFixture.oracle.endMarker),false,id+' lot end marker');
      if(havePdftotext()&&(id==='P261'||id==='P586')){
        // The list patch keeps the rendered list identical.
        const pdf=spawnSync(pdftotext,['-layout',file.replace(/\.tex$/,'.pdf'),'-'],
          {cwd:directory,encoding:'utf8'});
        const pageText=String(pdf.stdout).replace(/\f/g,'').replace(/[ \t]+$/gm,'').trim();
        if(id==='P261')p261Text=pageText;
        else assert.equal(pageText,p261Text,id+' PDF layout');
      }
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// P587: enablepatch=caption plus tablecaptionabove. Without the caption
// package the patch only swaps \abovecaptionskip/\belowcaptionskip, so the
// already written caption moves 10pt closer to the tabular.
test('step 6 tablecaptionabove swaps the caption gap in the real PDF',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const body=String.raw`\begin{document}
\begin{table}[h]\centering
\begin{tabular}{c}CELLONE\end{tabular}
\caption{Tab Base}
\end{table}
\end{document}
`;
  const rows=[
    ['CAP0','\\documentclass{article}'],
    ['CAP1',tocbasicFixture.rows.P587.preamble],
    ['CAP2','\\documentclass{article}\n\\usepackage[enablepatch=caption]{tocbasic}'],
  ];
  let cap0Gap=null;
  const gapOf=name=>{
    const result=spawnSync(pdftotext,['-bbox',name+'.pdf','-'],
      {cwd:directory,encoding:'utf8'});
    const words=[...String(result.stdout).matchAll(
      /<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([,yMin,yMax,text])=>({text,yMin:Number(yMin),yMax:Number(yMax)}));
    const cell=words.find(word=>word.text==='CELLONE');
    const caption=words.find(word=>word.text==='Tab');
    assert.ok(cell&&caption,name+' bbox words');
    return caption.yMin-cell.yMax;
  };
  try{
    for(const [id,head] of rows){
      writeFileSync(join(directory,id+'.tex'),head+'\n'+body);
      for(let pass=0;pass<2;pass++){
        const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',id+'.tex'],
          {cwd:directory,encoding:'utf8'});
        assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      }
      const log=readFileSync(join(directory,id+'.log'),'utf8');
      const version=/Package: tocbasic [^ ]+ v([\d.]+)/.exec(log)?.[1]??'0';
      // The caption keys exist since 3.46; older tocbasic rejects them, so the
      // version decides which real behavior is asserted.
      if(id==='CAP1'&&version.localeCompare('3.46','en',{numeric:true})<0){
        assert.match(log,/Unknown key|undefined/i,id+' old tocbasic');
        continue;
      }
      const gap=gapOf(id);
      if(id==='CAP0')cap0Gap=gap;
      else if(id==='CAP1')
        assert.ok(Math.abs((cap0Gap-gap)-tocbasicFixture.oracle.captionGapPt)<0.6,
          id+' caption gap '+gap.toFixed(2));
      else assert.ok(Math.abs(gap-cap0Gap)<0.6,id+' caption gap '+gap.toFixed(2));
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// The installed tocbasic 3.49.2 calls an undefined \msg_warn on KOMA hosts:
// enablepatch=chapter aborts instead of warning. The model already reports it.
test('step 6 KOMA classes refuse the chapter patch like the installed tocbasic',
  {skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    writeFileSync(join(directory,'KOMA.tex'),
      '\\documentclass{scrbook}\n\\usepackage[enablepatch=chapter]{tocbasic}\n'+
      '\\begin{document}\nText.\n\\end{document}\n');
    const result=spawnSync('xelatex',['-interaction=nonstopmode','KOMA.tex'],
      {cwd:directory,encoding:'utf8'});
    const log=readFileSync(join(directory,'KOMA.log'),'utf8');
    const version=/Package: tocbasic [^ ]+ v([\d.]+)/.exec(log)?.[1];
    if(version===tocbasicFixture.oracle.version||/\\msg_warn:nnnn/.test(log)){
      assert.notEqual(result.status,0,'KOMA chapter patch must abort');
      assert.match(log,/\\msg_warn:nnnn/);
      assert.match(log,/dangerous-patch/);
    }else{
      assert.ok(result.status===0||/dangerous[- ]patch/.test(log),'KOMA chapter patch');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Bilingual chapter/float lists: the list patch must leave page numbers and
// hyperref anchors stable across edits, and the optional chapter argument must
// keep feeding the TOC slot while the mandatory title stays in the body.
const step6Chinese=chapter2=>String.raw`\documentclass[UTF8,fontset=fandol]{ctexbook}
\usepackage[enablepatch={chapter,listoffigures}]{tocbasic}
\usepackage{hyperref}
\begin{document}
\tableofcontents
\listoffigures
\listoftables
\chapter[短章一]{第一章 中文标题}
\section[Short One]{第一节 混排 Mixed Section}
正文中文 Latin text.
\begin{figure}[h]\centering\rule{1cm}{1cm}\caption{中文图题 Mixed caption}\end{figure}
\begin{table}[h]\centering\begin{tabular}{c}x\end{tabular}\caption{表题 Table caption}\end{table}
\chapter{`+chapter2+String.raw`}
\section{第二节 English Section}
More text. 更多文字。
\begin{figure}[h]\centering\rule{1cm}{1cm}\caption{Second figure}\end{figure}
\end{document}
`;
const step6ListTokens=text=>text.split(/\r?\n/)
  .filter(line=>line.startsWith('\\contentsline'))
  .map(line=>{
    const match=/\}\{(\d+)\}\{([^}]*)\}%?$/.exec(line.trim());
    return match?match[1]+'|'+match[2]:line.trim();
  });

test('step 6 tocbasic lists survive bilingual edits and stable recompiles',
  {skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const compile=name=>{
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
  };
  try{
    const first=step6Chinese('第二章 混合 Chapter Two');
    // Byte-identical editor round-trip before any compile.
    const parsed=parseDocument(first);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,first,'round-trip');
    writeFileSync(join(directory,'CH.tex'),first);
    compile('CH');compile('CH');
    const toc2=readFileSync(join(directory,'CH.toc'),'utf8');
    const lof2=readFileSync(join(directory,'CH.lof'),'utf8');
    const lot2=readFileSync(join(directory,'CH.lot'),'utf8');
    compile('CH');
    assert.equal(readFileSync(join(directory,'CH.toc'),'utf8'),toc2,'toc stable');
    assert.equal(readFileSync(join(directory,'CH.lof'),'utf8'),lof2,'lof stable');
    // ctex puts the chapter string into the TOC slot; the optional argument
    // fills it, and the mandatory title stays only in the body.
    assert.match(toc2,/\\numberline \{第一章\\hspace \{\.3em\}\}短章一\}\{\d+\}\{chapter\.1\}/);
    assert.match(toc2,/\\numberline \{1\.1\}Short One\}\{\d+\}\{section\.1\.1\}/);
    assert.match(toc2,/第二章 混合 Chapter Two\}\{\d+\}\{chapter\.2\}/);
    assert.match(toc2,/\\numberline \{2\.1\}第二节 English Section\}\{\d+\}\{section\.2\.1\}/);
    assert.match(lof2,/中文图题 Mixed caption\}\}\{\d+\}\{figure\.1\.1\}/);
    assert.match(lof2,/Second figure\}\}\{\d+\}\{figure\.2\.1\}/);
    // ctexbook writes the chapter skip itself; the list patch only adds its
    // end marker to the lof, never the lot.
    assert.equal((lof2.match(/\\addvspace/g)||[]).length,2);
    assert.equal((lot2.match(/\\addvspace/g)||[]).length,2);
    assert.ok(lof2.includes(tocbasicFixture.oracle.endMarker),'lof end marker');
    assert.equal(lot2.includes(tocbasicFixture.oracle.endMarker),false,'lot end marker');
    // An edit in chapter 2 keeps every page and anchor of the two lists.
    const edited=step6Chinese('第二章 混合 Chapter Two EDITED');
    writeFileSync(join(directory,'CH2.tex'),edited);
    compile('CH2');compile('CH2');
    const tocEdited=readFileSync(join(directory,'CH2.toc'),'utf8');
    assert.match(tocEdited,/Chapter Two EDITED\}\{\d+\}\{chapter\.2\}/);
    assert.deepEqual(step6ListTokens(tocEdited),step6ListTokens(toc2),'toc tokens');
    assert.deepEqual(step6ListTokens(readFileSync(join(directory,'CH2.lof'),'utf8')),
      step6ListTokens(lof2),'lof tokens');
    // The authored option line is never rewritten by the edit.
    const optionLine='\\usepackage[enablepatch={chapter,listoffigures}]{tocbasic}';
    assert.equal(edited.replace(' EDITED',''),first,'only the title changed');
    assert.ok(edited.split(/\r?\n/).includes(optionLine),'options untouched');
  }finally{rmSync(directory,{recursive:true,force:true});}
});


// Step 7 scrlayer-scrpage: the layer style keeps the measured slot layout and
// the expl3 first-right/last-left mark channels; chapter openings select the
// paired plain style instead of inheriting the running mark. Raw layer and
// note-column declarations stay authored source, never flattened into slots.
const scrlayerFixture=JSON.parse(readFileSync(fixture('step7-scrlayer.json'),'utf8'));
const step7Source=row=>'\\documentclass'+(row.options?'['+row.options+']':'')+'{'+row.class+'}\n'+
  row.preamble+row.body.split('{{filler}}').join(scrlayerFixture.filler);
const step7Preamble=source=>source.slice(0,source.indexOf('\\begin{document}'));
const step7Parity=index=>(index+1)%2?'odd':'even';
const step7Sides=['left','center','right'];
function step7Segments(cells,region,parity,index,marks){
  return cells.filter(cell=>cell[0]===region&&cell[2]===parity)
    .map(([,side,,value])=>({text:value==='page'?String(index+1):
      value==='headmark'?marks:value,side}))
    .filter(segment=>segment.text)
    .sort((a,b)=>step7Sides.indexOf(a.side)-step7Sides.indexOf(b.side));
}

test('step 7 scrlayer layers keep the measured slots, marks and pages',()=>{
  for(const [id,row] of Object.entries(scrlayerFixture.rows)){
    const source=step7Source(row),preamble=step7Preamble(source);
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,id+' round-trip');
    const record=packageDeclarations(preamble).find(item=>item.name==='scrlayer-scrpage');
    assert.equal(record?.optionsRaw??null,row.optionsRaw,id+' scrlayer options');
    const state=readPageFurniture(preamble,'','xelatex');
    assert.equal(state.style,row.style,id+' style');
    assert.equal(state.oddEven,row.twoside,id+' twoside');
    if(row.scrMarks)assert.deepEqual(state.scrMarks,row.scrMarks,id+' scrMarks');
    else assert.equal(state.scrMarks,undefined,id+' scrMarks');
    assert.ok(state.plainSlots,id+' paired plain');
    const expectCells=(cells,slots,label)=>{
      for(const region of ['header','footer'])
        for(const slot of step7Sides)
          for(const parity of ['odd','even']){
            const cell=cells.find(entry=>entry[0]===region&&entry[1]===slot&&entry[2]===parity);
            const text=pageFurnitureText(slots[region][slot][parity],1,{headmark:'H'});
            if(!cell)assert.equal(text,'',id+' '+label+' '+region+'.'+slot+'.'+parity);
            else assert.equal(text,cell[3]==='page'?'1':cell[3]==='headmark'?'H':cell[3],
              id+' '+label+' '+region+'.'+slot+'.'+parity);
          }
    };
    expectCells(row.slots,state,'slot');
    expectCells(row.plain,state.plainSlots,'plain');
    // Without automark on a stock class no mark channel is installed; the
    // layer still prints its page band (measured article, 3.49.2).
    const marks=state.scrMarks?scrHeadingMarks(row.headings,row.count,row.twoside,state.scrMarks.autooneside,
      step7Parity,state.scrMarks.levels,state.scrMarks.upper):Array(row.count).fill('');
    assert.deepEqual(marks,row.marks,id+' marks');
    // Every measured page agrees with the model: chapter openings show the
    // plain cells (no inherited mark), the rest show the running mark.
    for(let index=0;index<row.count;index++){
      const plain=row.plainPages.includes(index),cells=plain?row.plain:row.slots;
      // One-sided pages always select the odd layer, whatever their parity.
      const parity=row.twoside?step7Parity(index):'odd';
      assert.deepEqual(row.pages[index],{
        h:step7Segments(cells,'header',parity,index,marks[index]),
        f:step7Segments(cells,'footer',parity,index,marks[index]),
      },id+' page '+(index+1));
    }
  }
});

function step7Pages(pdfText,row){
  const width=Number(/<page[^>]*width="([\d.]+)"/.exec(pdfText)?.[1]??0);
  const height=Number(/<page[^>]*height="([\d.]+)"/.exec(pdfText)?.[1]??0);
  return pdfText.split(/<page /).slice(1).map(page=>{
    const words=[...page.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([,xMin,yMin,xMax,yMax,text])=>({xMin:+xMin,yMin:+yMin,xMax:+xMax,yMax:+yMax,text}));
    const line=filter=>{
      const selected=words.filter(filter).sort((a,b)=>a.xMin-b.xMin);
      if(!selected.length)return [];
      const segments=[];
      let last=null;
      for(const word of selected){
        if(last&&word.xMin-last.xMax>40)segments.push([]);
        (segments.at(-1)??segments[segments.push([])-1]).push(word);
        last=word;
      }
      return segments.map(segment=>{
        const xMin=segment[0].xMin,xMax=segment.at(-1).xMax;
        const side=Math.abs((xMin+xMax)/2-width/2)<40?'center':xMin<width/2?'left':'right';
        return {text:segment.map(word=>word.text).join(' '),side};
      });
    };
    return {h:line(word=>word.yMax<row.headBand),f:line(word=>word.yMin>height-row.footBand)};
  });
}

test('step 7 scrlayer page furniture reproduces the measured PDF boxes',
  {skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [id,row] of Object.entries(scrlayerFixture.rows)){
      const file='s7-'+id+'.tex';
      writeFileSync(join(directory,file),step7Source(row));
      for(let pass=0;pass<2;pass++){
        const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
          {cwd:directory,encoding:'utf8'});
        assert.equal(result.status,0,id+'\n'+result.stdout+result.stderr);
      }
      const log=readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
      const version=/Package: scrlayer-scrpage [^ ]+ v([\d.]+)/.exec(log)?.[1];
      if(row.scrlayer)assert.match(version??'',/^3\.49\.\d+$/,id+' scrlayer version');
      if(!havePdftotext())continue;
      const pdf=spawnSync(pdftotext,['-bbox',file.replace(/\.tex$/,'.pdf'),'-'],
        {cwd:directory,encoding:'utf8',maxBuffer:1<<24});
      const pages=step7Pages(String(pdf.stdout),row);
      assert.equal(pages.length,row.count,id+' pages');
      assert.deepEqual(pages,row.pages,id+' boxes');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

const step7LayerSource=String.raw`\documentclass{article}
\usepackage{scrlayer}
\DeclareNewLayer[head,contents={\hfill\small Layer Text}]{lineae.head}
\DeclareNewLayer[head,contents={\small Added Layer}]{lineae.added}
\DeclareNewPageStyleByLayers{lineaeStyle}{lineae.head}
\AddLayersToPageStyle{lineaeStyle}{lineae.added}
\pagestyle{lineaeStyle}
\begin{document}
Body text only.
\end{document}
`;
const step7NoteSource=String.raw`\documentclass{scrartcl}
\usepackage[automark]{scrlayer-scrpage}
\usepackage{scrlayer-notecolumn}
\begin{document}
Main text here. Note follows.
\makenote{Margin note text}
More text.
\end{document}
`;

test('step 7 raw scrlayer layers and note columns stay untouched source',()=>{
  const parsed=parseDocument(step7LayerSource);
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,step7LayerSource,'layer round-trip');
  const layerState=readPageFurniture(step7Preamble(step7LayerSource),'','xelatex');
  // An unknown layer page style stays by name; the layer contents are not
  // copied into header/footer slots as if they were \fancyhead text.
  assert.equal(layerState.style,'lineaeStyle');
  for(const region of ['header','footer'])
    for(const slot of step7Sides)
      for(const parity of ['odd','even'])
        assert.equal(layerState[region][slot][parity],'','layer '+region+'.'+slot+'.'+parity);
  const notes=parseDocument(step7NoteSource);
  assert.equal(notes.start+notes.blocks.join('')+notes.end,step7NoteSource,'note round-trip');
  const noteState=readPageFurniture(step7Preamble(step7NoteSource),'','xelatex');
  assert.equal(JSON.stringify([noteState.header,noteState.footer]).includes('Margin'),false,
    'note text is not furniture');
  // A body edit leaves the preamble, options and raw declarations byte-for-byte.
  const edited=step7LayerSource.replace('Body text only.','Edited body only.');
  assert.equal(step7Preamble(edited),step7Preamble(step7LayerSource),'preamble unchanged');
  assert.ok(parseDocument(edited).blocks.join('').includes('Edited body only.'));
});

test('step 7 raw scrlayer layers and note columns render where LaTeX puts them',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const compile=file=>{
    for(let pass=0;pass<2;pass++){
      const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',file],
        {cwd:directory,encoding:'utf8'});
      assert.equal(result.status,0,file+'\n'+result.stdout+result.stderr);
    }
  };
  const words=file=>[...String(spawnSync(pdftotext,['-bbox',file.replace(/\.tex$/,'.pdf'),'-'],
    {cwd:directory,encoding:'utf8',maxBuffer:1<<24}).stdout)
    .matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(([,xMin,yMin,xMax,yMax,text])=>({xMin:+xMin,yMin:+yMin,xMax:+xMax,yMax:+yMax,text}));
  try{
    writeFileSync(join(directory,'s7-layer.tex'),step7LayerSource);
    compile('s7-layer.tex');
    const layerWords=words('s7-layer.tex');
    const added=layerWords.find(word=>word.text==='Added');
    const text=layerWords.find(word=>word.text==='Text');
    assert.ok(added&&added.yMin<120&&added.xMin<250,'added layer left head');
    assert.ok(text&&text.yMin<120&&text.xMin>400,'main layer right head');
    writeFileSync(join(directory,'s7-layer2.tex'),
      step7LayerSource.replace('Body text only.','Edited body only.'));
    compile('s7-layer2.tex');
    const edited=words('s7-layer2.tex');
    assert.ok(edited.some(word=>word.text==='Edited'),'edited body');
    assert.ok(edited.find(word=>word.text==='Text'&&word.xMin>400),'layer survives');
    writeFileSync(join(directory,'s7-note.tex'),step7NoteSource);
    compile('s7-note.tex');
    const note=words('s7-note.tex').find(word=>word.text==='Margin');
    assert.ok(note&&note.xMin>450&&note.yMin<130,'note column right margin');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 8 KOMA helper packages: the title feature only exists when activated,
// scrlfile hooks stay authored source and run only inside TeX, scrhack changes
// no KOMA+listings warning, and title/body edits round-trip in all three
// scripts.
const step8Title=(host,options)=>'\\documentclass{'+host+'}\n'+
  '\\usepackage'+(options?'['+options+']':'')+'{scrextend}\n'+
  '\\title{Title}\n\\author{Lineae}\n\\date{2024}\n'+
  '\\begin{document}\n\\maketitle\nBody.\n\\end{document}\n';

test('step 8 scrextend title pages follow the feature only',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const pages=name=>{
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
    const pdf=spawnSync(pdftotext,['-layout',name+'.pdf','-'],
      {cwd:directory,encoding:'utf8',maxBuffer:1<<24});
    return String(pdf.stdout).split('\f').filter(page=>page.trim()).length;
  };
  try{
    // P996: no feature, the article title stays on the first page.
    writeFileSync(join(directory,'plain.tex'),step8Title('article',''));
    // P569: feature plus the titlepage key moves the title to its own page.
    writeFileSync(join(directory,'page.tex'),step8Title('article','extendedfeature=title,titlepage'));
    // A book host keeps its native title page with the feature alone.
    writeFileSync(join(directory,'book.tex'),step8Title('book','extendedfeature=title'));
    assert.equal(pages('plain'),1);
    assert.equal(pages('page'),2);
    assert.equal(pages('book'),2);
    for(const [name,expected] of [['plain.tex',false],['page.tex',true],['book.tex',true]]){
      const source=readFileSync(join(directory,name),'utf8');
      const parsed=parseDocument(source);
      assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,name+' round-trip');
      assert.equal(typesetProfile(step7Preamble(source)).titlepageEnabled,expected,name+' model');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

const step8Scrlfile=String.raw`\documentclass{article}
\usepackage{scrlfile}
\BeforePackage{fancyhdr}{\typeout{LINEAE-HOOK-RAN}}
\usepackage{fancyhdr}
\pagestyle{fancy}
\title{Hook}
\begin{document}
Body text.
\end{document}
`;

test('step 8 scrlfile hooks stay source and only run in the real compile',
  {skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    const parsed=parseDocument(step8Scrlfile);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,step8Scrlfile,'round-trip');
    const preamble=step7Preamble(step8Scrlfile);
    assert.equal(packageDeclarations(preamble).find(item=>item.name==='scrlfile')?.name,'scrlfile');
    // The editor never executes the hook, so the declaration stays verbatim
    // and nothing pretends fancyhdr arrived through it.
    assert.match(preamble,/\\BeforePackage\{fancyhdr\}\{\\typeout\{LINEAE-HOOK-RAN\}\}/);
    writeFileSync(join(directory,'hook.tex'),step8Scrlfile);
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','hook.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(readFileSync(join(directory,'hook.log'),'utf8'),/LINEAE-HOOK-RAN/,'hook ran');
    // A body edit leaves every preamble byte alone.
    const edited=step8Scrlfile.replace('Body text.','Edited body.');
    assert.equal(step7Preamble(edited),preamble,'preamble unchanged');
    assert.ok(parseDocument(edited).blocks.join('').includes('Edited body.'));
  }finally{rmSync(directory,{recursive:true,force:true});}
});

const step8Hack=hack=>'\\documentclass{scrartcl}\n'+(hack?'\\usepackage{scrhack}\n':'')+
  '\\usepackage{listings}\n\\begin{document}\n\\begin{lstlisting}[language=TeX]\n'+
  'xelatex main.tex\n\\end{lstlisting}\nText.\n\\end{document}\n';

test('step 8 scrhack leaves KOMA+listings logs unchanged',
  {skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const warnings=name=>{
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
    return readFileSync(join(directory,name+'.log'),'utf8').split(/\r?\n/)
      .filter(line=>/warning/i.test(line));
  };
  try{
    writeFileSync(join(directory,'with.tex'),step8Hack(true));
    writeFileSync(join(directory,'without.tex'),step8Hack(false));
    assert.deepEqual(warnings('with'),warnings('without'),'log warnings');
    const source=step8Hack(true);
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,'round-trip');
    assert.equal(packageDeclarations(step7Preamble(source))
      .find(item=>item.name==='scrhack')?.optionsRaw??null,null);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

const step8Edit=(title,body)=>String.raw`\documentclass{article}
\usepackage[extendedfeature=title,titlepage]{scrextend}
\usepackage{scrlfile}
\usepackage{scrtime}
\usepackage[UTF8,fontset=fandol]{ctex}
\title{`+title+String.raw`}
\author{Lineae}
\date{\thistime}
\begin{document}
\maketitle
`+body+String.raw`
\end{document}
`;

test('step 8 title and body edits round-trip in Chinese, English and mixed text',
  {skip:!haveXeLaTeX()},()=>{
  const variants=[
    ['中文标题 测试','正文中文。\n\n第二段。'],
    ['English Title','English body text.\n\nSecond paragraph.'],
    ['混排 Mixed Title','中文与 English 混排。\n\nSecond paragraph 第二段。'],
  ];
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const packageLines=source=>source.split(/\r?\n/)
    .filter(line=>line.startsWith('\\documentclass')||line.startsWith('\\usepackage'));
  try{
    for(const [title,body] of variants){
      const source=step8Edit(title,body);
      const parsed=parseDocument(source);
      assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,title+' round-trip');
      const edited=step8Edit(title+' E',body+'\n\nEdited line.');
      assert.deepEqual(packageLines(edited),packageLines(source),title+' package lines');
      const reparsed=parseDocument(edited);
      assert.equal(reparsed.start+reparsed.blocks.join('')+reparsed.end,edited,title+' edited round-trip');
      assert.ok(reparsed.start.includes(title+' E'),title+' title edit kept');
      assert.ok(reparsed.blocks.join('').includes('Edited line.'),title+' body edit kept');
    }
    writeFileSync(join(directory,'mixed.tex'),
      step8Edit('混排 Mixed Title','中文与 English 混排。\n\nSecond paragraph 第二段。'));
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','mixed.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.doesNotMatch(readFileSync(join(directory,'mixed.log'),'utf8'),/Undefined control sequence/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 9 memoir: the class owns \book, the matter commands, the article
// branch, the appendices environments, the stock/trim distinction and the
// extended size set. The model table pins the shared profile; the compile
// tests pin the measured TOC files, sheets and labels.
const step9Rows=[
  // file, classOptionsRaw, memoir flag, paper, class size, columns, openRight
  ['memoir-valid.tex','',false,'letter',10,1,true],
  ['memoir-9pt.tex','9pt',false,'letter',9,1,true],
  ['memoir-10pt.tex','10pt',false,'letter',10,1,true],
  ['memoir-12pt.tex','12pt',false,'letter',12,1,true],
  ['memoir-twocolumn.tex','twocolumn',false,'letter',10,2,true],
  ['memoir-matter.tex',null,false,'letter',10,1,true],
  ['memoir-openany.tex','openany',false,'letter',10,1,false],
  ['memoir-star.tex',null,false,'letter',10,1,true],
  ['memoir-book.tex',null,false,'letter',10,1,true],
  ['memoir-article.tex','article','article','letter',10,1,true],
  ['memoir-appendix.tex',null,false,'letter',10,1,true],
  ['memoir-trims.tex','showtrims','showtrims','letter',10,1,true],
  ['memoir-trims-a6.tex','showtrims,a6paper,9pt,english','showtrims','a6',9,1,true],
  ['memoir-extra.tex','10pt,letterpaper,extrafontsizes','extrafontsizes','letter',10,1,true],
  ['memoir-extra-order.tex','letterpaper,10pt,extrafontsizes','extrafontsizes','letter',10,1,true],
];
const step9Memoir=flag=>({article:flag==='article',showtrims:flag==='showtrims',
  extrafontsizes:flag==='extrafontsizes'});
// The edit tests and the office wrappers build a doc from imported nodes; walk
// the same parent links the editor schema provides.
function step9Wrap(node,parent=null){
  const wrapped={type:{name:node.type},attrs:node.attrs??{},content:[],parent,textContent:''};
  wrapped.content=(node.content??[]).map(child=>step9Wrap(child,wrapped));
  wrapped.textContent=node.textContent??node.text??(node.content??[])
    .map(child=>child.type==='text'?child.text??'':step9WrapText(child)).join('');
  return wrapped;
}
function step9WrapText(node){
  return (node.content??[]).map(child=>child.type==='text'?child.text??'':step9WrapText(child)).join('');
}
function step9Doc(nodes,preamble){
  const roots=nodes.map(node=>step9Wrap(node));
  return {attrs:{layoutPreamble:preamble},descendants(visit){
    let position=0;
    const walk=(node,parent)=>{const current=++position;visit(node,current,parent);
      for(const child of node.content??[])walk(child,node);};
    for(const root of roots)walk(root,undefined);
  }};
}
const step9Import=source=>{
  const parsed=parseDocument(source);
  const documentClass=classDeclaration(parsed.start).rawClassName?.toLowerCase()??null;
  const environmentDefinitions=loadEnvironmentDefinitions(parsed.start);
  const nodes=parsed.blocks.flatMap(block=>importBlocks(block,{
    engine:'xelatex',environmentDefinitions,documentClass}));
  return {parsed,nodes,doc:step9Doc(nodes,parsed.start)};
};
const pdfinfo=popplerBinary('pdfinfo');
const havePdfinfo=()=>{try{execFileSync(pdfinfo,['-v'],{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};

test('step 9 memoir class options reach the shared profile and the certified sheet',()=>{
  for(const [file,optionsRaw,flag,paper,size,columns,openRight] of step9Rows){
    const source=readFileSync(fixture(file),'utf8');
    const declaration=classDeclaration(source);
    assert.equal(declaration.classOptionsRaw,optionsRaw,file+' options');
    // memoir has no language key: english stays a literal global option
    // (LaTeX reports it unused) while the model language is English by default.
    assert.deepEqual(declaration.unsupportedClassOptions,
      file==='memoir-trims-a6.tex'?['english']:[],file+' diagnosed');
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,file+' round-trip');
    const profile=counterProfile(source,'xelatex');
    assert.deepEqual(profile.memoir,step9Memoir(flag),file+' memoir flags');
    assert.equal(profile.formats.book,'\\Roman{book}',file+' book format');
    // The article option drops the chapter prefix from every float counter.
    assert.deepEqual(profile.resets,flag==='article'
      ?{equation:null,figure:null,table:null}
      :{equation:'chapter',figure:'chapter',table:'chapter'},file+' resets');
    assert.equal(profile.openRight,openRight,file+' openRight');
    assert.equal(profile.twoside,true,file+' twoside');
    assert.equal(profile.secnumdepth,1,file+' secnumdepth');
    assert.equal(profile.maxsecnumdepth,1,file+' maxsecnumdepth');
    assert.equal(readGlobalColumns(source,'xelatex'),columns,file+' columns');
    const typeset=typesetProfile(source);
    assert.equal(typeset.classSize,size,file+' class size');
    assert.equal(typeset.classSizeAuthoritative,true,file+' authoritative');
    assert.equal(typeset.pageLayout.paper,paper,file+' paper');
    assert.equal(typeset.pageLayout.twocolumn,columns===2,file+' two columns');
    // memoir certifies its own stock page; the display layout keeps those
    // registers and no geometry provider appears.
    const registers=memoirRegisters(source);
    assert.ok(registers&&!registers.diagnostics.length,file+' registers');
    assert.ok(Math.abs(registers.paperWidth/65536-typeset.pageLayout.paperWidth)<1e-9,file+' width');
    assert.ok(Math.abs(registers.paperHeight/65536-typeset.pageLayout.paperHeight)<1e-9,file+' height');
    assert.equal(typeset.geometry??null,null,file+' no geometry');
  }
  // The memman fragments stay diagnosed instead of becoming options.
  assert.deepEqual(fragmentClassOptions('\\documentclass[twocolumn...]{memoir}'),
    [{option:'twocolumn...',reason:'Document fragment, not a compilable document.'}]);
});

test('step 9 memoir matter, \\book, article and appendices match the class numbering model',()=>{
  const model=file=>step9Import(readFileSync(fixture(file),'utf8'));
  const matterStarts=nodes=>nodes.filter(node=>node.type==='matterStart')
    .map(node=>[node.attrs.matter,Boolean(node.attrs.starred)]);
  const outlineOf=file=>headingOutline(model(file).doc);
  const tocOf=file=>buildTocModel(model(file).doc).entries;

  // Unstarred matter: chapter numbers leave the front/back matter but the
  // headings still carry their TOC lines (memoir.cls:2818-2831).
  const matter=model('memoir-matter.tex');
  assert.deepEqual(matterStarts(matter.nodes),[['front',false],['main',false],['back',false]]);
  const matterItems=headingOutline(matter.doc);
  assert.deepEqual(matterItems.map(item=>[item.command,item.number,item.matter,item.toc]),
    [['chapter','','front',true],['chapter','1','main',true],
     ['section','1.1','main',true],['chapter','','back',true]]);
  assert.deepEqual(matterItems.map(item=>item.chapterLabel),
    [null,'Chapter 1',null,null]);
  const matterToc=tocOf('memoir-matter.tex');
  assert.deepEqual(matterToc.map(entry=>[entry.tocText,entry.number??'']),
    [['Contents',''],['Preface',''],['First','1'],['One','1.1'],['Notes','']]);
  const numbers=documentNumbers(matter.doc);
  assert.deepEqual([...numbers.objects.values()].map(object=>[object.kind,object.number]),
    [['figure','1.1'],['table','1.1']]);
  assert.equal(numbers.labels.find(label=>label.key==='fig:a')?.number,'1.1');
  assert.equal(numbers.labels.find(label=>label.key==='tab:a')?.number,'1.1');

  // Starred matter keeps the heading counters at secnumdepth -10 and does not
  // restart the page numbering; \mainmatter* restores the depths only.
  const star=model('memoir-star.tex');
  assert.deepEqual(matterStarts(star.nodes),[['front',true],['main',true],['back',false]]);
  assert.deepEqual(headingOutline(star.doc).map(item=>[item.number,item.matter]),
    [['','front'],['1','main'],['1.1','main'],['2','main'],['','back']]);

  // \book stays outside the chapter hierarchy; part/book/chapter keep their
  // Roman/arabic formats and the TOC entry types.
  const bookItems=outlineOf('memoir-book.tex');
  assert.deepEqual(bookItems.map(item=>[item.command,item.number,item.displayLabel]),
    [['part','I','Part I'],['book','I','Book I'],
     ['chapter','1','Chapter 1'],['section','1.1','1.1']]);
  assert.equal(bookItems[1].chapterLabel,'Book I');
  assert.deepEqual(tocOf('memoir-book.tex').map(entry=>entry.tocText),
    ['Contents','Part One','Book One','First','One']);

  // The article option inlines the chapter head and drops the float prefix.
  const articleItems=outlineOf('memoir-article.tex');
  assert.deepEqual(articleItems.map(item=>[item.number,item.chapterLabel]),
    [['',null],['1',null],['1.1',null],['2',null]]);

  // \appendix is permanent; appendices resets and restores the chapter
  // counter; subappendices only relabel the section format.
  const appendixItems=outlineOf('memoir-appendix.tex');
  assert.deepEqual(appendixItems.map(item=>item.number),
    ['A','A.1','B','A','A.1','A.A','A.B','B','C']);
  assert.deepEqual(appendixItems.map(item=>item.appendixEnvironment),
    [false,false,false,true,true,true,true,true,false]);
  assert.ok(appendixItems.every(item=>item.appendix));
  assert.equal(appendixItems[0].label,'app:alpha');
  assert.deepEqual(tocOf('memoir-appendix.tex').map(entry=>entry.number??''),
    ['','A','A.1','B','A','A.1','A.A','A.B','B','C']);
});

const step9Compile=(directory,name,passes=1)=>{
  for(let pass=0;pass<passes;pass++){
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,name+'\n'+result.stdout+result.stderr);
  }
};
const step9Pages=(directory,name)=>{
  const pdf=spawnSync(pdftotext,[name+'.pdf','-'],{cwd:directory,encoding:'utf8',maxBuffer:1<<24});
  return String(pdf.stdout).split('\f').filter(page=>page.trim())
    .map(page=>page.replace(/\s+/g,' ').trim());
};
const step9Toc=(directory,name)=>readFileSync(join(directory,name+'.toc'),'utf8').replace(/\r/g,'');
const step9MediaBox=(directory,name)=>{
  const info=spawnSync(pdfinfo,['-box',name+'.pdf'],{cwd:directory,encoding:'utf8'});
  const box=/^MediaBox:\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/m.exec(info.stdout);
  return box&&box.slice(1).map(Number);
};

test('step 9 memoir sheets, TOC files and labels reproduce under real XeLaTeX',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const twoPass=['memoir-matter','memoir-openany','memoir-book','memoir-appendix'];
  const onePass=['memoir-star','memoir-article','memoir-trims','memoir-trims-a6',
    'memoir-extra','memoir-extra-order','memoir-9pt','memoir-12pt'];
  try{
    for(const name of [...twoPass,...onePass])copyFileSync(fixture(name+'.tex'),join(directory,name+'.tex'));
    for(const name of twoPass)step9Compile(directory,name,2);
    for(const name of onePass)step9Compile(directory,name);

    // Front/roman and main/arabic numbering with the unnumbered front and back
    // TOC lines the class writes, and floats prefixed by the chapter.
    assert.equal(step9Toc(directory,'memoir-matter'),String.raw`\contentsline {chapter}{Contents}{i}{}%
\contentsline {chapter}{Preface}{iii}{}%
\contentsline {chapter}{\chapternumberline {1}First}{1}{}%
\contentsline {section}{\numberline {1.1}One}{1}{}%
\contentsline {chapter}{Notes}{3}{}%
`);
    const matterPages=step9Pages(directory,'memoir-matter');
    assert.equal(matterPages.length,4);
    assert.match(matterPages[0],/Preface iii/);
    assert.match(matterPages[0],/Notes 3/);
    assert.equal(matterPages[1],'Preface Preface text. iii');
    assert.match(matterPages[2],/Figure 1\.1: Fig A/);
    assert.match(matterPages[2],/Table 1\.1: Tab A/);
    assert.match(matterPages[2],/ 1$/);
    assert.equal(matterPages[3],'Notes Notes text. 3');

    // openany lets the same chapters fall on the next sheet instead of the
    // next recto: the front chapter moves from iii to ii and the back matter
    // from 3 to 2.
    assert.equal(step9Toc(directory,'memoir-openany'),String.raw`\contentsline {chapter}{Contents}{i}{}%
\contentsline {chapter}{Preface}{ii}{}%
\contentsline {chapter}{\chapternumberline {1}First}{1}{}%
\contentsline {section}{\numberline {1.1}One}{1}{}%
\contentsline {chapter}{Notes}{2}{}%
`);
    const openanyPages=step9Pages(directory,'memoir-openany');
    assert.equal(openanyPages.length,4);
    assert.equal(openanyPages[1],'Preface Preface text. ii');
    assert.equal(openanyPages[3],'Notes Notes text. 2');

    // Starred matter never switches to roman or back to arabic, and the
    // chapter numbering still starts at 1 after \mainmatter*.
    const starPages=step9Pages(directory,'memoir-star');
    assert.deepEqual(starPages.map(page=>page.match(/(\d+)$/)?.[1]),['1','3','5','7']);
    assert.match(starPages[1],/^Chapter 1 One 1\.1 S Text one\./);
    assert.match(starPages[3],/^End End text\./);

    // \book owns a numberless sheet; the TOC keeps the \booknumberline entry.
    assert.equal(step9Toc(directory,'memoir-book'),String.raw`\contentsline {chapter}{Contents}{1}{}%
\contentsline {part}{\partnumberline {I}Part One}{3}{}%
\contentsline {book}{\booknumberline {I}Book One}{5}{}%
\contentsline {chapter}{\chapternumberline {1}First}{7}{}%
\contentsline {section}{\numberline {1.1}One}{7}{}%
`);
    const bookPages=step9Pages(directory,'memoir-book');
    assert.equal(bookPages[1],'Part I Part One 3');
    assert.equal(bookPages[2],'Book I Book One');
    assert.equal(bookPages[3],'Chapter 1 First 1.1 One Text. 7');

    // The article branch inlines the chapter head and numbers floats globally.
    const articlePages=step9Pages(directory,'memoir-article');
    assert.equal(articlePages.length,2);
    assert.equal(articlePages[0],'Intro Intro text. i');
    assert.match(articlePages[1],/^1 One 1\.1 One-One Text\./);
    assert.match(articlePages[1],/Figure 1: Fig A/);
    assert.match(articlePages[1],/ 1$/);

    // Appendix entries in the TOC, the appendices scope reset, the
    // subappendices labels and the restored counter after the environment.
    assert.equal(step9Toc(directory,'memoir-appendix'),String.raw`\contentsline {chapter}{Contents}{1}{}%
\contentsline {appendix}{\chapternumberline {A}Alpha}{3}{}%
\contentsline {section}{\numberline {A.1}Sec A}{3}{}%
\contentsline {appendix}{\chapternumberline {B}Beta}{5}{}%
\contentsline {appendix}{\chapternumberline {A}Gamma}{7}{}%
\contentsline {section}{\numberline {A.1}Sub G}{7}{}%
\contentsline {section}{\numberline {A.A}SubA}{7}{}%
\contentsline {section}{\numberline {A.B}SubB}{7}{}%
\contentsline {appendix}{\chapternumberline {B}Delta}{9}{}%
\contentsline {appendix}{\chapternumberline {C}Epsilon}{11}{}%
`);
    const appendixPages=step9Pages(directory,'memoir-appendix');
    assert.deepEqual(appendixPages.slice(1),[
      'Appendix A Alpha A.1 Sec A 3',
      'Appendix B Beta 5',
      'Appendix A Gamma A.1 Sub G A.A SubA A.B SubB 7',
      'Appendix B Delta 9',
      'Appendix C Epsilon 11',
    ]);
    assert.match(readFileSync(join(directory,'memoir-appendix.aux'),'utf8'),
      /\\newlabel\{app:alpha\}\{\{A\}\{3\}/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 9 memoir showtrims keeps the stock MediaBox',
  {skip:!haveXeLaTeX()||!havePdftotext()||!havePdfinfo()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const without=source=>source
    .replace('\\documentclass[showtrims]{memoir}','\\documentclass{memoir}')
    .replace('\\documentclass[showtrims,a6paper,9pt,english]{memoir}',
      '\\documentclass[a6paper,9pt,english]{memoir}');
  try{
    copyFileSync(fixture('memoir-trims.tex'),join(directory,'memoir-trims.tex'));
    copyFileSync(fixture('memoir-trims-a6.tex'),join(directory,'memoir-trims-a6.tex'));
    writeFileSync(join(directory,'memoir-trims-off.tex'),
      without(readFileSync(fixture('memoir-trims.tex'),'utf8')));
    writeFileSync(join(directory,'memoir-trims-off-a6.tex'),
      without(readFileSync(fixture('memoir-trims-a6.tex'),'utf8')));
    for(const name of ['memoir-trims','memoir-trims-a6','memoir-trims-off','memoir-trims-off-a6'])
      step9Compile(directory,name);
    // MediaBox stays the stock sheet with and without <-> marks; the marks are
    // drawing inside the same page, not a changed trimmed text page.
    assert.deepEqual(step9MediaBox(directory,'memoir-trims'),[0,0,612,792]);
    assert.deepEqual(step9MediaBox(directory,'memoir-trims-off'),[0,0,612,792]);
    assert.deepEqual(step9MediaBox(directory,'memoir-trims-a6'),[0,0,297.64,419.53]);
    assert.deepEqual(step9MediaBox(directory,'memoir-trims-off-a6'),[0,0,297.64,419.53]);
    // The model sheet follows the stock box in bp, not the trimmed text block.
    const profile=typesetProfile(readFileSync(fixture('memoir-trims-a6.tex'),'utf8'));
    const bp=value=>value*72/72.27;
    assert.ok(Math.abs(bp(profile.pageLayout.paperWidth)-297.64)<.05,'model width');
    assert.ok(Math.abs(bp(profile.pageLayout.paperHeight)-419.53)<.05,'model height');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 9 memoir extrafontsizes admits the extended sizes without moving the body',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const body='{\\fontsize{30}{36}\\selectfont Big text.}';
  const source=options=>'\\documentclass['+options+']{memoir}\n\\begin{document}\n'+
    body+'\n\\end{document}\n';
  try{
    // 20pt is outside the default size set; extrafontsizes admits it.
    writeFileSync(join(directory,'big20.tex'),source('20pt'));
    writeFileSync(join(directory,'big20extra.tex'),source('20pt,extrafontsizes'));
    writeFileSync(join(directory,'bigplain.tex'),source('10pt,letterpaper'));
    copyFileSync(fixture('memoir-extra.tex'),join(directory,'memoir-extra.tex'));
    copyFileSync(fixture('memoir-extra-order.tex'),join(directory,'memoir-extra-order.tex'));
    const fails=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','big20.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.notEqual(fails.status,0,'20pt needs the option');
    assert.match(fails.stdout+fails.stderr,/extrafontsizes' option is required/);
    for(const name of ['big20extra','bigplain','memoir-extra','memoir-extra-order'])
      step9Compile(directory,name);
    // The option changes the available class sizes, not the body size: the
    // same 30pt line prints in every variant, and the two option orders keep
    // the same output.
    const text=name=>step9Pages(directory,name).join(' ');
    assert.equal(text('bigplain'),text('memoir-extra'));
    assert.equal(text('memoir-extra'),text('memoir-extra-order'));
    assert.equal(text('big20extra'),text('bigplain'));
    for(const name of ['memoir-extra','memoir-extra-order'])
      assert.equal(counterProfile(readFileSync(fixture(name+'.tex'),'utf8')).memoir.extrafontsizes,true,name);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 9 memoir TOC is stable across recompiles',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('memoir-matter.tex'),join(directory,'memoir-matter.tex'));
    step9Compile(directory,'memoir-matter',2);
    const toc=step9Toc(directory,'memoir-matter');
    const pages=step9Pages(directory,'memoir-matter').join('\n');
    step9Compile(directory,'memoir-matter');
    assert.equal(step9Toc(directory,'memoir-matter'),toc,'third pass TOC');
    assert.equal(step9Pages(directory,'memoir-matter').join('\n'),pages,'third pass pages');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

const step9Edit=(title,body)=>String.raw`\documentclass{memoir}
\usepackage[UTF8,fontset=fandol]{ctex}
\begin{document}
\chapter{`+title+String.raw`}
`+body+String.raw`
\end{document}
`;

test('step 9 memoir title and body edits round-trip in Chinese, English and mixed text',
  {skip:!haveXeLaTeX()},()=>{
  const variants=[
    ['中文标题 测试','正文中文，公式 $E=mc^2$。\n\n第二段。'],
    ['English Title','English body text with $E=mc^2$.\n\nSecond paragraph.'],
    ['混排 Mixed Title','中文与 English 混排。\n\nSecond paragraph 第二段。'],
  ];
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [title,body] of variants){
      const source=step9Edit(title,body);
      const parsed=parseDocument(source);
      assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,title+' round-trip');
      const edited=step9Edit(title+' E',body+'\n\nEdited line.');
      const reparsed=parseDocument(edited);
      assert.equal(reparsed.start+reparsed.blocks.join('')+reparsed.end,edited,title+' edited round-trip');
      assert.ok(reparsed.blocks.join('').includes(title+' E'),title+' title edit kept');
      assert.ok(reparsed.blocks.join('').includes('Edited line.'),title+' body edit kept');
    }
    writeFileSync(join(directory,'mixed.tex'),
      step9Edit('混排 Mixed Title','中文与 English 混排，$E=mc^2$。\n\nSecond paragraph 第二段。'));
    const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error','mixed.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.doesNotMatch(readFileSync(join(directory,'mixed.log'),'utf8'),/Undefined control sequence/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 10 scrlttr2: the class is a letter, not a sectioned article. The five
// breakdown rows pin the letter profile, the typearea page the class shares
// with scrartcl 12pt, and the fold/field furniture measured on XeLaTeX 2026.
const step10Rows=[
  // file, letter flags, unsupported class options
  ['letter-valid.tex',{lco:[],visualize:false,version:null},[]],
  ['letter-version.tex',{lco:[],visualize:false,version:'last'},[]],
  ['letter-visualize.tex',{lco:['visualize'],visualize:true,version:null},[]],
  ['letter-komaold.tex',{lco:['KOMAold'],visualize:false,version:null},[]],
  ['letter-komaold-sections.tex',{lco:['KOMAold'],visualize:false,version:null},['sections']],
];
// Measured scrlttr2 12pt A4 registers; identical to scrartcl 12pt because both
// classes hand the page to the same typearea defaults.
const step10Registers={textWidth:29368710,textHeight:41648128,oddsidemargin:158499,
  topmargin:-2734451,headHeight:1187840,headSep:1425408,footSkip:3325952};

test('step 10 scrlttr2 is a letter profile with the measured typearea page',()=>{
  for(const [file,letter,unsupported] of step10Rows){
    const source=readFileSync(fixture(file),'utf8');
    assert.deepEqual(classDeclaration(source).unsupportedClassOptions,unsupported,file+' options');
    const counters=counterProfile(source);
    assert.deepEqual(counters.letter,letter,file+' letter flags');
    // The letter class defines no \section, so no KOMA heading or chapter
    // profile may leak into the block model from scrartcl/scrreprt.
    assert.equal(counters.chapters,false,file+' no chapters');
    assert.equal(counters.koma,undefined,file+' no koma text keys');
    const typeset=typesetProfile(source);
    assert.equal(typeset.classSize,12,file+' default size');
    assert.equal(typeset.classSizeAuthoritative,true,file+' authoritative');
    assert.equal(typeset.headingParameters,null,file+' no headings');
    assert.equal(typeset.titlepageEnabled,false,file+' no titlepage');
    assert.equal(typeset.pageStyle,'plain',file+' page style');
    assert.equal(typeset.paragraphContext.frame,'class',file+' frame');
    assert.equal(typeset.paragraphContext.lineWidth,'446.4567pt',file+' line width');
    assert.equal(typeset.paragraphContext.parIndent,'11.9552pt',file+' indent');
    assert.equal(typeset.paragraphContext.baselineSkip,'14.4458pt',file+' baseline');
    const registers=typeareaRegisters(source);
    assert.ok(registers&&!registers.diagnostics.length,file+' registers');
    for(const [key,value] of Object.entries(step10Registers))
      assert.equal(registers[key],value,file+' '+key);
    assert.equal(typeset.pageLayout.paper,'a4',file+' paper');
    assert.equal(Math.round(typeset.pageLayout.textWidth*65536),registers.textWidth,file+' width');
    assert.equal(Math.round(typeset.pageLayout.textHeight*65536),registers.textHeight,file+' height');
    assert.equal(Math.round(typeset.pageLayout.leftMargin*65536),registers.left,file+' left');
    assert.equal(Math.round(typeset.pageLayout.topMargin*65536),registers.top,file+' top');
  }
});

const step10Letter=(lco,body)=>String.raw`\documentclass[`+lco+String.raw`]{scrlttr2}
\setkomavar{fromname}{Jane Doe}
\setkomavar{fromaddress}{Example Street 2\\54321 Exampletown}
\setkomavar{subject}{A letter subject}
\date{December 12, 2026}
\begin{document}
\begin{letter}{Kevin Mustermann\\Musterstra\ss e 1\\12345 Musterstadt}
\opening{Dear Kevin,}
`+body+String.raw`
\closing{Kind regards}
\end{letter}
\end{document}
`;

test('step 10 letter body edits keep the variables, recipient and LCO bytes',()=>{
  const variants=[
    ['中文正文','第一段中文，公式 $E=mc^2$。\n\n第二段中文需要编辑。\n\n第三段中文收尾。'],
    ['English body','First English paragraph.\n\nSecond English paragraph.\n\nThird English paragraph.'],
    ['混排 body','第一段中文 mixed English.\n\nSecond paragraph 第二段混排。\n\n第三段 third paragraph.'],
  ];
  for(const [name,body] of variants){
    const source=step10Letter('version=last,KOMAold',body);
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,name+' round-trip');
    const {nodes}=step9Import(source);
    assert.equal(nodes.length,1,name+' one block');
    const letter=nodes[0];
    assert.equal(letter.attrs.latexEnvironment,'letter',name+' env');
    // Opening and closing paragraphs are Raw; only the blank-line isolated
    // prose between them is editable, never the letter's transaction fields.
    const parts=letter.attrs.environmentSource.parts;
    assert.deepEqual(parts.map(part=>part.protected),[true,false,true],name+' parts');
    assert.equal(serializeTextEnvironment(letter,serialize),parsed.blocks[0],name+' unchanged');
    const part=parts[1],original=letter.attrs.environmentSource.source.slice(part.from,part.to);
    letter.content[part.index].content[0].text+=' Edited.';
    const edited=serializeTextEnvironment(letter,serialize);
    assert.equal(edited,parsed.blocks[0].replace(original,original+' Edited.'),name+' splice');
    const document=parsed.start+edited+parsed.end;
    for(const kept of [String.raw`[version=last,KOMAold]`,String.raw`\setkomavar{fromname}{Jane Doe}`,
      String.raw`\setkomavar{fromaddress}{Example Street 2\\54321 Exampletown}`,
      String.raw`Kevin Mustermann\\Musterstra\ss e 1`,String.raw`\opening{Dear Kevin,}`,
      String.raw`\closing{Kind regards}`])
      assert.ok(document.includes(kept),name+' keeps '+kept);
    // A changed protected part refuses the splice; the export keeps the saved
    // bytes instead of rebuilding the letter from the edited tree.
    const fresh=step9Import(source).nodes[0];
    fresh.content[fresh.attrs.environmentSource.parts[0].index].attrs.source=String.raw`\opening{Changed,}`;
    assert.equal(serializeTextEnvironment(fresh,serialize),null,name+' refuses');
    assert.equal(serialize(fresh),parsed.blocks[0],name+' saved source');
  }
});

test('step 10 five scrlttr2 fixtures compile to the measured letter sheet',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [file] of step10Rows)copyFileSync(fixture(file),join(directory,file));
    for(const [file] of step10Rows)step9Compile(directory,file.replace(/\.tex$/,''));
    for(const [file] of step10Rows){
      const name=file.replace(/\.tex$/,'');
      const page=step9Pages(directory,name).join(' ');
      // Xpdf pdftotext writes Latin-1, so the sharp s is compared on the
      // PyMuPDF side; the ASCII address lines are enough here.
      for(const expected of ['Jane Doe','Example Street 2','54321 Exampletown','Kevin Mustermann',
        '12345 Musterstadt','December 12, 2026','A letter subject',
        'Dear Kevin,','This is the letter body. Bold text.','Second body paragraph in English.',
        'Kind regards'])
        assert.ok(page.includes(expected),file+' shows '+expected);
      // Page one is the letter head: \pagemark belongs to continuation pages.
      const raw=spawnSync(pdftotext,[name+'.pdf','-'],{cwd:directory,encoding:'utf8',maxBuffer:1<<24}).stdout;
      assert.ok(!raw.split(/\f/)[0].split(/\r?\n/).includes('1'),file+' no page number');
    }
    // DIN keeps the joined backaddress line above the rule; KOMAold suppresses
    // it and moves the fold marks to its own positions.
    assert.ok(step9Pages(directory,'letter-valid').join(' ')
      .includes('Jane Doe, Example Street 2, 54321 Exampletown'),'DIN backaddress line');
    assert.ok(!step9Pages(directory,'letter-komaold').join(' ')
      .includes('Jane Doe, Example Street 2, 54321 Exampletown'),'KOMAold backaddress off');
    const log=file=>readFileSync(join(directory,file.replace(/\.tex$/,'.log')),'utf8');
    assert.match(log('letter-visualize.tex'),/loading of LCO via class option `visualize'/);
    for(const file of ['letter-komaold.tex','letter-komaold-sections.tex'])
      assert.match(log(file),/loading of LCO via class option `KOMAold'/);
    for(const file of ['letter-valid.tex','letter-version.tex','letter-visualize.tex','letter-komaold.tex'])
      assert.doesNotMatch(log(file),/Unused global option\(s\)/,file+' all options used');
    // `sections` is not a scrlttr2 key: LaTeX reports it unused and it must not
    // become a scrartcl-style section definition.
    assert.match(log('letter-komaold-sections.tex'),/Unused global option\(s\):[\s\S]*?\[sections\]/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 10 scrlttr2 fold marks and visualize frames match the measured PDF',
  {skip:!haveXeLaTeX()||!havePyMuPDF()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [file] of step10Rows)copyFileSync(fixture(file),join(directory,file));
    for(const [file] of step10Rows)step9Compile(directory,file.replace(/\.tex$/,''));
    const probe=join(directory,'probe.py');
    writeFileSync(probe,String.raw`import sys, json
import fitz
sys.stdout.reconfigure(encoding='utf-8')
out = {}
for name in ['letter-valid', 'letter-version', 'letter-visualize', 'letter-komaold', 'letter-komaold-sections']:
    doc = fitz.open(sys.argv[1] + '/' + name + '.pdf')
    page = doc[0]
    rects = [[round(d['rect'].x0, 1), round(d['rect'].y0, 1), round(d['rect'].x1, 1), round(d['rect'].y1, 1)] for d in page.get_drawings()]
    out[name] = {'pages': doc.page_count, 'width': round(page.rect.width, 1), 'height': round(page.rect.height, 1), 'rects': rects, 'text': page.get_text()}
print(json.dumps(out))
`);
    const data=JSON.parse(execFileSync('python',[probe,directory],{encoding:'utf8',maxBuffer:1<<24}));
    const hasRect=(name,rect)=>data[name].rects.some(candidate=>
      candidate.length===4&&candidate.every((value,index)=>Math.abs(value-rect[index])<=.05));
    const hasFold=(name,y)=>data[name].rects.some(([x0,start,x1,end])=>
      Math.abs(start-y)<=.05&&Math.abs(end-y)<=.05&&x0<10&&x1<22);
    for(const name of Object.keys(data)){
      assert.equal(data[name].pages,1,name+' pages');
      assert.equal(data[name].width,595.3,name+' width');
      assert.equal(data[name].height,841.9,name+' height');
      // Unicode text (the sharp s is lost to pdftotext's Latin-1 output).
      assert.ok(data[name].text.includes('Musterstra\u00dfe 1'),name+' address umlaut');
    }
    // DIN: three fold marks plus the backaddress rule.
    for(const name of ['letter-valid','letter-version']){
      assert.equal(data[name].rects.length,4,name+' drawing count');
      for(const y of [297.6,420.9,595.3])assert.ok(hasFold(name,y),name+' fold '+y);
      assert.ok(hasRect(name,[56.7,146.0,232.6,146.0]),name+' backaddress rule');
    }
    // KOMAold: its own tfold/bfold and no backaddress rule.
    for(const name of ['letter-komaold','letter-komaold-sections']){
      assert.equal(data[name].rects.length,3,name+' drawing count');
      for(const y of [293.4,420.9,574.0])assert.ok(hasFold(name,y),name+' fold '+y);
      assert.ok(!hasRect(name,[56.7,146.0,232.6,146.0]),name+' no backaddress rule');
    }
    // visualize draws its field frames around the same letter; they are page
    // aids, never editable body text.
    assert.equal(data['letter-visualize'].rects.length,21,'visualize drawing count');
    for(const rect of [[56.7,22.7,538.6,22.7],[56.7,127.6,297.6,127.6],[56.7,255.1,297.6,255.1],
      [418.1,127.6,538.6,127.6],[418.1,255.1,538.6,255.1],[74.4,279.2,520.9,279.2],[56.7,753.8,538.6,753.8]])
      assert.ok(hasRect('letter-visualize',rect),'visualize frame '+rect);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

// Step 11 book/article variants: artikel3 (ntgclass), mwrep (mwcls), the
// doc-only scrguide manual class, tufte-book/tufte-handout, and the corpus
// `thesis` class that has no available definition. The oracle rows were
// probed on XeLaTeX 2026; provenance hashes pin the class files.
const step11Css=sp=>`${(sp/65536*72/72.27).toFixed(4)}pt`;

test('step 11 class registers reproduce the measured XeLaTeX rows',()=>{
  const IN=4736286;
  for(const [id,source] of Object.entries(step11Fixture.rows)){
    const row=step11Fixture.oracle[id],registers=registersFor(source);
    assert.ok(registers&&!registers.diagnostics.length,id+' registers');
    const [paperWidth,paperHeight]=row.paper.split('/').map(Number);
    assert.equal(registers.paper,row.paperName,id+' paper');
    assert.equal(registers.paperWidth,paperWidth,id+' paper width');
    assert.equal(registers.paperHeight,paperHeight,id+' paper height');
    assert.equal(registers.twoside,!!row.twoside,id+' twoside');
    assert.equal(registers.twocolumn,!!row.twocol,id+' twocolumn');
    for(const [key,value] of Object.entries({textWidth:row.tw,textHeight:row.th,
      oddsidemargin:row.odem,evensidemargin:row.edem,topmargin:row.tm,headHeight:row.hh,
      headSep:row.hs,footSkip:row.fs,marginparwidth:row.mpw,marginparsep:row.mps,columnSep:row.cs}))
      assert.equal(registers[key],value,id+' '+key);
    const left=IN+row.odem,top=IN+row.tm+row.hh+row.hs;
    assert.deepEqual([registers.left,registers.top,registers.right,registers.bottom],
      [left,top,paperWidth-left-row.tw,paperHeight-top-row.th],id+' frame');
  }
  // The corpus KOMA keys on artikel3 are not scrartcl keys: they stay
  // literal, diagnosed, and leave the NTG sheet exactly as the plain class.
  assert.deepEqual(classDeclaration(step11Fixture.rows.D182).unsupportedClassOptions,
    ['parskip=false','DIV=8','headings=normal','pagesize=auto'],'D182 KOMA keys literal');
  assert.deepEqual(registersFor(step11Fixture.rows.D182),registersFor('\\documentclass{artikel3}'),
    'D182 plain NTG sheet');
  // tufte's wide margin is the class's own geometry, never typearea BCOR.
  assert.deepEqual(registersFor(step11Fixture.rows['D289-b5paper']).customSize,
    {width:'176mm',height:'250mm'},'tufte b5 stock');
  assert.deepEqual(registersFor(step11Fixture.rows.D271).customSize,
    {width:'180mm',height:'210mm'},'scrguide manual stock');
});

test('step 11 class profiles follow the measured sizes, indents and headings',()=>{
  for(const [id,source] of Object.entries(step11Fixture.rows)){
    const row=step11Fixture.oracle[id];
    const counters=counterProfile(source),typeset=typesetProfile(source);
    const [secnumdepth,tocdepth]=row.depth.split('/').map(Number);
    assert.equal(counters.secnumdepth,secnumdepth,id+' secnumdepth');
    assert.equal(counters.tocdepth,tocdepth,id+' tocdepth');
    assert.equal(counters.chapters,!id.startsWith('D182')&&!id.startsWith('D290'),id+' chapters');
    assert.equal(typeset.classSizeAuthoritative,true,id+' authoritative');
    assert.equal(typeset.classSize,id.startsWith('D271')||id.startsWith('D272')?11:row.fsize,
      id+' class size');
    assert.equal(typeset.fontSize,`${(row.fsize*72/72.27).toFixed(4)}pt`,id+' font size');
    assert.equal(typeset.lineHeight,step11Css(row.bs),id+' baseline');
    assert.equal(typeset.paragraphIndent,step11Css(row.pi),id+' indent');
    assert.equal(typeset.paragraphContext.frame,'class',id+' frame');
    assert.equal(typeset.pageLayout.paper,row.paperName,id+' page layout paper');
    assert.equal(readGlobalColumns(source,'xelatex'),row.twocol?2:1,id+' columns');
    const column=row.twocol?(row.tw-row.cs)/2:row.tw;
    assert.equal(typeset.paragraphContext.lineWidth,step11Css(column),id+' line width');
  }
  for(const [id,titlepage] of Object.entries(
    {D182:false,D236:true,D271:true,D272:true,D289:true,D290:false}))
    assert.equal(typesetProfile(step11Fixture.rows[id]).titlepageEnabled,titlepage,id+' titlepage');
  const headingOf=(id,command)=>typesetProfile(step11Fixture.rows[id]).headingParameters?.[command];
  // NTG artikel3: \Large part, \large bold section, roman subsubsection.
  assert.deepEqual(headingOf('D182','part'),{size:14.4,baseline:18,series:'bold',before:'4ex',after:'3ex'});
  assert.deepEqual(headingOf('D182','section'),{size:12,baseline:14,series:'bold',before:'24pt',after:'0.12pt'});
  assert.equal(headingOf('D182','subsubsection').family,'rmfamily');
  assert.equal(headingOf('D182','chapter'),undefined);
  // mwrep: LARGE bold chapter 56pt/24pt, centered parts, '.5em' label gaps.
  assert.deepEqual(headingOf('D236','chapter'),{size:17.28,baseline:22,series:'bold',before:'56pt',after:'24pt'});
  assert.equal(headingOf('D236','part').align,'center');
  assert.equal(headingOf('D236','section').labelSep,'.5em');
  // tufte heads are \huge\itshape display blocks; book parts use \Huge.
  const bookChapter=headingOf('D289','chapter');
  for(const [key,value] of Object.entries({size:20.74,baseline:30,series:'normal',before:'50pt',
    after:'40pt',shapeFont:'italic',family:'rmfamily',shape:'display',labelSize:20.74,
    labelBaseline:30,labelGap:0}))
    assert.equal(bookChapter[key],value,'tufte-book chapter '+key);
  assert.equal(headingOf('D289','part').size,24);
  assert.equal(headingOf('D290','part').size,20.74);
  assert.equal(headingOf('D290','chapter'),undefined);
  assert.equal(headingOf('D290','section').shapeFont,'italic');
  // scrguide manual chapter: Large bold with its recorded 6.8pt label gap.
  assert.deepEqual(headingOf('D271','chapter'),{size:14.4,baseline:18,series:'bold',
    before:'38.08pt',after:'18.36pt',labelSize:14.4,labelBaseline:18,labelGap:6.8});
  // Display math keeps each class's own \leftmargini.
  const math=id=>typesetProfile(step11Fixture.rows[id]).displayMath;
  assert.deepEqual(math('D182'),{numberSide:'right',align:'center',indent:25.56});
  assert.equal(math('D182-12pt').indent,30.168);
  assert.equal(math('D236').indent,15);
  assert.equal(math('D236-twocolumn').indent,10);
  assert.equal(math('D289').indent,25);
  assert.equal(math('D271').indent,27.375);
  // artikel3 adds half a baseline between paragraphs; mwrep keeps \parskip 0.
  assert.equal(typesetProfile(step11Fixture.rows.D182).paragraphSpacing,step11Css(393216));
  assert.equal(typesetProfile(step11Fixture.rows.D236).paragraphSpacing,undefined);
});

test('step 11 heading labels keep each class spelling',()=>{
  const outlineOf=(preamble,commands)=>headingOutline({
    attrs:{layoutPreamble:preamble},
    descendants(callback){commands.forEach((command,index)=>callback(
      {type:{name:'heading'},attrs:{command},textContent:'Head '+index,nodeSize:1},index+1));},
  });
  // tufte prints the bare number (tufte-common.def:1613-1619), no label word.
  const numbered=step11Fixture.rows.D289+'\n\\setcounter{secnumdepth}{2}';
  assert.deepEqual(outlineOf(numbered,['chapter','section']).map(item=>
    [item.command,item.displayNumber,item.displayLabel,item.chapterLabel]),
    [['chapter','1','1','1'],['section','1.1','1.1',null]]);
  // mwrep ends every \the... with a period and never prints a chapter word.
  assert.deepEqual(outlineOf(step11Fixture.rows.D236,['chapter','section']).map(item=>
    [item.command,item.displayNumber,item.displayLabel,item.chapterLabel]),
    [['chapter','1.','Chapter 1',null],['section','1.1.','1.1',null]]);
  // Both article-level variants drop \chapter entirely.
  for(const id of ['D182','D290'])
    assert.deepEqual(outlineOf(step11Fixture.rows[id],['chapter','section']).map(item=>item.command),
      ['section'],id+' no chapter');
});

test('step 11 unresolved and doc-only classes keep the source and diagnose',()=>{
  const thesisSource=readFileSync(fixture('step11-thesis.tex'),'utf8');
  // The corpus `thesis` class is the question author's private class (D288):
  // no definition ships with the corpus and no CTAN package is assumed.
  assert.equal(step11Fixture.unresolved.D288.source,
    'https://tex.stackexchange.com/questions/10706/pdftex-error-font-expansion-auto-expansion-is-only-possible-with-scalable');
  assert.deepEqual(classDeclaration(thesisSource).unsupportedClassOptions,['12pt','a4paper']);
  assert.equal(registersFor(thesisSource),null,'thesis no registers');
  const thesis=typesetProfile(thesisSource);
  assert.equal(thesis.classSizeAuthoritative,false,'thesis not authoritative');
  assert.equal(thesis.paragraphContext.frame,'display','thesis display frame');
  assert.equal(counterProfile(thesisSource).chapters,false,'thesis no chapters');
  const imported=step9Import(thesisSource),parsed=imported.parsed;
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,thesisSource,'thesis round-trip');
  assert.equal(writePageSetup(thesisSource,readPageSetup(thesisSource,'xelatex'),'xelatex'),
    thesisSource,'thesis page setup no-op');
  // Editing body text re-exports under the untouched class line.
  const paragraph=imported.nodes.find(node=>node.type==='paragraph');
  paragraph.content[0].text+=' Edited.';
  const rebuilt=parsed.start+imported.nodes.map(serialize).join('')+parsed.end;
  assert.ok(rebuilt.startsWith(String.raw`\documentclass[12pt,a4paper]{thesis}`),'thesis class line');
  assert.ok(rebuilt.includes('Thesis body 正文. Edited.'),'thesis edit');
  // scrguide is the doc-only KOMA manual class: only the measured 11pt free
  // layout is certified; other sizes demote with a full-size diagnostic.
  const demoted='\\documentclass[12pt]{scrguide}';
  assert.deepEqual(scrguideRegisters(demoted).diagnostics,['Unverified scrguide font size 12pt']);
  assert.equal(typesetProfile(demoted).classSizeAuthoritative,false,'scrguide 12pt demoted');
  assert.equal(typesetProfile(demoted).paragraphContext.frame,'display','scrguide display frame');
  // Manual-only macros stay Raw with their exact bytes.
  const manual=step9Import('\\documentclass[english]{scrguide}\n\\begin{document}\n\\linclude{one}\n\\end{document}\n');
  const raw=manual.nodes.find(node=>node.type==='raw');
  assert.ok(raw&&serialize(raw)===String.raw`\linclude{one}`+'\n','scrguide manual macro raw');
});

test('step 11 fixtures import and export without rewriting class-owned bytes',()=>{
  for(const [file,classLine] of [
    ['step11-artikel3.tex',String.raw`\documentclass[parskip=false, DIV=8, headings=normal, pagesize=auto]{artikel3}`],
    ['step11-mwrep.tex',String.raw`\documentclass[12pt,a5paper]{mwrep}`],
    ['step11-tufte-book.tex',String.raw`\documentclass[b5paper]{tufte-book}`],
    ['step11-tufte-handout.tex',String.raw`\documentclass[a4paper]{tufte-handout}`],
    ['step11-tufte-sidenote.tex',String.raw`\documentclass{tufte-book}`],
    ['step11-thesis.tex',String.raw`\documentclass[12pt,a4paper]{thesis}`],
  ]){
    const source=readFileSync(fixture(file),'utf8');
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,file+' round-trip');
    assert.ok(parsed.start.includes(classLine),file+' class line');
    assert.equal(writePageSetup(source,readPageSetup(source,'xelatex'),'xelatex'),source,
      file+' page setup no-op');
    for(const node of step9Import(source).nodes)
      if(node.type==='raw')assert.equal(serialize(node),node.attrs.source,file+' raw bytes');
  }
  // tufte sidenotes are class-owned macros: the whole paragraph stays Raw,
  // never a quote, list or inline mark.
  const tufte=step9Import(readFileSync(fixture('step11-tufte-book.tex'),'utf8'));
  const note=tufte.nodes.find(node=>node.type==='raw');
  assert.ok(note&&note.attrs.source.includes(String.raw`\sidenote{Margin 边注}`),'tufte sidenote raw');
  // A body edit keeps the class line and every other block's bytes.
  const mwrep=step9Import(readFileSync(fixture('step11-mwrep.tex'),'utf8'));
  const body=mwrep.nodes.find(node=>node.type==='paragraph');
  body.content[0].text+=' Edited.';
  const rebuilt=mwrep.parsed.start+mwrep.nodes.map(serialize).join('')+mwrep.parsed.end;
  assert.ok(rebuilt.startsWith(String.raw`\documentclass[12pt,a5paper]{mwrep}`),'mwrep class line');
  for(const kept of [String.raw`\chapter{First Chapter 第一章}`,
    String.raw`\chapter{Second Chapter 第二章}`,String.raw`\caption{Tabelle 表}`])
    assert.ok(rebuilt.includes(kept),'mwrep keeps '+kept);
});

test('step 11 five class fixtures compile to the measured sheets',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const rows=[
    ['step11-artikel3',['Artikel Drei','Contents','Introduction','Mixed','bold','Details','Second','(1)']],
    ['step11-mwrep',['Contents','1. First Chapter','1.1. Section','Table 1.1. Tabelle',
      '2. Second Chapter','More']],
    ['step11-tufte-book',['Chapter','Body','Section','More','Margin']],
    ['step11-tufte-handout',['Handout','Contents','First','Sub','Margin']],
    ['step11-tufte-sidenote',['Marker chapter','BODYWORD','SNMARK margin note text.']],
  ];
  // mwrep's a5paper sets only \paperwidth/\paperheight, so its shipped page
  // stays A4 while the register test pins the a5 text block.
  const boxes={'step11-artikel3':[0,0,595.28,841.89],'step11-mwrep':[0,0,595.28,841.89],
    'step11-tufte-book':[0,0,498.9,708.66],'step11-tufte-handout':[0,0,595.28,841.89],
    'step11-tufte-sidenote':[0,0,612,792]};
  try{
    for(const [name] of rows)copyFileSync(fixture(name+'.tex'),join(directory,name+'.tex'));
    for(const [name] of rows)step9Compile(directory,name,2);
    for(const [name,markers] of rows){
      const page=step9Pages(directory,name).join(' ');
      for(const marker of markers)assert.ok(page.includes(marker),name+' shows '+marker);
      assert.deepEqual(step9MediaBox(directory,name),boxes[name],name+' MediaBox');
      // Xpdf pdftotext writes Latin-1: the CJK text is checked on the
      // PyMuPDF side and through the TOC files below.
      assert.doesNotMatch(readFileSync(join(directory,name+'.log'),'utf8'),
        /LaTeX Error|Undefined control sequence/,name);
    }
    assert.equal(step9Toc(directory,'step11-artikel3'),String.raw`\contentsline {section}{\numberline {1}Introduction 引言}{1}{}%
\contentsline {subsection}{\numberline {1.1}Details 细节}{1}{}%
`);
    // mwrep's own TOC line format: \the...\relax .\enspace.
    assert.equal(step9Toc(directory,'step11-mwrep'),String.raw`\contentsline {chapter}{\numberline {1\relax .\enspace }First Chapter 第一章}{2}{}%
\contentsline {section}{\numberline {1.1\relax .\enspace }Section 节}{2}{}%
\contentsline {chapter}{\numberline {2\relax .\enspace }Second Chapter 第二章}{3}{}%
`);
    // tufte-handout numbers nothing by default (secnumdepth=-1).
    const handout=step9Toc(directory,'step11-tufte-handout');
    assert.ok(handout.includes(String.raw`\contentsline {section}{First 第一节}{1}{section*.1}`),
      'handout toc section');
    assert.ok(handout.includes(String.raw`\contentsline {subsection}{Sub 小节}{1}{subsection*.2}`),
      'handout toc subsection');
    assert.match(readFileSync(join(directory,'step11-artikel3.log'),'utf8'),
      /Unused global option\(s\):[\s\S]{0,80}\[parskip,DIV,headings,pagesize\]/,'D182 keys unused');
    for(const name of ['step11-mwrep','step11-tufte-book','step11-tufte-handout','step11-tufte-sidenote'])
      assert.doesNotMatch(readFileSync(join(directory,name+'.log'),'utf8'),
        /Unused global option\(s\)/,name+' options used');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 11 tufte sidenotes sit in the margin, outside the body block',
  {skip:!haveXeLaTeX()||!havePyMuPDF()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step11-tufte-sidenote.tex'),join(directory,'step11-tufte-sidenote.tex'));
    step9Compile(directory,'step11-tufte-sidenote');
    const probe=join(directory,'probe.py');
    writeFileSync(probe,String.raw`import sys, json
import fitz
sys.stdout.reconfigure(encoding='utf-8')
page = fitz.open(sys.argv[1]).load_page(0)
lines = []
for block in page.get_text('dict')['blocks']:
    for line in block.get('lines', []):
        for span in line['spans']:
            if span['text'].strip():
                lines.append([span['text'], *[round(v, 2) for v in span['bbox']]])
print(json.dumps({'width': round(page.rect.width, 1), 'height': round(page.rect.height, 1), 'lines': lines}))
`);
    const data=JSON.parse(execFileSync('python',
      [probe,join(directory,'step11-tufte-sidenote.pdf')],{encoding:'utf8',maxBuffer:1<<24}));
    assert.equal(data.width,612,'letter width');
    assert.equal(data.height,792,'letter height');
    const body=data.lines.find(([text])=>text.startsWith('BODYWORD'));
    const note=data.lines.find(([text])=>text.includes('SNMARK'));
    assert.ok(body&&note,'body and margin spans');
    // tufte's asymmetric layout: 1in left body edge, 26pc text block, then
    // the 2pc margin separator before the margin-note column.
    assert.ok(Math.abs(body[1]-72)<=.5,'body left edge '+body[1]);
    assert.ok(note[1]>=409&&note[1]<=412,'margin note starts in the margin '+note[1]);
    assert.ok(note[1]-body[3]>100,'note outside the body text');
    assert.ok(note[3]<540,'note inside the paper '+note[3]);
    assert.ok(Math.abs((note[2]+note[4])/2-(body[2]+body[4])/2)<=2,'note on the body line');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 11 class sources keep the recorded hashes',{skip:!haveXeLaTeX()},()=>{
  const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
  for(const [file,record] of Object.entries(step11Fixture.provenance)){
    // The recorded install path pins the measured 2026 distribution; another
    // checkout resolves through kpsewhich and is only required to exist
    // (the doc-only scrguide class may be absent there).
    let path=existsSync(record.path)?record.path:null;
    if(!path)try{path=execFileSync('kpsewhich',[file],{encoding:'utf8'}).trim()||null;}catch{path=null;}
    if(!path&&record.note)continue;
    assert.ok(path,file+' located');
    if(path===record.path)assert.equal(sha(path),record.sha256,file+' hash');
  }
});

// Step 12 document-only packages. listpen's level table was measured with a
// \typeout probe on the shipped listpen.sty; the other rows are compile sheets.
test('step 12 listpen levels follow the measured \\ifcase table',()=>{
  for(const [level,expected] of step12Fixture.listpen.levels){
    const configuration=listPenConfiguration('\\usepackage{listpen}\n\\allowprelistbreaks'+level);
    assert.equal(configuration.penalties.prelist,expected,'level '+(level||'(none)'));
    assert.equal(configuration.diagnostics.length,expected===null&&level?1:0,
      'diagnostic '+(level||'(none)'));
    assert.equal(configuration.commands.length,1,'command '+(level||'(none)'));
  }
  assert.equal(listPenConfiguration('\\documentclass{article}').loaded,false,'not loaded');
  // The commands in front of a list run at document level: both regions set
  // the same registers. The two separator macros stay unsupported.
  const configuration=listPenConfiguration(readFileSync(fixture('step12-listpen.tex'),'utf8'));
  assert.equal(configuration.loaded,true);
  assert.deepEqual(configuration.penalties,{prelist:-151,postlist:301,itembreak:0},'penalties');
  assert.equal(configuration.spaces,'restore','spaces');
  assert.deepEqual(configuration.unsupportedCommands.map(entry=>entry.command),
    ['\\newseparatedlabel','\\newseparatedref'],'separator macros');
  assert.equal(configuration.commands.length,3,'level commands');
  // A definition body runs only when it is used, so it never changes state.
  const defined=listPenConfiguration('\\usepackage{listpen}\n\\def\\noop{\\allowprelistbreaks[4]}\n\\allowprelistbreaks[0]');
  assert.equal(defined.penalties.prelist,0,'definition body ignored');
});

test('step 12 document packages resolve only from their own definition file',()=>{
  const bringhurst='\\documentclass{memoir}\n\\usepackage{bringhurst}';
  const missing=documentPackageOwnership(bringhurst);
  assert.equal(missing.packages.bringhurst.declared,true);
  assert.equal(missing.packages.bringhurst.resolved,false);
  assert.equal(missing.diagnostics.length,1);
  assert.equal(missing.diagnostics[0].package,'bringhurst');
  assert.equal(missing.diagnostics[0].severity,'warning');
  assert.match(missing.diagnostics[0].detail,/class feature/);
  const local=documentPackageOwnership(bringhurst,{files:['bringhurst.sty']});
  assert.equal(local.packages.bringhurst.localDefinition,'bringhurst.sty');
  assert.equal(local.packages.bringhurst.resolved,true);
  assert.deepEqual(local.diagnostics,[]);
  // memoir's own bringhurst chapter style is not this package.
  const style=documentPackageOwnership('\\documentclass{memoir}\n\\chapterstyle{bringhurst}');
  assert.equal(style.packages.bringhurst.declared,false);
  assert.deepEqual(style.diagnostics,[]);
  const volume=documentPackageOwnership('\\documentclass{book}\n\\usepackage{multivol}',
    {files:['multivol.sty']});
  assert.equal(volume.packages.multivol.resolved,true);
  assert.match(volume.packages.multivol.detail,/local volume package/);
  const manual=documentPackageOwnership('\\documentclass{memoir}\n\\usepackage{memlays,memsty}',
    {files:['memlays.sty','memsty.sty']});
  assert.equal(manual.packages.memlays.resolved,true);
  assert.equal(manual.packages.memsty.resolved,true);
  assert.deepEqual(manual.diagnostics,[]);
});

test('step 12 multivol model matches the corpus definition only',()=>{
  const declaration='\\documentclass{book}\n\\usepackage{multivol}';
  assert.equal(multivolConfiguration('\\documentclass{book}'),null,'not declared');
  const model=multivolConfiguration(declaration,
    {definition:readFileSync(fixture('step12-multivol.sty'),'utf8')});
  assert.equal(model.resolved,true);
  assert.equal(model.sourceAvailable,true);
  assert.equal(model.volumeCounter,'roman-upper');
  assert.deepEqual(model.makevolume,
    {frontmatter:true,refstepcounter:true,tocEntry:true,maketitle:true});
  assert.equal(model.savedPage,true);
  assert.equal(model.tocEntry,true);
  assert.deepEqual(model.titlepage,{volumeLine:true});
  assert.deepEqual(model.diagnostics,[]);
  const absent=multivolConfiguration(declaration);
  assert.equal(absent.resolved,false);
  assert.equal(absent.sourceAvailable,false);
  assert.match(absent.diagnostics[0],/No local multivol definition/);
  const foreign=multivolConfiguration(declaration,
    {definition:'\\ProvidesPackage{multivol}[2024/01/01 Other]'});
  assert.equal(foreign.resolved,false);
  assert.match(foreign.diagnostics[0],/does not match the corpus package/);
});

test('step 12 fixtures import and export without rewriting package-owned bytes',()=>{
  for(const file of ['step12-listpen.tex','step12-multivol.tex','step12-memlays.tex','step12-memsty.tex']){
    const source=readFileSync(fixture(file),'utf8');
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,file+' round-trip');
    assert.equal(writePageSetup(source,readPageSetup(source,'xelatex'),'xelatex'),source,
      file+' page setup no-op');
    for(const node of step9Import(source).nodes)
      if(node.type==='raw')assert.equal(serialize(node),node.attrs.source,file+' raw bytes');
  }
  // listpen: the three levels and two space switches stay one Raw paragraph;
  // the list itself stays editable.
  const listpen=step9Import(readFileSync(fixture('step12-listpen.tex'),'utf8'));
  const listpenRaw=listpen.nodes.find(node=>node.type==='raw');
  assert.ok(listpenRaw,'listpen raw');
  for(const command of ['\\allowprelistbreaks[2]','\\allowpostlistbreaks[-3]',
    '\\allowitembreaks[0]','\\RemoveSpaces','\\RestoreSpaces'])
    assert.ok(listpenRaw.attrs.source.includes(command),'listpen raw '+command);
  assert.ok(listpen.nodes.some(node=>node.type==='bulletList'),'listpen list editable');
  // multivol: \makevolume stays Raw, \mainmatter is a matter block, and an
  // edited paragraph keeps every volume command around it.
  const multivol=step9Import(readFileSync(fixture('step12-multivol.tex'),'utf8'));
  assert.ok(multivol.nodes.some(node=>node.type==='raw'&&node.attrs.source.includes('\\makevolume')),
    'makevolume raw');
  assert.equal(multivol.nodes.filter(node=>node.type==='matterStart').length,2,'mainmatter blocks');
  const volumeParagraph=multivol.nodes.find(node=>node.type==='paragraph'&&
    serialize(node).includes('Volume one text.'));
  volumeParagraph.content[0].text+=' 中文混排。';
  const rebuilt=multivol.parsed.start+multivol.nodes.map(serialize).join('')+multivol.parsed.end;
  assert.ok(rebuilt.startsWith('\\documentclass{book}\n\\usepackage{multivol}'),'multivol preamble');
  assert.equal(rebuilt.split('\\makevolume').length-1,2,'both volumes kept');
  assert.equal(rebuilt.split('\\mainmatter').length-1,2,'both mainmatter kept');
  assert.ok(rebuilt.includes('Volume one text. 中文混排。'),'mixed edit kept');
  assert.ok(rebuilt.includes('\\tableofcontents'),'toc kept');
  // memlays: the diagram macros stay one Raw paragraph.
  const memlays=step9Import(readFileSync(fixture('step12-memlays.tex'),'utf8'));
  const memlaysRaw=memlays.nodes.find(node=>node.type==='raw');
  assert.ok(memlaysRaw.attrs.source.includes('\\drawchapter'),'drawchapter raw');
  assert.ok(memlaysRaw.attrs.source.includes('\\chapterdiagram'),'chapterdiagram raw');
  // memsty: showtitle keeps its exact environment bytes while the body
  // paragraph stays editable.
  const memsty=step9Import(readFileSync(fixture('step12-memsty.tex'),'utf8'));
  const title=memsty.nodes.find(node=>node.type==='blockquote');
  assert.ok(title&&serialize(title).startsWith('\\begin{showtitle}'),'showtitle bytes');
  const body=memsty.nodes.find(node=>node.type==='paragraph');
  body.content[0].text='Body text. 中英混排。';
  const memstyRebuilt=memsty.parsed.start+memsty.nodes.map(serialize).join('')+memsty.parsed.end;
  assert.ok(memstyRebuilt.includes('\\begin{showtitle}'),'showtitle kept');
  assert.ok(memstyRebuilt.includes('Body text. 中英混排。'),'memsty mixed edit');
});

test('step 12 listpen levels move the list across the page break',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  const filler=Array.from({length:step12Fixture.listpen.fillerLines},(_,i)=>
    String.raw`\noindent Filler line ${String(i+1).padStart(2,'0')} of the introductory text.\par`).join('\n');
  const document=penalty=>['\\documentclass{article}','\\usepackage{listpen}',
    '\\begin{document}',filler,penalty,'\\begin{itemize}','\\item ITEMONE first item.',
    '\\item ITEMTWO second item.','\\end{itemize}','After text.','\\end{document}',''].join('\n');
  try{
    writeFileSync(join(directory,'force.tex'),document('\\allowprelistbreaks[4]'));
    writeFileSync(join(directory,'forbid.tex'),document('\\allowprelistbreaks[-4]'));
    step9Compile(directory,'force');
    step9Compile(directory,'forbid');
    const pageOf=(pages,marker)=>pages.findIndex(page=>page.includes(marker))+1;
    assert.equal(pageOf(step9Pages(directory,'force'),'ITEMONE'),
      step12Fixture.listpen.forceBreakPage,'[4] encourages the break');
    assert.equal(pageOf(step9Pages(directory,'forbid'),'ITEMONE'),
      step12Fixture.listpen.forbidBreakPage,'[-4] forbids the break');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 12 listpen separated label and ref resolve after two passes',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step12-listpen.tex'),join(directory,'step12-listpen.tex'));
    step9Compile(directory,'step12-listpen',2);
    const page=step9Pages(directory,'step12-listpen').join(' ');
    for(const part of step12Fixture.listpen.reference)assert.ok(page.includes(part),'ref '+part);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 12 multivol volumes continue the printed page across volumes',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step12-multivol.tex'),join(directory,'step12-multivol.tex'));
    copyFileSync(fixture('step12-multivol.sty'),join(directory,'multivol.sty'));
    step9Compile(directory,'step12-multivol',2);
    const oracle=step12Fixture.multivol;
    const pages=step9Pages(directory,'step12-multivol');
    assert.equal(pages.length,oracle.pages,'page count');
    for(const [index,marker] of oracle.titlePages)
      assert.ok(pages[index-1].includes(marker),'title page '+index+' '+marker);
    assert.ok(pages[oracle.firstChapterPage-1].includes('First'),'first chapter page');
    assert.ok(pages[oracle.firstChapterPage-1].endsWith(' '+oracle.printedFirst),'first printed page');
    assert.ok(pages[oracle.secondChapterPage-1].includes('Second'),'second chapter page');
    assert.ok(pages[oracle.secondChapterPage-1].endsWith(' '+oracle.printedSecond),'second printed page');
    const toc=step9Toc(directory,'step12-multivol');
    for(const line of oracle.toc)assert.ok(toc.includes(line),'toc '+line);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 12 missing bringhurst is diagnosed while the memoir chapter style works',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step12-bringhurst.tex'),join(directory,'step12-bringhurst.tex'));
    const missing=spawnSync('xelatex',
      ['-interaction=nonstopmode','-halt-on-error','step12-bringhurst.tex'],
      {cwd:directory,encoding:'utf8'});
    assert.notEqual(missing.status,0,'missing package fails');
    assert.ok((missing.stdout+missing.stderr).includes(step12Fixture.bringhurst.error),
      'missing file error');
    copyFileSync(fixture('step12-memoir-chapterstyle.tex'),
      join(directory,'step12-memoir-chapterstyle.tex'));
    step9Compile(directory,'step12-memoir-chapterstyle');
    assert.ok(step9Pages(directory,'step12-memoir-chapterstyle').join(' ')
      .includes('bringhurst chapter'),'memoir chapter style');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 12 memlays and memsty compile with their corpus definitions',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    for(const [from,to] of [['step12-memlays.tex','step12-memlays.tex'],
      ['step12-memlays.sty','memlays.sty'],['step12-memsty.tex','step12-memsty.tex'],
      ['step12-memsty.sty','memsty.sty'],['step12-memfonts.sty','memfonts.sty']])
      copyFileSync(fixture(from),join(directory,to));
    step9Compile(directory,'step12-memlays');
    step9Compile(directory,'step12-memsty');
    for(const [name,oracle] of [['step12-memlays',step12Fixture.memlays],
      ['step12-memsty',step12Fixture.memsty]]){
      const pages=step9Pages(directory,name);
      assert.equal(pages.length,oracle.pages,name+' page count');
      for(const marker of oracle.markers)assert.ok(pages.join(' ').includes(marker),name+' '+marker);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 12 package sources keep the recorded hashes',{skip:!haveXeLaTeX()},()=>{
  const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
  for(const [file,expected] of Object.entries(step12Fixture.fixtureSha256))
    assert.equal(sha(fixture(file)),expected,file+' fixture hash');
  for(const [file,record] of Object.entries(step12Fixture.provenance)){
    let path=existsSync(record.path)?record.path:null;
    if(!path)try{path=execFileSync('kpsewhich',[file],{encoding:'utf8'}).trim()||null;}catch{path=null;}
    if(!path&&existsSync(fixture('step12-'+file)))path=fixture('step12-'+file);
    if(!path&&record.note)continue;
    assert.ok(path,file+' located');
    if(path===record.path||path===fixture('step12-'+file))assert.equal(sha(path),record.sha256,file+' hash');
  }
});

// Step 13: articleside, EnvFullwidth and vplace open only from their real
// definitions, keep Raw boundaries and match their XeLaTeX layout.
const step13Source=(documentClass,preamble,body)=>[
  '\\documentclass{'+documentClass+'}',
  ...preamble,
  '\\begin{document}',
  body,
  '\\end{document}',
  '',
].join('\n');
const step13SidePreamble=String.raw`\usepackage{tcolorbox}
\newtcolorbox{articleside}[1][]{blanker,sidebyside,sidebyside gap=5mm,sidebyside align=top seam,
  parbox=false,righthand width=6cm,
  goto/.style={finish={\node[above=-2pt,color=green!50!black] at (frame.south)
    {\slshape\scriptsize --- continued on page~\hypersetup{linkcolor=green!50!black}\pageref{myarticle-##1}\ \textcolor{green!50!black}{---}};}},
  from/.style={finish={\node[below=-1pt,color=green!50!black] at (frame.north)
    {\slshape\scriptsize --- continued from page~\hypersetup{linkcolor=green!50!black}\pageref{myarticle-##1}\ \textcolor{green!50!black}{---}};}},
  #1}`;
const step13ExamDefinition=String.raw`\newenvironment{EnvFullwidth}
  {\par\bigskip\vbox\bgroup
    % We entered internal vertical mode, and so we get \parshape=0.
    \leftskip=0pt \rightskip=0pt
    % We adjust \@totalleftmargin (and linewidth?) in case there's a
    % solution environment inside of the environment:
    \advance\linewidth\@totalleftmargin
    \@totalleftmargin=0pt
  }
  {\egroup\nobreak}`;
const step13MemoirDefinition=String.raw`\newenvironment{vplace}[1][1]{%
  \par\vspace*{\stretch{#1}}%
}{%
  \vspace*{\stretch{1}}%
  \par}`;
const step13EditText=(node,find,append)=>{
  if(node.type==='text'&&node.text.includes(find)){node.text+=append;return true;}
  for(const child of node.content??[])if(step13EditText(child,find,append))return true;
  return false;
};
const step13PdfWords=file=>{
  const xml=String(spawnSync(pdftotext,['-bbox',file,'-'],{encoding:'utf8',maxBuffer:1<<26}).stdout);
  return [...xml.matchAll(/<page [^>]*>([\s\S]*?)<\/page>/g)].map(match=>
    [...match[1].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([,xMin,yMin,xMax,yMax,text])=>({xMin:+xMin,yMin:+yMin,xMax:+xMax,yMax:+yMax,text})));
};

test('step 13 environments open only under their real definition ownership',()=>{
  const sideBody='\\begin{articleside}[before skip=5pt]\nLeft 中文 mixed $x$.\n\\tcblower\\consumetcboxarray[myarticle]{1}{blanker}\n\\end{articleside}';
  const sideNode=option=>step9Import(step13Source('article',[step13SidePreamble],
    '\\begin{articleside}'+option+'\nLeft 中文 mixed $x$.\n\\tcblower\\consumetcboxarray[myarticle]{1}{blanker}\n\\end{articleside}'))
    .nodes.find(node=>node.attrs?.latexEnvironment==='articleside');
  const side=sideNode('[before skip=5pt]');
  assert.ok(side,'articleside with exact definition');
  assert.equal(side.attrs.atomicBox,true);
  assert.equal(side.attrs.sidebysideSplit,1);
  assert.deepEqual(side.attrs.environmentParameters,['before skip=5pt']);
  assert.deepEqual(side.attrs.environmentSource.sidebyside,{rightWidth:'6cm',gap:'5mm',
    beforeSkip:'5pt',afterSkip:null,split:1});
  const sideDefault=sideNode('');
  assert.ok(sideDefault,'default option');
  assert.deepEqual(sideDefault.attrs.environmentParameters,['']);
  assert.deepEqual(sideDefault.attrs.environmentSource.sidebyside,
    {rightWidth:'6cm',gap:'5mm',beforeSkip:null,afterSkip:null,split:1});
  const sideBoth=sideNode('[before skip=5pt, after skip=6pt]');
  assert.ok(sideBoth,'both skips');
  assert.deepEqual(sideBoth.attrs.environmentSource.sidebyside,
    {rightWidth:'6cm',gap:'5mm',beforeSkip:'5pt',afterSkip:'6pt',split:1});
  // Missing, altered or differently declared boxes stay Raw.
  assert.ok(step9Import(step13Source('article',['\\usepackage{tcolorbox}'],sideBody))
    .nodes.every(node=>node.type==='raw'),'missing definition');
  for(const [label,preamble] of [
    ['gap',step13SidePreamble.replace('sidebyside gap=5mm','sidebyside gap=4mm')],
    ['arity',step13SidePreamble.replace('\\newtcolorbox{articleside}[1][]','\\newtcolorbox{articleside}[2][]')],
    ['end',step13SidePreamble.replace('#1}','#1}{}')],
  ])
    assert.ok(step9Import(step13Source('article',[preamble],sideBody))
      .nodes.every(node=>node.type==='raw'),label+' definition');
  for(const option of ['[colback=red]','[before skip=\\mylen]','[before skip=5pt, colback=red]',
    '[before skip=5pt,\nafter skip=6pt]'])
    assert.ok(!sideNode(option),'invalid option '+option);
  const noDivider=sideBody.replace('\\tcblower\\consumetcboxarray[myarticle]{1}{blanker}\n','');
  assert.ok(step9Import(step13Source('article',[step13SidePreamble],noDivider))
    .nodes.every(node=>node.type==='raw'),'missing tcblower');
  const doubleDivider=sideBody.replace('\\tcblower','\\tcblower A\n\\tcblower');
  assert.ok(step9Import(step13Source('article',[step13SidePreamble],doubleDivider))
    .nodes.every(node=>node.type==='raw'),'two tcblowers');

  const fwBody='\\begin{EnvFullwidth}\nBody 中文 $x$.\n\\end{EnvFullwidth}';
  const fwNode=(documentClass,preamble=[])=>step9Import(step13Source(documentClass,preamble,fwBody))
    .nodes.find(node=>node.attrs?.latexEnvironment==='EnvFullwidth');
  const fw=fwNode('exam');
  assert.ok(fw,'exam owns EnvFullwidth');
  assert.equal(fw.attrs.atomicBox,true);
  assert.deepEqual(fw.attrs.environmentParameters,[]);
  assert.deepEqual(fw.attrs.environmentSource.fullwidthBox,
    {provider:'exam',before:'\\bigskip',after:'\\nobreak',leftSkip:'0pt',rightSkip:'0pt'});
  assert.ok(fwNode('exam',[step13ExamDefinition]),'matching local definition');
  assert.ok(!fwNode('article'),'article has no EnvFullwidth');
  assert.ok(!fwNode('exam',[step13ExamDefinition.replace('\\nobreak','\\par')]),
    'mismatched local definition');
  assert.ok(!fwNode('exam',[step13ExamDefinition.replace('\\newenvironment{EnvFullwidth}\n  {',
    '\\newenvironment{EnvFullwidth}[1]\n  {')]),'wrong arity');
  assert.ok(!fwNode('memoir'),'memoir has no EnvFullwidth');

  const vpBody='\\begin{vplace}[2]\nCentered 中文 $x$.\n\\end{vplace}';
  const vpNode=(documentClass,preamble=[],option='')=>step9Import(step13Source(documentClass,preamble,
    '\\begin{vplace}'+option+'\nCentered 中文 $x$.\n\\end{vplace}'))
    .nodes.find(node=>node.attrs?.latexEnvironment==='vplace');
  const vp=vpNode('memoir',[],'[2]');
  assert.ok(vp,'memoir owns vplace');
  assert.deepEqual(vp.attrs.environmentParameters,['2']);
  assert.deepEqual(vp.attrs.environmentSource.verticalRatio,{provider:'memoir',parameter:'2',ratio:2,
    before:'\\vspace*{\\stretch{2}}',after:'\\vspace*{\\stretch{1}}'});
  const vpDefault=vpNode('memoir');
  assert.ok(vpDefault,'default ratio');
  assert.deepEqual(vpDefault.attrs.environmentParameters,['1']);
  assert.equal(vpDefault.attrs.environmentSource.verticalRatio.ratio,1);
  assert.equal(vpNode('memoir',[],'[0.5]').attrs.environmentSource.verticalRatio.ratio,0.5);
  assert.ok(vpNode('memoir',[step13MemoirDefinition],'[2]'),'matching local definition');
  assert.ok(!vpNode('article'),'article has no vplace');
  assert.ok(!vpNode('article',[],'[2]'),'option does not grant vplace');
  assert.ok(!vpNode('memoir',[step13MemoirDefinition.replace('  \\vspace*{\\stretch{1}}%',
    '  \\vspace*{\\stretch{2}}%')],'[2]'),'mismatched local definition');
  for(const option of ['[abc]','[-1]','[1,2]','[\\mylen]'])assert.ok(!vpNode('memoir',[],option),option);

  for(const [body,documentClass,preamble,name] of [
    [fwBody,'exam','','EnvFullwidth'],
    ['\\begin{vplace}[2]\nBody.\n\\end{vplace}','memoir','','vplace'],
    [sideBody,'article',step13SidePreamble,'articleside'],
  ]){
    const engine='lualatex';
    const environmentDefinitions=loadEnvironmentDefinitions('\\documentclass{'+documentClass+'}\n'+preamble,{engine});
    const options={includeQuote:true,documentClass,environmentDefinitions,engine};
    const node=importTextEnvironment(body,source=>importBlocks(source,options),options);
    assert.equal(node?.attrs.latexEnvironment,name);
    assert.equal(serialize(node),body,name+' retains its authored wrapper');
  }
});

test('step 13 fixtures and corpus samples round-trip with safe edits',()=>{
  for(const file of ['step13-articleside.tex','step13-articleside-corpus.tex',
    'step13-envfullwidth.tex','step13-vplace.tex','step13-vplace-corpus.tex']){
    const source=readFileSync(fixture(file),'utf8');
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,file+' parse round-trip');
    for(const node of step9Import(source).nodes){
      if(node.type==='raw')assert.equal(serialize(node),node.attrs.source,file+' raw bytes');
      if(node.attrs?.latexEnvironment && node.attrs.environmentSource){
        assert.equal(serialize(node),node.attrs.environmentSource.source,file+' env bytes');
        assert.equal(serializeTextEnvironment(node,serialize),
          node.attrs.environmentSource.source,file+' untouched edit');
      }
    }
  }
  const sideSource=readFileSync(fixture('step13-articleside.tex'),'utf8');
  const sideNodes=step9Import(sideSource).nodes.filter(node=>node.attrs?.latexEnvironment==='articleside');
  assert.equal(sideNodes.length,7,'articleside instances');
  assert.deepEqual(sideNodes.map(node=>node.attrs.environmentParameters[0]),
    ['after skip=6pt','before skip=5pt','before skip=5pt','before skip=5pt','','before skip=5pt','after skip=6pt']);
  assert.deepEqual(sideNodes.map(node=>node.attrs.sidebysideSplit),[3,1,1,1,1,1,1]);
  const sideEdit=structuredClone(sideNodes[0]);
  assert.ok(step13EditText(sideEdit,'LEFTPAGE1',' 编辑'));
  const sideBlock=serializeTextEnvironment(sideEdit,serialize);
  assert.ok(sideBlock.startsWith('\\begin{articleside}[after skip=6pt]'));
  assert.ok(sideBlock.includes('编辑'));
  assert.ok(sideBlock.includes('\\tcblower\\consumetcboxarray[myarticle]{1}{blanker,nobeforeafter,phantomlabel=myarticle-one,goto=two}'));
  const sideProtected=structuredClone(sideNodes[0]);
  sideProtected.content.find(node=>node.type==='raw').attrs.source+='% changed';
  assert.equal(serializeTextEnvironment(sideProtected,serialize),null,'right Raw protected');

  const corpusSource=readFileSync(fixture('step13-articleside-corpus.tex'),'utf8');
  const corpusNodes=step9Import(corpusSource).nodes.filter(node=>node.attrs?.latexEnvironment==='articleside');
  assert.equal(corpusNodes.length,4,'four corpus instances');
  assert.deepEqual(corpusNodes.map(node=>node.attrs.environmentParameters[0]),
    ['after skip=6pt','before skip=5pt','before skip=5pt','before skip=5pt']);
  assert.deepEqual(corpusNodes.map(node=>node.attrs.sidebysideSplit),[2,2,1,1]);
  for(const node of corpusNodes){
    assert.equal(serializeTextEnvironment(node,serialize),node.attrs.environmentSource.source,
      'corpus untouched');
    assert.match(node.attrs.environmentSource.source,/\n\\tcblower\\consumetcboxarray\[myarticle\]\{[1-4]\}\{/);
  }
  const corpusEdit=structuredClone(corpusNodes[0]);
  assert.ok(step13EditText(corpusEdit,'purpose',' 编辑'));
  assert.equal(serializeTextEnvironment(corpusEdit,serialize),null,
    'wrapped corpus paragraph stays Source-only');
  assert.equal(serializeTextEnvironment(structuredClone(corpusNodes[0]),serialize),
    corpusNodes[0].attrs.environmentSource.source,'corpus instance untouched');

  const fwSource=readFileSync(fixture('step13-envfullwidth.tex'),'utf8');
  const fwImport=step9Import(fwSource);
  const fwExamList=fwImport.nodes.find(node=>node.type==='orderedList'&&
    node.attrs?.latexEnvironment==='questions');
  assert.ok(fwExamList,'exam list stays a source-backed exam scope');
  const fwExamSource=serialize(fwExamList);
  assert.ok(fwExamSource.includes('\\begin{EnvFullwidth}'));
  assert.ok(fwExamSource.includes('FWLIST'));
  const fwBoxes=fwImport.nodes.filter(node=>node.attrs?.latexEnvironment==='EnvFullwidth');
  assert.equal(fwBoxes.length,2,'top-level EnvFullwidth boxes');
  const fwEdit=structuredClone(fwBoxes[0]);
  assert.ok(step13EditText(fwEdit,'FWTOPSTART',' 已编辑'));
  const fwBlock=serializeTextEnvironment(fwEdit,serialize);
  assert.ok(fwBlock.startsWith('\\begin{EnvFullwidth}'));
  assert.ok(fwBlock.includes('已编辑'));
  assert.ok(fwBlock.includes('FWTOPSECOND'));

  const vpSource=readFileSync(fixture('step13-vplace.tex'),'utf8');
  const vpNodes=step9Import(vpSource).nodes.filter(node=>node.attrs?.latexEnvironment==='vplace');
  assert.equal(vpNodes.length,5,'vplace instances');
  assert.deepEqual(vpNodes.map(node=>node.attrs.environmentParameters[0]),['2','1','1','2','2']);
  assert.deepEqual(vpNodes.map(node=>node.attrs.environmentSource.verticalRatio.ratio),[2,1,1,2,2]);
  const vpEdit=structuredClone(vpNodes[0]);
  assert.ok(step13EditText(vpEdit,'VP2START',' 已编辑'));
  const vpBlock=serializeTextEnvironment(vpEdit,serialize);
  assert.ok(vpBlock.startsWith('\\begin{vplace}[2]'));
  assert.ok(vpBlock.includes('已编辑'));
  const vpDefault=structuredClone(vpNodes[2]);
  assert.ok(step13EditText(vpDefault,'VPDEFAULT',' 已编辑'));
  const vpDefaultBlock=serializeTextEnvironment(vpDefault,serialize);
  assert.ok(vpDefaultBlock.startsWith('\\begin{vplace}\n'),'default ratio stays implicit');
  assert.equal(vpDefaultBlock.includes('\\begin{vplace}[1]'),false);
  assert.ok(vpDefaultBlock.includes('已编辑'));
  assert.ok(vpNodes[4].attrs.environmentSource.source.includes('\\begin{minipage}{0.6\\textwidth}'));

  const vpCorpusSource=readFileSync(fixture('step13-vplace-corpus.tex'),'utf8');
  const vpCorpusNodes=step9Import(vpCorpusSource).nodes;
  assert.ok(vpCorpusNodes.every(node=>node.type==='raw'),'lcode/showtitle samples stay Raw');
  const lcode=vpCorpusNodes.find(node=>node.attrs.source.includes('\\begin{lcode}'));
  assert.ok(lcode,'lcode sample kept');
  for(const part of ['\\setstocksize{18cm}{15cm}','\\begin{vplace}','\\centering',
    '\\cs{setpagebl}\\marg{height}\\marg{width}\\marg{ratio}','\\end{vplace}'])
    assert.ok(lcode.attrs.source.includes(part),'lcode '+part);
  const showtitle=vpCorpusNodes.find(node=>node.attrs.source.includes('\\begin{showtitle}'));
  assert.ok(showtitle.attrs.source.includes('\\begin{vplace}'));
  assert.ok(showtitle.attrs.source.includes('\\begin{minipage}[c][\\txtheight]{\\txtwidth}'));
});

test('step 13 articleside XeLaTeX columns, gap, links and skips match the definition',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step13-articleside.tex'),join(directory,'step13-articleside.tex'));
    step9Compile(directory,'step13-articleside',2);
    const oracle=step13Fixture.articleside;
    const pdf=join(directory,'step13-articleside.pdf');
    const pages=step9Pages(directory,'step13-articleside');
    assert.equal(pages.length,oracle.pages,'page count');
    const words=step13PdfWords(pdf);
    assert.equal(words.length,oracle.pages,'bbox pages');
    for(const [index,[leftWord,rightWord]] of oracle.topPairs.entries()){
      const page=words[index];
      const left=page.find(word=>word.text===leftWord);
      const right=page.find(word=>word.text===rightWord);
      assert.ok(left&&right,leftWord+'/'+rightWord);
      assert.ok(Math.abs(left.xMin-oracle.leftX)<0.6,leftWord+' left column');
      assert.ok(Math.abs(right.xMin-oracle.rightBoxX)<1,rightWord+' right column');
      assert.ok(Math.abs(left.yMin-right.yMin)<1,leftWord+' top aligned with '+rightWord);
    }
    const page1Left=words[0].filter(word=>word.yMin>75&&word.xMin<oracle.rightColumnStart);
    const maxLeft=Math.max(...page1Left.map(word=>word.xMax));
    assert.ok(maxLeft<oracle.rightColumnStart,'left column stops before the gap');
    assert.ok(Math.abs(maxLeft-oracle.leftColumnRight)<1,
      'left column right edge follows 6cm right and 5mm gap: '+maxLeft);
    for(const [pageNumber,required] of Object.entries(oracle.linkWords)){
      const tokens=new Set(words[Number(pageNumber)-1].map(word=>word.text));
      for(const token of required)assert.ok(tokens.has(token),'page '+pageNumber+' link '+token);
    }
    const aux=readFileSync(join(directory,'step13-articleside.aux'),'utf8');
    for(const [label,page] of Object.entries(oracle.labels))
      assert.ok(new RegExp('\\\\newlabel\\{'+label+'\\}\\{\\{\\}\\{'+page+'\\}').test(aux),
        label+' on page '+page);
    const page5=words[4];
    const yOf=marker=>page5.find(word=>word.text===marker)?.yMin;
    for(const [marker,y] of Object.entries(oracle.skipY)){
      const actual=yOf(marker);
      assert.ok(actual!==undefined,marker);
      assert.ok(Math.abs(actual-y)<0.8,marker+' y '+actual);
    }
    const markers=Object.keys(oracle.skipY);
    for(let i=1;i<markers.length;i++)
      assert.ok(Math.abs(yOf(markers[i])-yOf(markers[i-1])-oracle.skipGaps[i-1])<0.8,
        markers[i]+' gap');

    const source=readFileSync(fixture('step13-articleside.tex'),'utf8');
    const imported=step9Import(source);
    const node=structuredClone(imported.nodes.find(item=>item.attrs?.latexEnvironment==='articleside'));
    assert.ok(step13EditText(node,'LEFTPAGE1',' 编辑'));
    const block=serializeTextEnvironment(node,serialize);
    const edited=source.replace(node.attrs.environmentSource.source,block);
    assert.notEqual(edited,source);
    assert.equal(edited.slice(0,edited.indexOf('\\begin{document}')),
      source.slice(0,source.indexOf('\\begin{document}')),'definition and preamble preserved');
    assert.equal(edited.split('\\tcblower').length-1,source.split('\\tcblower').length-1);
    assert.ok(edited.includes('\\consumetcboxarray[myarticle]{1}{blanker,nobeforeafter,phantomlabel=myarticle-one,goto=two}'));
    writeFileSync(join(directory,'side-edit.tex'),edited);
    step9Compile(directory,'side-edit',2);
    const editedPages=step9Pages(directory,'side-edit');
    assert.equal(editedPages.length,oracle.pages,'edited page count');
    assert.ok(editedPages[0].includes('编辑'),'edited left text');
    assert.ok(editedPages[0].includes('RBOXONE'),'right Raw box kept');
    const editedWords=step13PdfWords(join(directory,'side-edit.pdf'));
    assert.ok(editedWords[0].some(word=>word.text==='RBOXONE'),'edited right column');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 13 EnvFullwidth is full width in a list, unbreakable and not followed by a break',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step13-envfullwidth.tex'),join(directory,'step13-envfullwidth.tex'));
    step9Compile(directory,'step13-envfullwidth');
    const oracle=step13Fixture.envfullwidth;
    const pages=step9Pages(directory,'step13-envfullwidth');
    assert.equal(pages.length,oracle.pages,'page count');
    const words=step13PdfWords(join(directory,'step13-envfullwidth.pdf'));
    const page1=words[0];
    for(const [marker,x] of Object.entries(oracle.positions)){
      if(marker==='FWLIST_RIGHT')continue;
      const word=page1.find(item=>item.text===marker);
      assert.ok(word,marker);
      assert.ok(Math.abs(word.xMin-x)<0.8,marker+' x '+word.xMin);
    }
    const fw=page1.find(item=>item.text==='FWLIST');
    const fwLine=page1.filter(word=>Math.abs(word.yMin-fw.yMin)<1);
    assert.ok(Math.abs(Math.min(...fwLine.map(word=>word.xMin))-oracle.positions.FWLIST)<0.6,
      'list box starts at the page margin');
    const maxRight=Math.max(...fwLine.map(word=>word.xMax));
    assert.ok(Math.abs(maxRight-oracle.positions.FWLIST_RIGHT)<1,
      'list box uses the full line width '+maxRight);
    const joined=pages.join(' ');
    for(const marker of oracle.markers)assert.ok(joined.includes(marker),'marker '+marker);
    const pageOf=marker=>pages.findIndex(page=>page.includes(marker))+1;
    assert.equal(pageOf('FILLER58'),2,'filler page');
    for(const letter of ['A','B','C','D','E','F'])
      assert.equal(pageOf('FWPAGE1'+letter),oracle.breakBoxPage,'atomic box '+letter);
    assert.equal(pageOf('FWNEXT'),oracle.breakNextPage,'text after box');

    const nobreak=oracle.nobreak;
    const filler=Array.from({length:nobreak.fillerLines},(_,i)=>
      String.raw`\noindent FILLER${String(i+1).padStart(2,'0')} filler line of the page break test.\par`).join('\n');
    const nb=['\\documentclass{exam}','\\usepackage[a4paper,margin=2cm]{geometry}','\\begin{document}',filler,
      '\\begin{EnvFullwidth}','BOXLINE one.','\\par\\vspace{'+nobreak.pad+'}','\\end{EnvFullwidth}',
      '\\noindent NEXTWORD following text.','\\end{document}',''].join('\n');
    writeFileSync(join(directory,'nb.tex'),nb);
    step9Compile(directory,'nb');
    const nbPages=step9Pages(directory,'nb');
    assert.equal(nbPages.findIndex(page=>page.includes('BOXLINE'))+1,nobreak.boxPage,
      '\\nobreak keeps the box on the new page with the next line');
    assert.equal(nbPages.findIndex(page=>page.includes('NEXTWORD'))+1,nobreak.nextPage);
    const off=['\\documentclass{exam}','\\usepackage[a4paper,margin=2cm]{geometry}','\\makeatletter',
      String.raw`\newenvironment{NoBreakOff}{\par\bigskip\vbox\bgroup\leftskip=0pt \rightskip=0pt\advance\linewidth\@totalleftmargin\@totalleftmargin=0pt}{\egroup}`,
      '\\makeatother','\\begin{document}',filler,
      '\\begin{NoBreakOff}','BOXLINE one.','\\par\\vspace{'+nobreak.pad+'}','\\end{NoBreakOff}',
      '\\noindent NEXTWORD following text.','\\end{document}',''].join('\n');
    writeFileSync(join(directory,'nb-off.tex'),off);
    step9Compile(directory,'nb-off');
    const offPages=step9Pages(directory,'nb-off');
    assert.equal(offPages.findIndex(page=>page.includes('BOXLINE'))+1,nobreak.controlBoxPage,
      'without \\nobreak the fitting box stays on the old page');
    assert.equal(offPages.findIndex(page=>page.includes('NEXTWORD'))+1,nobreak.controlNextPage);

    const source=readFileSync(fixture('step13-envfullwidth.tex'),'utf8');
    const imported=step9Import(source);
    const node=structuredClone(imported.nodes.find(item=>item.attrs?.latexEnvironment==='EnvFullwidth'));
    assert.ok(step13EditText(node,'FWTOPSTART',' 已编辑'));
    const block=serializeTextEnvironment(node,serialize);
    const edited=source.replace(node.attrs.environmentSource.source,block);
    assert.equal(edited.replace(block,node.attrs.environmentSource.source),source,
      'only the safe EnvFullwidth body changes');
    assert.ok(edited.includes('\\begin{questions}')&&
      edited.includes('\\begin{EnvFullwidth}\nFWLIST'),'list Raw kept');
    writeFileSync(join(directory,'fw-edit.tex'),edited);
    step9Compile(directory,'fw-edit');
    const editedPages=step9Pages(directory,'fw-edit');
    assert.equal(editedPages.length,oracle.pages,'edited page count');
    assert.ok(editedPages[0].includes('已编辑'),'edited box text');
    assert.ok(editedPages[0].includes('PARTB'),'list kept');
    assert.equal(editedPages.findIndex(page=>page.includes('FWNEXT'))+1,oracle.breakNextPage,
      'edited atomic page');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 13 vplace bbox ratio follows the memoir stretch argument',
  {skip:!haveXeLaTeX()||!havePdftotext()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2b-'));
  try{
    copyFileSync(fixture('step13-vplace.tex'),join(directory,'step13-vplace.tex'));
    step9Compile(directory,'step13-vplace');
    const oracle=step13Fixture.vplace;
    const pages=step9Pages(directory,'step13-vplace');
    assert.equal(pages.length,oracle.pages,'page count');
    const words=step13PdfWords(join(directory,'step13-vplace.pdf'));
    assert.equal(words.length,oracle.pages,'bbox pages');
    const wordOf=marker=>{
      const expected=oracle.words[marker];
      const word=words[expected.page-1].find(item=>item.text===marker);
      assert.ok(word,marker);
      assert.ok(Math.abs(word.yMin-expected.yMin)<0.8,marker+' yMin '+word.yMin);
      assert.ok(Math.abs(word.yMax-expected.yMax)<0.8,marker+' yMax '+word.yMax);
      return word;
    };
    for(const marker of Object.keys(oracle.words))wordOf(marker);
    const ratioFor=marker=>(wordOf(marker).yMin-oracle.margin-oracle.topskip)/
      (oracle.bottom-wordOf(marker).yMax);
    assert.ok(Math.abs(ratioFor('VP2START')-2)<0.08,'[2] ratio '+ratioFor('VP2START'));
    assert.ok(Math.abs(ratioFor('VP1START')-1)<0.08,'[1] ratio '+ratioFor('VP1START'));
    const before=wordOf('VPSURROUND').yMin-wordOf('VPTOPTEXT').yMax;
    const after=wordOf('VPBOTTOMTEXT').yMin-wordOf('VPSURROUND').yMax;
    assert.ok(before>after*1.8&&before<after*2.2,'surrounding ratio '+before/after);
    assert.ok(Math.abs(before/after-oracle.surroundRatio)<0.06,'recorded ratio');
    assert.ok(Math.abs(wordOf('VPDEFAULT').yMin-wordOf('VP1START').yMin)<0.6,
      'default ratio equals [1]');
    assert.ok(Math.abs(wordOf('VPNESTED').yMin-wordOf('VP2START').yMin)<1,
      'nested minipage keeps [2]');

    const source=readFileSync(fixture('step13-vplace.tex'),'utf8');
    const imported=step9Import(source);
    const node=structuredClone(imported.nodes.find(item=>item.attrs?.latexEnvironment==='vplace'));
    assert.ok(step13EditText(node,'VP2START',' 已编辑'));
    const block=serializeTextEnvironment(node,serialize);
    assert.ok(block.startsWith('\\begin{vplace}[2]'));
    const edited=source.replace(node.attrs.environmentSource.source,block);
    assert.ok(edited.includes('\\begin{vplace}\n'));
    assert.ok(edited.includes('\\begin{vplace}[2]'));
    assert.ok(edited.includes('\\begin{minipage}{0.6\\textwidth}'));
    writeFileSync(join(directory,'vp-edit.tex'),edited);
    step9Compile(directory,'vp-edit');
    const editedPages=step9Pages(directory,'vp-edit');
    assert.equal(editedPages.length,oracle.pages,'edited page count');
    assert.ok(editedPages[0].includes('已编辑'),'edited body text');
    const editedWords=step13PdfWords(join(directory,'vp-edit.pdf'));
    const editedWord=editedWords[0].find(word=>word.text==='VP2START');
    assert.ok(editedWord);
    assert.ok(Math.abs(editedWord.yMin-oracle.words.VP2START.yMin)<1,'edited ratio kept');
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('step 13 environment sources keep the recorded hashes',{skip:!haveXeLaTeX()},()=>{
  const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
  for(const [file,expected] of Object.entries(step13Fixture.fixtureSha256))
    assert.equal(sha(fixture(file)),expected,file+' fixture hash');
  for(const [file,record] of Object.entries(step13Fixture.provenance)){
    let path=existsSync(record.path)?record.path:null;
    if(!path)try{path=execFileSync('kpsewhich',[file],{encoding:'utf8'}).trim()||null;}catch{path=null;}
    if(!path&&existsSync(fixture('step13-'+file)))path=fixture('step13-'+file);
    if(!path&&existsSync(fixture('step12-'+file)))path=fixture('step12-'+file);
    if(!path&&record.note)continue;
    assert.ok(path,file+' located');
    if(path===record.path||path===fixture('step13-'+file)||path===fixture('step12-'+file))
      assert.equal(sha(path),record.sha256,file+' hash');
  }
});


// Step 14: one machine-checkable row for every one of the block's 108 IDs.
const step14Manifest=JSON.parse(readFileSync(fixture('step14-matrix.json'),'utf8'));
test('step 14 manifest accounts for exactly the 108 breakdown IDs',()=>{
  assert.deepEqual(step14Manifest.counts,{class:72,package:33,environment:3,total:108});
  const expected={
    class:new Map(classes.map(([id,name,options])=>[id,{name,options:options==='—'?null:options}])),
    package:new Map(packages.map(([id,name,options])=>[id,{name,options:options==='—'?null:options}])),
    environment:new Map(environments.map(([id,name])=>[id,{name,options:null}])),
  };
  const seen=new Set();
  for(const row of step14Manifest.rows){
    assert.ok(!seen.has(row.id),'duplicate '+row.id);
    seen.add(row.id);
    const want=expected[row.kind]?.get(row.id);
    assert.ok(want,row.id+' is a foreign or mistyped ID');
    assert.equal(row.name,want.name,row.id+' name');
    assert.equal(row.options,want.options,row.id+' exact options');
    assert.ok(['modeled','fragment-diagnosed','unresolved-diagnosed','missing-diagnosed']
      .includes(row.status),row.id+' status');
    for(const key of ['basis','capability','rawBoundary'])
      assert.ok(typeof row[key]==='string'&&row[key].trim().length>0,row.id+' '+key);
    assert.ok(Array.isArray(row.corpusPaths)&&row.corpusPaths.length>0,row.id+' corpus paths');
    assert.equal(new Set(row.corpusPaths).size,row.corpusPaths.length,row.id+' unique paths');
    for(const path of row.corpusPaths){
      assert.ok(!path.startsWith('/')&&!path.includes(String.fromCharCode(92))&&path.endsWith('.tex'),
        row.id+' relative corpus path '+path);
    }
  }
  for(const [kind,map] of Object.entries(expected))
    assert.deepEqual([...new Set(step14Manifest.rows.filter(r=>r.kind===kind).map(r=>r.id))].sort(),
      [...map.keys()].sort(),kind+' IDs');
  assert.deepEqual([...seen].sort(),
    [...classes,...packages,...environments].map(([id])=>id).sort(),'all 108 IDs');
  // Equivalent but textually different corpus rows stay separate records.
  for(const pair of [['D249','D254'],['D223','D228'],['P1058','P1059']]){
    const a=step14Manifest.rows.find(r=>r.id===pair[0]),b=step14Manifest.rows.find(r=>r.id===pair[1]);
    assert.ok(a&&b,pair.join('/')+' present');
    assert.notEqual(a.options,b.options,pair.join('/')+' options differ');
    assert.notEqual(a.rawBoundary,b.rawBoundary,pair.join('/')+' boundaries distinct');
  }
  // The three memoir syntax examples remain literal fragments, not controls.
  for(const [id,raw] of [['D058','...'],['D222','...*pt...'],['D233','twocolumn...']]){
    const row=step14Manifest.rows.find(r=>r.id===id);
    assert.equal(row.status,'fragment-diagnosed',id+' status');
    assert.equal(row.options,raw,id+' literal option');
    assert.equal(row.name,'memoir',id+' class');
    const source='\\documentclass['+raw+']{memoir}';
    assert.equal(classDeclaration(source).classOptionsRaw,raw,id+' bytes');
    assert.deepEqual(fragmentClassOptions(source),
      [{option:raw,reason:'Document fragment, not a compilable document.'}],id+' diagnosis');
  }
  // If the pinned corpus checkout is available, every recorded path resolves.
  const corpus=join(here,'..','..','lineae-corpus-535-20261119','data');
  if(existsSync(corpus))
    for(const row of step14Manifest.rows)
      for(const path of row.corpusPaths)
        assert.ok(existsSync(join(corpus,path)),row.id+' corpus file '+path);
});
