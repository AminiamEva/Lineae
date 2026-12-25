// 2A-10: one acceptance record per D/P/E row of block 2A, plus representative
// real-XeLaTeX fixtures. Records are derived from the audit tables, not copied.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {classDeclaration,counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {setTheoremSource,setRestatableSource} from '../apps/web/latex/theorem.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const readBreakdown=()=>readFileSync(join(here,'..','docs','xelatex-documentclass-audit','02-work-breakdown.md'),'utf8');
const breakdown=readBreakdown();
const block2A=breakdown.slice(breakdown.indexOf('### 块 2A'),breakdown.indexOf('### 块 2B'));
const table=(title,next)=>{
  const from=block2A.indexOf(title),to=next?block2A.indexOf(next,from):-1;
  return block2A.slice(from,to<0?undefined:to);
};
const rows=(text,id)=>[...text.matchAll(new RegExp('^\\| ('+id+') \\| `([^`]+)` \\| ([^|]+?) \\| \\d+ \\| \\d+ \\|$','gm'))]
  .map(([,key,name,options])=>[key,name,options.trim().replaceAll('`','')]);
const classes=rows(table('#### 文档类（35 项）','#### 宏包（8 项）'),'D\\d+');
const packages=rows(table('#### 宏包（8 项）','#### 环境（182 项）'),'P\\d+');
const environments=[...table('#### 环境（182 项）')
  .matchAll(/^\| (E\d+) \| `([^`]+)` \| \d+ \| \d+ \|$/gm)].map(([,id,name])=>[id,name]);
const useLine=([,name,options])=>'\\usepackage'+(options==='—'?'':'['+options+']')+'{'+name+'}';

const schema=new Schema({nodes:{doc:{content:'block*',attrs:{layoutPreamble:{default:''}}},text:{group:'inline'},
  paragraph:{group:'block',content:'inline*'},
  theoremBlock:{group:'block',content:'block*',attrs:{kind:{default:'theorem'},title:{default:null}}},
  label:{group:'inline',inline:true,atom:true,attrs:{key:{default:''}}}}});

test('block 2A has one acceptance record for each of its 225 D/P/E rows',()=>{
  assert.deepEqual([classes.length,packages.length,environments.length],[35,8,182]);
  for(const [id,name,options] of classes){
    const optionsRaw=options==='—'?null:options;
    const source='\\documentclass'+(optionsRaw?'['+optionsRaw+']':'')+'{'+name+'}';
    const declaration=classDeclaration(source);
    assert.equal(declaration.present,true,id);
    assert.equal(declaration.rawClassName,name,id);
    assert.equal(declaration.classOptionsRaw,optionsRaw,id);
    const profile=counterProfile(source);
    assert.equal(profile.className,name.toLowerCase(),id);
    assert.equal(profile.chapters,name==='amsbook',id);
    assert.equal(profile.theoremFamily,'amsthm',id);
  }
  for(const [id,name,options] of packages){
    const use=useLine([id,name,options]);
    const source='\\documentclass{article}\n'+use+'\n\\begin{document}\nEnglish 中文 mixed.\n\\end{document}';
    assert.ok(parseDocument(source).start.includes(use),id);
    const profile=counterProfile(source);
    if(name==='amsthm')assert.equal(profile.theoremFamily,'amsthm',id);
    if(name==='ntheorem')assert.equal(profile.theoremFamily,'ntheorem',id);
    if(name==='thmtools'){
      const probe=counterProfile('\\documentclass{article}\n'+use+
        '\n\\declaretheoremstyle[qed=\\blacksquare]{s}\\declaretheorem[style=s,name=Claim]{claim}'+
        '\n\\begin{document}\nx\n\\end{document}');
      assert.equal(probe.theorems.get('claim')?.style,'s',id);
      assert.equal(probe.theoremStyles.get('s')?.qed,'\\blacksquare',id);
    }
    if(name==='thm-restate'){
      const macros=setRestatableSource('\\begin{restatable}{theorem}{m}x\\end{restatable}');
      assert.equal(macros.get('m')?.kind,'theorem',id);
    }
  }
  for(const [id,name] of environments){
    const preamble='\\documentclass{article}\n\\usepackage{amsthm}\n'+
      (name==='proof'?'':'\\newtheorem{'+name+'}{Name}\n');
    setTheoremSource(preamble);
    const source='\\begin{'+name+'}\nBody.\n\\end{'+name+'}';
    const [node]=importBlocks(source);
    if(name==='restatable'){
      assert.equal(node?.type==='theoremBlock',false,id+' is a wrapper, not a plain name');
      continue;
    }
    assert.equal(node?.type,'theoremBlock',id);
    assert.equal(serialize(node).trimEnd(),source,id+' keeps its source bytes');
    const content=[{type:'theoremBlock',attrs:{kind:name},
      content:[{type:'paragraph',content:[{type:'label',attrs:{key:'k:'+id}}]}]}];
    const numbering=documentNumbers(schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:preamble},content}));
    assert.match(numbering.objects.get(0)?.heading??'',/Name|Proof/,id);
    const labels=numbering.labels.filter(item=>item.key==='k:'+id);
    if(name==='proof')assert.equal(labels[0]?.number??null,null,id);
    else{
      assert.equal(labels.length,1,id);
      assert.equal(labels[0].number,'1',id);
    }
  }
  setTheoremSource('');
});

const fixture=name=>join(here,'fixtures','xelatex-2a',name);
const haveXeLaTeX=()=>{try{execFileSync('xelatex',['--version'],{stdio:'ignore'});return true;}catch{return false;}};
const havePdftotext=()=>{try{execFileSync(pdftotextBinary(),['-v'],{stdio:'ignore'});return true;}catch{return false;}};
const pdfText=(directory,name)=>execFileSync(pdftotextBinary(),[name.replace(/\.tex$/,'.pdf'),'-'],{cwd:directory,encoding:'utf8'});

test('block 2A fixtures compile twice and keep AMS, CJK and ntheorem output',{skip:!haveXeLaTeX()},()=>{
  const directory=mkdtempSync(join(tmpdir(),'lineae-2a-'));
  const names=['amsart-theorems.tex','ctex-theorems.tex','ntheorem-symbol.tex'];
  try{
    for(const name of names)copyFileSync(fixture(name),join(directory,name));
    for(const name of names){
      for(let run=0;run<2;run++){
        const result=spawnSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name],
          {cwd:directory,encoding:'utf8'});
        assert.equal(result.status,0,name+' run '+(run+1)+'\n'+result.stdout+result.stderr);
      }
      assert.doesNotMatch(readFileSync(join(directory,name.replace(/\.tex$/,'.log')),'utf8'),
        /Undefined control sequence/,name);
    }
    if(havePdftotext()){
      const ams=pdfText(directory,'amsart-theorems.tex');
      assert.match(ams,/Theorem 1\.1 \(Euclid\)\./);
      assert.match(ams,/Lemma 1\.2\./);
      assert.match(ams,/Remark\./);
      assert.equal([...ams.matchAll(/Theorem 1\.3 \(Replay\)\./g)].length,2);
      assert.match(ams,/\(1\.1\)/);
      assert.match(ams,/\(A\.1\)/);
      assert.doesNotMatch(ams,/\?\?/);
      const ctex=pdfText(directory,'ctex-theorems.tex');
      assert.match(ctex,/Mixed/);
      assert.match(ctex,/Euclid/);
      assert.match(ctex,/prime/);
      assert.doesNotMatch(ctex,/\?\?/);
      const ntheorem=pdfText(directory,'ntheorem-symbol.tex');
      assert.match(ntheorem,/Satz 1\.1/);
      assert.match(ntheorem,/Beweis/);
      assert.match(ntheorem,/See Satz 1\.1\./);
    }
    const amsAux=readFileSync(join(directory,'amsart-theorems.aux'),'utf8');
    assert.match(amsAux,/\\newlabel\{thm:euclid\}\{\{1\.1\}/);
    assert.match(amsAux,/\\newlabel\{eq:appendix\}\{\{A\.1\}/);
    assert.match(readFileSync(join(directory,'ctex-theorems.aux'),'utf8'),/\\newlabel\{thm:cn\}\{\{1\.1\}/);
    assert.match(readFileSync(join(directory,'ntheorem-symbol.aux'),'utf8'),/\\newlabel\{satz:one\}/);
  }finally{
    rmSync(directory,{recursive:true,force:true});
  }
});
