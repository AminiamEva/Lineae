// Step 11 real XeLaTeX evidence. The model coordinates for textpos boxes are
// compared with pdftotext word boxes on odd/even, landscape, custom paper,
// twocolumn and multi-page samples. background pages=some is compared by the
// per-page ink it adds, and pagecolor by sampling each rendered page corner.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readOverlayProfile,textblockMetrics} from '../apps/web/latex/page-overlays.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const texBin=(()=>{try{return execFileSync('kpsewhich',['--var-value','SELFAUTOLOC'],{encoding:'utf8'}).trim()||null;}catch{return null;}})();
const tool=name=>{
  if(name==='pdftotext'||name==='pdffonts'||name==='pdfinfo')return popplerBinary(name);
  const candidate=texBin?join(texBin,process.platform==='win32'?name+'.exe':name):null;
  return candidate&&existsSync(candidate)?candidate:name;
};
const has=(command,args)=>{try{execFileSync(command,args,{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};
const available=has('xelatex',['--version'])&&has(tool('pdftotext'),['-v'])&&has(tool('pdftoppm'),['-v']);

function compile(source,dir,passes=2){
  writeFileSync(join(dir,'main.tex'),source,'utf8');
  for(let pass=0;pass<passes;pass++){
    execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error','main.tex'],{
      cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,
    });
  }
  return join(dir,'main.pdf');
}

function pageCount(pdf){
  const info=execFileSync(tool('pdfinfo'),[pdf],{encoding:'utf8'});
  return Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]??0);
}

function pageWords(pdf,page){
  const text=execFileSync(tool('pdftotext'),['-f',String(page+1),'-l',String(page+1),'-bbox',pdf,'-'],{encoding:'utf8'});
  return [...text.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(match=>({xMin:Number(match[1]),yMin:Number(match[2]),xMax:Number(match[3]),yMax:Number(match[4]),text:match[5]}));
}

function readPnm(path){
  const buffer=readFileSync(path);
  let offset=0;
  const tokens=[];
  while(tokens.length<4){
    while(buffer[offset]===0x23){while(buffer[offset]!==0x0a)offset++;offset++;}
    let token='';
    while(offset<buffer.length&&!/\s/.test(String.fromCharCode(buffer[offset])))token+=String.fromCharCode(buffer[offset++]);
    while(offset<buffer.length&&/\s/.test(String.fromCharCode(buffer[offset])))offset++;
    tokens.push(token);
  }
  const [magic,width,height,max]=tokens;
  return {magic,width:Number(width),height:Number(height),max:Number(max),offset,pixels:buffer};
}
function darkPixels(pgm){
  const image=readPnm(pgm);
  assert.equal(image.magic,'P5');
  let dark=0;
  for(let index=image.offset;index<image.offset+image.width*image.height;index++)if(image.pixels[index]<245)dark++;
  return dark;
}
function pixelAt(ppm,x,y){
  const image=readPnm(ppm);
  assert.equal(image.magic,'P6');
  const at=image.offset+(y*image.width+x)*3;
  return [image.pixels[at],image.pixels[at+1],image.pixels[at+2]];
}

function imported(source){
  const parsed=parseDocument(source);
  assert.ok(parsed,'fixture parses');
  const environmentDefinitions=loadEnvironmentDefinitions(parsed.start);
  const nodes=parsed.blocks.flatMap(block=>importBlocks(block,{engine:'xelatex',environmentDefinitions,documentClass:'article'}));
  return {parsed,nodes};
}

function modelTextblocks(source){
  const {parsed,nodes}=imported(source);
  const profile=readOverlayProfile(parsed.start);
  const typeset=typesetProfile(parsed.start,undefined,'xelatex');
  const geometry=typeset.geometry;
  assert.ok(geometry&&!geometry.diagnostics.length,'geometry resolves');
  const paperWidth=geometry.paperWidth/65536,paperHeight=geometry.paperHeight/65536;
  const blocks=[];
  const walk=node=>{
    if(node.type==='blockquote'&&node.attrs.latexEnvironment?.startsWith('textblock'))blocks.push(node);
    for(const child of node.content??[])if(typeof child==='object')walk(child);
  };
  nodes.forEach(walk);
  return blocks.map(node=>({
    text:node.content[0].content?.map(part=>part.text??'').join('')??'',
    metrics:textblockMetrics(node.attrs.environmentParameters,profile.textpos,paperWidth,paperHeight),
    source:serialize(node).trim(),
  }));
}

function assertTextblockCoords(source,expected,dir,label){
  const model=modelTextblocks(source);
  assert.equal(model.length,expected.length,label+' textblock count');
  const pdf=compile(source,dir,2);
  for(const [index,want] of expected.entries()){
    const block=model[index];
    assert.ok(block.metrics,label+' metrics');
    const words=pageWords(pdf,want.page);
    const word=words.find(candidate=>candidate.text===want.word);
    assert.ok(word,`${label} ${want.word} on page ${want.page+1}: ${words.map(w=>w.text).join(' ')}`);
    assert.ok(Math.abs(word.xMin-block.metrics.xPt)<2,
      `${label} ${want.word} x ${word.xMin} vs ${block.metrics.xPt}`);
    // The PDF glyph box rises slightly above the vbox top by the line's ascent.
    assert.ok(word.yMin>block.metrics.yPt-3&&word.yMin<block.metrics.yPt+3,
      `${label} ${want.word} y ${word.yMin} vs ${block.metrics.yPt}`);
  }
  return model;
}

test('XeLaTeX textpos absolute boxes keep paper coordinates across layouts',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-textpos-'));
  try{
    const twoside=String.raw`\documentclass[twoside]{article}
\usepackage[a4paper,margin=20mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
Page one.
\begin{textblock}{10}[0,0](4,2.5)
\noindent ZQODD
\end{textblock}
\newpage
Page two.
\begin{textblock}{10}[0,0](12,4)
\noindent ZQEVEN
\end{textblock}
\end{document}
`;
    assertTextblockCoords(twoside,[{word:'ZQODD',page:0},{word:'ZQEVEN',page:1}],dir,'twoside');
    // A local text edit inside the box compiles to the same paper coordinates.
    const edited=twoside.replace('ZQODD','ZQODD EDITED');
    const editedPdf=compile(edited,dir,2);
    assert.equal(pageCount(editedPdf),2,'edited textblock keeps the page order');
    const editedWords=pageWords(editedPdf,0);
    const base=editedWords.find(word=>word.text==='ZQODD');
    const added=editedWords.find(word=>word.text==='EDITED');
    assert.ok(base&&added,'edited textblock text is on page one');
    assert.ok(Math.abs(added.yMin-base.yMin)<.5,'edited text keeps the box baseline');
    assert.ok(added.xMin>base.xMax-1,'edited text stays in the same box');

    const landscape=String.raw`\documentclass{article}
\usepackage[a4paper,landscape,margin=20mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
Landscape page.
\begin{textblock}{8}[0,0](4,2.5)
\noindent ZQLAND
\end{textblock}
\end{document}
`;
    assertTextblockCoords(landscape,[{word:'ZQLAND',page:0}],dir,'landscape');

    const custom=String.raw`\documentclass{article}
\usepackage[paperwidth=120mm,paperheight=90mm,margin=8mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
Custom page.
\begin{textblock}{6}[0,0](2,1)
\noindent ZQCUSTOM
\end{textblock}
\end{document}
`;
    assertTextblockCoords(custom,[{word:'ZQCUSTOM',page:0}],dir,'custom-paper');

    const twocolumn=String.raw`\documentclass[twocolumn]{article}
\usepackage[a4paper,margin=15mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
Column text.
\begin{textblock}{10}[0,0](4,2.5)
\noindent ZQTWOCOL
\end{textblock}
\end{document}
`;
    assertTextblockCoords(twocolumn,[{word:'ZQTWOCOL',page:0}],dir,'twocolumn');

    const nested=String.raw`\documentclass{article}
\usepackage[a4paper,margin=20mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
\begin{titlepage}
Title page.
\begin{textblock}{10}[0,0](3,3)
\noindent ZQNESTED
\end{textblock}
\end{titlepage}
\end{document}
`;
    assertTextblockCoords(nested,[{word:'ZQNESTED',page:0}],dir,'nested-titlepage');

    const multipage=String.raw`\documentclass{article}
\usepackage[a4paper,margin=20mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
One.
\begin{textblock}{8}[0,0](2,2)
\noindent ZQPAGE1
\end{textblock}
\newpage
Two.
\newpage
Three.
\begin{textblock}{8}[0,0](6,7)
\noindent ZQPAGE3
\end{textblock}
\end{document}
`;
    assertTextblockCoords(multipage,[{word:'ZQPAGE1',page:0},{word:'ZQPAGE3',page:2}],dir,'multipage');
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('XeLaTeX background pages=some paints only marked pages',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-background-'));
  try{
    const source=readFileSync(join(here,'fixtures','background-step11.tex'),'utf8');
    const pdf=compile(source,dir,2);
    assert.equal(pageCount(pdf),4);
    for(let page=0;page<4;page++){
      execFileSync(tool('pdftoppm'),['-gray','-r','36','-f',String(page+1),'-l',String(page+1),pdf,join(dir,'bg')],{stdio:'ignore'});
    }
    const ink=[0,1,2,3].map(page=>darkPixels(join(dir,`bg-${page+1}.pgm`)));
    assert.ok(ink[0]>ink[1]*1.4,`page 1 marked (${ink[0]} vs ${ink[1]})`);
    assert.ok(ink[2]>ink[3]*1.4,`page 3 marked (${ink[2]} vs ${ink[3]})`);
    assert.ok(ink[1]<ink[0]&&ink[3]<ink[2],'unmarked pages carry no background object');
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('XeLaTeX pagecolor colours its pages and never bleeds to the next',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-pagecolor-'));
  try{
    const source=readFileSync(join(here,'fixtures','pagecolor-step11.tex'),'utf8');
    const pdf=compile(source,dir,2);
    assert.equal(pageCount(pdf),4);
    for(let page=0;page<4;page++){
      execFileSync(tool('pdftoppm'),['-r','36','-f',String(page+1),'-l',String(page+1),pdf,join(dir,'pc')],{stdio:'ignore'});
    }
    const corners=[0,1,2,3].map(page=>pixelAt(join(dir,`pc-${page+1}.ppm`),5,5));
    for(const [page,[r,g,b]] of corners.entries()){
      if(page<2)assert.ok(r>240&&g>220&&b<60,`page ${page+1} yellow ${r},${g},${b}`);
      else assert.ok(r>245&&g>245&&b>245,`page ${page+1} white ${r},${g},${b}`);
    }
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('textblock source round-trips parameters and overlay after a local edit',()=>{
  const source=readFileSync(join(here,'fixtures','textpos-step11.tex'),'utf8');
  const {nodes}=imported(source);
  const blocks=nodes.filter(node=>node.type==='blockquote'&&node.attrs.latexEnvironment?.startsWith('textblock'));
  assert.equal(blocks.length,2);
  const normalize=value=>value.replace(/\r\n/g,'\n').replace(/^\t/m,'');
  assert.equal(normalize(serialize(blocks[0]).trim()),String.raw`\begin{textblock}{10}[0,0](4,2.5)
\noindent MARK-ONE text
\end{textblock}`);
  blocks[0].content[0].content[0].text='Edited MARK-ONE text';
  const edited=normalize(serialize(blocks[0]).trim());
  assert.equal(edited,String.raw`\begin{textblock}{10}[0,0](4,2.5)
\noindent Edited MARK-ONE text
\end{textblock}`);
  assert.match(serialize(blocks[1]).trim(),/^\\begin\{textblock\}\{6\}\[0,0\]\(1,3\)/);
});
