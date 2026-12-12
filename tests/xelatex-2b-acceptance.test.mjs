// 2B steps 1-5: the block inventory, lossless class/package option views, the
// memoir fragment diagnostics, definition ownership, the KOMA/memoir page
// register model and the KOMA heading/parskip/numbering/titlepage semantics.
// Later steps extend this file; every D/P/E row of the breakdown is accounted
// for here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {classDeclaration,counterProfile,fragmentClassOptions} from '../apps/web/latex/counter-profile.mjs';
import {headingOutline} from '../apps/web/latex/heading-numbering.mjs';
import {buildTocModel} from '../apps/web/latex/toc-model.mjs';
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
// Xpdf's pdftotext -v exits 99; only a missing binary counts as unavailable.
const pdftotext=(()=>{try{
  const binary=join(execFileSync('kpsewhich',['--var-value','SELFAUTOLOC'],{encoding:'utf8'}).trim(),
    process.platform==='win32'?'pdftotext.exe':'pdftotext');
  return existsSync(binary)?binary:'pdftotext';
}catch{return 'pdftotext';}})();
const havePdftotext=()=>{try{execFileSync(pdftotext,['-v'],{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};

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
const komaFixture=JSON.parse(readFileSync(fixture('step5-koma.json'),'utf8'));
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
      for(const key of ['twoside','twocol','tw','th','odem','edem','tm','hh','hs','fs','mpw','mps','cs','ts','bs','pi'])
        assert.equal(record[key],oracle[id][key],id+' '+key);
      assert.equal(record.paper,oracle[id].paper,id+' paper');
      assert.equal(record.fsize,oracle[id].fsize,id+' fsize');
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
