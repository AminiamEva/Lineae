import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {bodyColorContext,colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const fixtures=resolve('tests/fixtures/chinese');
const have=(command,args)=>{
  try{execFileSync(command,args,{stdio:'ignore'});return true;}catch{return false;}
};
const ready=have('xelatex',['--version'])&&have(pdftotextBinary(),['-v'])&&have('pdftocairo',['-v']);
const run=(command,args,cwd)=>execFileSync(command,args,{cwd,encoding:'utf8',
  stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:32*1024*1024});
const decodeXml=text=>String(text).replace(/&lt;/g,'<').replace(/&gt;/g,'>')
  .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const attributes=source=>Object.fromEntries([...source.matchAll(/([^\s=]+)="([^"]*)"/g)]
  .map(match=>[match[1],match[2]]));
const fillNone=attrs=>attrs.fill==='none'||/fill:none/.test(attrs.style??'');
const filledPaint=attrs=>attrs.fill&&attrs.fill!=='none'?'fill:'+attrs.fill:attrs.style??'';
const strokeWidth=attrs=>Number(attrs['stroke-width']??/stroke-width:([\d.]+)/.exec(attrs.style??'')?.[1]??0);
const strokeColor=attrs=>{
  const color=attrs.stroke??/stroke:(rgb\([^)]*\))/.exec(attrs.style??'')?.[1]??null;
  return color?color.replace(/\s+/g,''):null;
};
function parseBbox(xhtml){
  const pages=[];
  for(const page of xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)){
    const attrs=attributes(page[1]),words=[];
    for(const word of page[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)){
      const value=attributes(word[1]);
      words.push({text:decodeXml(word[2]),x:Number(value.xMin),y:Number(value.yMin),
        right:Number(value.xMax),bottom:Number(value.yMax)});
    }
    pages.push({width:Number(attrs.width),height:Number(attrs.height),words});
  }
  return pages;
}
function compile(root,name,source,{halt=true}={}){
  writeFileSync(join(root,`${name}.tex`),source);
  run('xelatex',['-interaction=nonstopmode',halt?'-halt-on-error':'-interaction=batchmode',`${name}.tex`],root);
  return join(root,`${name}.pdf`);
}
function strokes(pdf,page,root,name){
  const path=join(root,`${name}-${page}.svg`);
  run('pdftocairo',['-svg','-f',String(page),'-l',String(page),pdf,path],root);
  if(!existsSync(path))return {horizontal:[],vertical:[],filled:[]};
  const svg=readFileSync(path,'utf8'),horizontal=[],vertical=[],filled=[];
  for(const match of svg.matchAll(/<path\b([^>]*)\/>/g)){
    const attrs=attributes(match[1]);
    if(/fill:rgb\(\d/.test(filledPaint(attrs))&&!fillNone(attrs))filled.push(filledPaint(attrs));
    if(!fillNone(attrs)||!attrs.d||!attrs.transform)continue;
    const matrix=/matrix\(([^)]+)\)/.exec(attrs.transform);
    const line=/^M\s+(-?[\d.]+)\s+(-?[\d.]+)\s+L\s+(-?[\d.]+)\s+(-?[\d.]+)$/.exec(attrs.d.trim());
    if(!matrix||!line)continue;
    const [a,b,c,d,e,f]=matrix[1].split(',').map(Number);
    const [x1,y1,x2,y2]=line.slice(1).map(Number);
    const width=strokeWidth(attrs)*Math.abs(a);
    const color=strokeColor(attrs);
    const first={x:a*x1+c*y1+e,y:b*x1+d*y1+f},second={x:a*x2+c*y2+e,y:b*x2+d*y2+f};
    if(Math.abs(first.y-second.y)<.05)horizontal.push({x:Math.min(first.x,second.x),
      xMax:Math.max(first.x,second.x),y:first.y,width,color});
    else vertical.push({x:(first.x+second.x)/2,y:Math.min(first.y,second.y),
      yMax:Math.max(first.y,second.y),width,color});
  }
  return {horizontal:horizontal.sort((left,right)=>left.y-right.y||left.x-right.x),
    vertical:vertical.sort((left,right)=>left.x-right.x),filled};
}
const find=(words,text)=>words.filter(word=>word.text===text)
  .sort((left,right)=>left.y-right.y||left.x-right.x)[0];
function readTables(source){
  const parsed=parseDocument(source),definitions=loadEnvironmentDefinitions(parsed.start);
  let colors=colorContext(parsed.start,definitions.packages);
  return parsed.blocks.flatMap(block=>{
    const nodes=importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions,colors});
    colors=bodyColorContext(block,colors);
    return nodes;
  }).filter(node=>node.type==='table'&&node.attrs.tabu);
}

test('XeLaTeX tabu to matches the authored width',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step14-widths-'));
  try{
    const target=readFileSync(join(fixtures,'block-2d-tabu-target.tex'),'utf8');
    const targetPdf=compile(root,'tabu-target',target);
    run(pdftotextBinary(),['-bbox',targetPdf,join(root,'target.xhtml')],root);
    const targetWords=parseBbox(readFileSync(join(root,'target.xhtml'),'utf8'))[0].words;
    const rules=strokes(targetPdf,1,root,'tabu-target').horizontal;
    assert.equal(rules.length,2);
    const width=rules[0].xMax-rules[0].x;
    assert.ok(Math.abs(width-250*72/72.27)<1.2,`target width ${width}`);
    const first=targetWords.find(word=>word.text.startsWith('中文单元'));
    const second=find(targetWords,'English');
    assert.ok(first&&second&&second.x>first.x);
    const tables=readTables(target);
    assert.equal(tables.length,1);
    assert.equal(tables[0].attrs.tabu.tabuTargetMode,'to');
    assert.ok(Math.abs(tables[0].attrs.tabu.target.px-250*96/72.27)<.0001);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX tabu rowfont, extrarowsep/tabulinesep and coloured rule appear in the PDF',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step14-styles-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-tabu-styles.tex'),'utf8');
    const pdf=compile(root,'tabu-styles',source);
    run(pdftotextBinary(),['-bbox',pdf,join(root,'styles.xhtml')],root);
    const words=parseBbox(readFileSync(join(root,'styles.xhtml'),'utf8'))[0].words;
    const header=find(words,'Header'),chinese=find(words,'中文'),formula=find(words,'E');
    assert.ok(header&&chinese&&formula);
    const firstPitch=chinese.y-header.y,secondPitch=formula.y-chinese.y;
    assert.ok(firstPitch>18&&secondPitch>18,`pitches ${firstPitch} ${secondPitch}`);
    const svg=strokes(pdf,1,root,'tabu-styles');
    const red=svg.vertical.filter(rule=>/rgb\(100%,0%,0%\)/.test(rule.color??''));
    assert.equal(red.length,3);
    assert.ok(red.every(rule=>Math.abs(rule.width-2*72/72.27)<.05));
    const markup=run('pdftohtml',['-xml','-i','-stdout',pdf],root);
    assert.match(markup,/<b>Header A<\/b>/);
    const table=readTables(source)[0];
    assert.ok(Math.abs(table.attrs.tabu.tabuSpacing.extrarowheight-96/25.4)<.001);
    assert.ok(Math.abs(table.attrs.tabu.tabuSpacing.above-6*96/72.27)<.0001);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX longtabu paginates on row boundaries',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step14-longtabu-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-tabu-longtabu.tex'),'utf8');
    const pdf=compile(root,'tabu-longtabu',source);
    run(pdftotextBinary(),['-bbox',pdf,join(root,'longtabu.xhtml')],root);
    const pages=parseBbox(readFileSync(join(root,'longtabu.xhtml'),'utf8'));
    assert.ok(pages.length>=2);
    const labels=pages.map(page=>page.words.map(word=>word.text).filter(text=>/^R\d\d$/.test(text)));
    assert.equal(labels.flat().length,50);
    assert.deepEqual([...new Set(labels.flat())].sort(),Array.from({length:50},(_,index)=>
      'R'+String(index+1).padStart(2,'0')).sort());
    assert.ok(labels.every(page=>page.length>0));
    assert.ok(labels[0].includes('R01')&&labels.at(-1).includes('R50'));
    const rules=pages.map((page,index)=>strokes(pdf,index+1,root,'tabu-longtabu').horizontal);
    assert.ok(rules.every(page=>page.length>=2));
    const table=readTables(source)[0];
    assert.equal(table.attrs.tabu.long,true);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX tabu compile and rendering limits keep the affected tables Raw',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step14-limits-'));
  try{
    for(const name of ['block-2d-tabu-negative','block-2d-tabu-spread-x','block-2d-tabu-longtabu-x']){
      const source=readFileSync(join(fixtures,`${name}.tex`),'utf8');
      let rejected=false;
      try{compile(root,name,source);}catch{rejected=true;}
      // CI TeX Live rejects these tabu combinations. Some local tabu builds accept
      // the same source; the editor must still keep the table Raw either way.
      if(process.env.GITHUB_ACTIONS)assert.equal(rejected,true,name);
      assert.equal(readNodes(source)[0].type,'raw',name);
    }
    const spread=readFileSync(join(fixtures,'block-2d-tabu-spread.tex'),'utf8');
    const spreadPdf=compile(root,'tabu-spread',spread);
    const spreadRules=strokes(spreadPdf,1,root,'tabu-spread').horizontal;
    assert.equal(spreadRules.length,4);
    const spreadWidths=spreadRules.map(rule=>rule.xMax-rule.x);
    assert.ok(spreadWidths.every(width=>Math.abs(width-spreadWidths[0])<.01),
      'tabu v2.9 ignores spread without X columns');
    assert.deepEqual(readNodes(spread).map(node=>node.type),['table','table']);

    const vertical=readFileSync(join(fixtures,'block-2d-tabu-vertical.tex'),'utf8');    const verticalPdf=compile(root,'tabu-vertical',vertical);
    run(pdftotextBinary(),['-bbox',verticalPdf,join(root,'vertical.xhtml')],root);
    const words=parseBbox(readFileSync(join(root,'vertical.xhtml'),'utf8'))[0].words;
    const top=find(words,'Top'),middle=find(words,'Middle'),bottom=find(words,'Bottom');
    assert.ok(top&&middle&&bottom);
    assert.ok(Math.abs(middle.y-top.y)<2&&Math.abs(bottom.y-top.y)<2,
      'tabu v2.9 renders m/b at the top');
    assert.equal(readNodes(vertical)[0].type,'raw');

    const rowcolor=readFileSync(join(fixtures,'block-2d-tabu-rowcolor.tex'),'utf8');
    const rowPdf=compile(root,'tabu-rowcolor',rowcolor);
    const filled=strokes(rowPdf,1,root,'tabu-rowcolor').filled;
    assert.equal(filled.some(style=>/94\.0|240,240,200/.test(style)),false);
    assert.equal(readNodes(rowcolor)[0].type,'raw');
  }finally{rmSync(root,{recursive:true,force:true});}
});

function readNodes(source){
  const parsed=parseDocument(source),definitions=loadEnvironmentDefinitions(parsed.start);
  let colors=colorContext(parsed.start,definitions.packages);
  return parsed.blocks.flatMap(block=>{
    const nodes=importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions,colors});
    colors=bodyColorContext(block,colors);
    return nodes;
  });
}

