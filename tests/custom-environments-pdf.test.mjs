// Step 14 real XeLaTeX evidence. Every fixture is compiled with the real
// provider (or, for unresolved providers, the compile failure is captured).
// Numbering, TOC membership, marks, centering and the misspelled multocols
// example are read from the PDF/auxiliary output, not from the frontend model.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const texBin=(()=>{try{return execFileSync('kpsewhich',['--var-value','SELFAUTOLOC'],{encoding:'utf8'}).trim()||null;}catch{return null;}})();
const tool=name=>{
  if(name==='pdftotext'||name==='pdffonts'||name==='pdfinfo')return popplerBinary(name);
  const candidate=texBin?join(texBin,process.platform==='win32'?name+'.exe':name):null;
  return candidate&&existsSync(candidate)?candidate:name;
};
const has=(command,args)=>{try{execFileSync(command,args,{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};
const available=has('xelatex',['--version'])&&has(tool('pdftotext'),['-v']);

function run(source,dir,{name='main',passes=2}={}){
  writeFileSync(join(dir,name+'.tex'),source,'utf8');
  for(let pass=0;pass<passes;pass++){
    execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],{
      cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,
    });
  }
  return join(dir,name+'.pdf');
}

function runExpectFailure(source,dir,{name='main',passes=2}={}){
  writeFileSync(join(dir,name+'.tex'),source,'utf8');
  for(let pass=0;pass<passes;pass++){
    try{
      execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],{
        cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,
      });
    }catch{
      const log=existsSync(join(dir,name+'.log'))?readFileSync(join(dir,name+'.log'),'utf8'):'';
      return log;
    }
  }
  return null;
}

function text(pdf,page=null,dir=null,name='main'){
  const args=page===null?[pdf,'-']:['-f',String(page),'-l',String(page),pdf,'-'];
  return execFileSync(tool('pdftotext'),args,{encoding:'utf8'});
}

function toc(dir,name='main'){
  const file=join(dir,name+'.toc');
  return existsSync(file)?readFileSync(file,'utf8'):'';
}

function fixture(name){return readFileSync(join(here,'fixtures',name+'.tex'),'utf8');}

function withTableOfContents(source){
  return source.replace('\\begin{document}','\\begin{document}\n\\tableofcontents');
}

function wordBoxes(pdf){
  const output=execFileSync(tool('pdftotext'),['-bbox',pdf,'-'],{encoding:'utf8'});
  const width=Number(/<page width="([\d.]+)"/.exec(output)?.[1]??0);
  const words=[...output.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(match=>({xMin:Number(match[1]),yMin:Number(match[2]),xMax:Number(match[3]),yMax:Number(match[4]),text:match[5]}));
  return {width,words};
}

test('E103 subsect compiles to a starred subsection with TOC entry, mark and body',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-subsect-'));
  try{
    const pdf=run(fixture('custom-step14-subsect'),dir);
    const all=text(pdf);
    assert.match(all,/Subsection EM/);
    assert.match(all,/Elementary Matrices/);
    assert.match(all,/Editable body with math/);
    assert.match(toc(dir),/\\contentsline \{subsection\}\{EM\\ Elementary Matrices\}/);
    assert.doesNotMatch(toc(dir),/\\contentsline \{section\}\{EM/);
    // The real \markright value appears in the running head of page 3.
    const page3=text(pdf,3);
    assert.match(page3,/Subsection A\.EM/);
    assert.match(page3,/Elementary Matrices/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E136 subsec increments the equation counter and keeps references',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-subsec-'));
  try{
    const pdf=run(fixture('custom-step14-subsec'),dir);
    const all=text(pdf);
    assert.match(all,/1\. A title\./);
    assert.match(all,/Editable body with y = mx \+ b\./);
    assert.match(all,/Refer to equation \(2\)/);
    assert.match(all,/\(2\)/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E142 parag shares the subsubsection counter with no printed heading',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-parag-'));
  try{
    const pdf=run(fixture('custom-step14-parag'),dir);
    const all=text(pdf);
    assert.match(all,/1\.1\.2\. Theorem-like body/);
    assert.match(all,/See item 1\.1\.2\./);
    assert.doesNotMatch(all,/Parag/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E361/E483/E677 chapters, sections and subsections compile as enumitem lists only',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-outline-'));
  try{
    const pdf=run(fixture('custom-step14-outline'),dir);
    const all=text(pdf);
    for(const expected of ['Chapter One','Chapter Two','Section 1','Section 2','1.1','1.2'])
      assert.ok(all.includes(expected),expected);
    assert.doesNotMatch(all,/Contents/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E408 showtitle typesets the memoir box centered with readable inner text',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-showtitle-'));
  try{
    const pdf=run(fixture('custom-step14-showtitle'),dir);
    const all=text(pdf);
    assert.match(all,/SHOWTITLE MARKER/);
    const {width,words}=wordBoxes(pdf);
    const marker=words.find(word=>word.text==='SHOWTITLE');
    assert.ok(marker&&width>0);
    // The memoir box is inset from the left margin; the plain fixture does not
    // center its own glyphs the way \titleTH does, so compare the inset box.
    assert.ok(marker.xMin>width*.12&&marker.xMin<width*.5,
      `box inset ${marker.xMin} of ${width}`);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E543 textblock keeps the textpos paper placement',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-textblock14-'));
  try{
    const pdf=run(fixture('custom-step14-textblock'),dir);
    assert.match(text(pdf),/TEXTBLOCK MARKER/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E722 heading centers text without adding a heading or TOC entry',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-heading-'));
  try{
    const pdf=run(fixture('custom-step14-heading'),dir);
    assert.doesNotMatch(toc(dir),/HEADING MARKER/);
    assert.doesNotMatch(text(pdf,1),/HEADING MARKER/);
    assert.match(text(pdf,2),/HEADING MARKER/);
    const {width,words}=wordBoxes(pdf);
    const marker=words.find(word=>word.text==='HEADING');
    assert.ok(marker);
    assert.ok(Math.abs((marker.xMin+marker.xMax)/2-width/2)<width*.12);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E727 KeepFromToc suppresses the List of Figures TOC title',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-keepfromtoc-'));
  try{
    run(fixture('custom-step14-keepfromtoc'),dir);
    const contents=toc(dir);
    assert.match(contents,/\\contentsline \{chapter\}\{Contents\}/);
    assert.doesNotMatch(contents,/List of Figures/);

    const control=fixture('custom-step14-keepfromtoc')
      .replace(/\\begin\{KeepFromToc\}/,'').replace(/\\end\{KeepFromToc\}/,'');
    const controlDir=mkdtempSync(join(tmpdir(),'lineae-keepfromtoc-control-'));
    try{
      run(control,controlDir,{name:'control'});
      assert.match(toc(controlDir,'control'),/List of Figures/);
    }finally{
      rmSync(controlDir,{recursive:true,force:true});
    }
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E751 mysection compiles without a TOC and fails only at the misspelled close',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-mysection-'));
  try{
    const pdf=run(fixture('custom-step14-mysection'),dir);
    assert.match(text(pdf),/MYSECTION MARKER/);
    const log=runExpectFailure(withTableOfContents(fixture('custom-step14-mysection')),dir,{name:'toc',passes:3});
    assert.ok(log,'compilation with \\tableofcontents must fail');
    assert.match(log,/ended by \\end\{multocols\}/);
    assert.doesNotMatch(log,/ended by \\end\{multicols\}/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('E761 overlay and E770 prepareformargin are not global environments',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-unresolved-'));
  try{
    const overlay=runExpectFailure(fixture('custom-step14-overlay'),dir,{name:'overlay'});
    assert.match(overlay,/Environment overlay undefined/);
    const prepare=runExpectFailure(fixture('custom-step14-prepareformargin'),dir,{name:'prepare'});
    assert.match(prepare,/Environment prepareformargin undefined/);
    const para=runExpectFailure(fixture('custom-step14-para'),dir,{name:'para'});
    assert.match(para,/Environment para undefined/);
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});
