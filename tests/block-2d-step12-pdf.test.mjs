import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {bodyColorContext,colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {parseColumnTable} from '../apps/web/latex/tabularx.mjs';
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
function parseBbox(xhtml){
  const pages=[];
  for(const page of xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)){
    const attrs=attributes(page[1]),words=[];
    for(const word of page[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)){
      const value=attributes(word[1]);
      words.push({text:decodeXml(word[2]),x:Number(value.xMin),y:Number(value.yMin),
        right:Number(value.xMax),bottom:Number(value.yMax),h:Number(value.yMax)-Number(value.yMin)});
    }
    pages.push({width:Number(attrs.width),height:Number(attrs.height),words});
  }
  return pages;
}
function compile(root,name,source){
  writeFileSync(join(root,`${name}.tex`),source);
  run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  return {pdf:join(root,`${name}.pdf`),log:readFileSync(join(root,`${name}.log`),'utf8')};
}
function svgGlyphs(root,name,page=1){
  const path=join(root,`${name}-${page}.svg`);
  run('pdftocairo',['-svg','-f',String(page),'-l',String(page),join(root,`${name}.pdf`),path],root);
  const svg=readFileSync(path,'utf8');
  return [...svg.matchAll(/<use xlink:href="#([^"]+)" x="([-\d.]+)" y="([-\d.]+)"\/>/g)]
    .map(match=>({x:Number(match[2]),y:Number(match[3])}));
}
function relativeCells(source){
  const parsed=parseDocument(source),definitions=loadEnvironmentDefinitions(parsed.start);
  let colors=colorContext(parsed.start,definitions.packages);
  return parsed.blocks.flatMap(block=>{
    const nodes=importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions,colors});
    colors=bodyColorContext(block,colors);
    return nodes;
  }).filter(node=>node.type==='table');
}
const tableSource=block=>{
  const start=block.indexOf('\\begin{tabular}'),end=block.lastIndexOf('\\end{tabular}');
  return end>start?block.slice(start,end+'\\end{tabular}'.length):null;
};

test('XeLaTeX dcolumn anchors, negative entries and empty cells agree',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step12-dcolumn-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-dcolumn.tex'),'utf8');
    const {pdf}=compile(root,'dcolumn',source);
    run(pdftotextBinary(),['-bbox',pdf,join(root,'dcolumn.xhtml')],root);
    const pages=parseBbox(readFileSync(join(root,'dcolumn.xhtml'),'utf8'));
    assert.equal(pages.length,1);
    const glyphs=svgGlyphs(root,'dcolumn');
    const anchors=[];
    for(const word of pages[0].words){
      if(word.y>pages[0].height/2||word.h<7||!/^[-\u2212]?[.,]?\d+(?:[.,]\d+)?$/.test(word.text))continue;
      const row=glyphs.filter(glyph=>glyph.y>=word.y-.5&&glyph.y<=word.bottom+.5&&
        glyph.x>=word.x-1&&glyph.x<=word.right+1).sort((left,right)=>left.x-right.x);
      if(row.length!==word.text.length)continue;
      const index=word.text.search(/[.,]/);
      anchors.push({text:word.text,x:word.x,right:word.right,
        anchor:index>=0?row[index].x:word.right});
    }
    const groups=[];
    for(const entry of anchors){
      let group=groups.find(item=>Math.abs(item.anchor-entry.anchor)<1.2);
      if(!group){group={anchor:entry.anchor,entries:[]};groups.push(group);}
      group.entries.push(entry);
    }
    groups.sort((left,right)=>left.anchor-right.anchor);
    assert.equal(groups.length,3);
    for(const group of groups){
      assert.ok(group.entries.length>=6);
      assert.ok(Math.max(...group.entries.map(entry=>entry.anchor))-
        Math.min(...group.entries.map(entry=>entry.anchor))<.55);
      assert.ok(group.entries.some(entry=>/[-\u2212]12\.3/.test(entry.text)));
      assert.ok(group.entries.some(entry=>entry.text==='.4'));
    }
    assert.ok(!anchors.some(entry=>entry.text==='0'));

    const block=parseDocument(source).blocks.find(value=>value.includes('\\begin{tabular}'));
    const parsed=parseColumnTable(tableSource(block),'tabular',{standard:true,dcolumn:true});
    assert.deepEqual(parsed.metadata.specs.map(spec=>[spec.type,spec.decimal?.mode??null,
      spec.decimal?.places??null,spec.decimal?.left??null,spec.decimal?.right??null]),[
      ['l',null,null,null,null],
      ['D','center',null,null,null],
      ['D','right',2,null,null],
      ['D','fixed',null,5,1],
    ]);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX delarray t/b/c boxes and empty delimiters keep their vertical contract',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step12-delarray-'));
  try{
    const probe=String.raw`\documentclass{article}
\usepackage{delarray}
\begin{document}
\setbox0=\hbox{\begin{tabular}[t]({cc}) A&B\\C&D\end{tabular}}\typeout{LIENAE t ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{tabular}[c]({cc}) A&B\\C&D\end{tabular}}\typeout{LIENAE c ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{tabular}[b]({cc}) A&B\\C&D\end{tabular}}\typeout{LIENAE b ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{tabular}[t].{cc}) A&B\\C&D\end{tabular}}\typeout{LIENAE leftempty ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{tabular}[t]({cc}.) A&B\\C&D\end{tabular}}\typeout{LIENAE rightempty ht=\the\ht0 dp=\the\dp0}
\end{document}
`;
    const {log}=compile(root,'delarray',probe);
    const measure=name=>{
      const match=new RegExp(`LIENAE ${name} ht=([\\d.]+)ptdp=([\\d.]+)pt`).exec(log);
      assert.ok(match,`missing ${name} probe`);
      return {height:Number(match[1]),depth:Number(match[2])};
    };
    const top=measure('t'),center=measure('c'),bottom=measure('b');
    assert.ok(top.depth>top.height*1.5);
    assert.ok(bottom.height>bottom.depth*3);
    assert.ok(center.height>top.height&&center.depth<top.depth&&Math.abs(center.height-center.depth)<6);
    const leftempty=measure('leftempty'),rightempty=measure('rightempty');
    assert.ok(Math.abs(leftempty.height-top.height)<.01&&Math.abs(leftempty.depth-top.depth)<.01);
    assert.ok(Math.abs(rightempty.height-top.height)<.01&&Math.abs(rightempty.depth-top.depth)<.01);

    const source=readFileSync(join(fixtures,'block-2d-delarray.tex'),'utf8');
    const tables=relativeCells(source);
    assert.deepEqual(tables.map(table=>table.attrs.tabularx.delimiters),[
      {left:'(',right:')',position:'t'},
      {left:'[',right:']',position:'c'},
      {left:'\\{',right:'\\}',position:'b'},
      {left:'.',right:')',position:'t'},
      {left:'(',right:'.',position:'t'},
    ]);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX collcell fbox bounds match the known display macro',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step12-collcell-'));
  try{
    const probe=String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\begin{document}
\setbox0=\hbox{\fbox{English cell}}\typeout{LIENAE fbox wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{English cell}\typeout{LIENAE text wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\end{document}
`;
    const {log}=compile(root,'collcell-probe',probe);
    const read=name=>{
      const match=new RegExp(`LIENAE ${name} wd=([\\d.]+)ptht=([\\d.]+)ptdp=([\\d.]+)pt`).exec(log);
      assert.ok(match,`missing ${name} probe`);
      return {width:Number(match[1]),height:Number(match[2]),depth:Number(match[3])};
    };
    const fbox=read('fbox'),text=read('text');
    assert.ok(Math.abs(fbox.width-text.width-2*(3+.4))<.01);
    assert.ok(Math.abs(fbox.height-text.height-(3+.4))<.01);
    assert.ok(Math.abs(fbox.depth-text.depth-(3+.4))<.01);

    const source=readFileSync(join(fixtures,'block-2d-collcell.tex'),'utf8');
    const {pdf}=compile(root,'collcell',source);
    run('pdftocairo',['-svg','-f','1','-l','1',pdf,join(root,'collcell-1.svg')],root);
    const svg=readFileSync(join(root,'collcell-1.svg'),'utf8');
    const horizontal=[],vertical=[];
    for(const match of svg.matchAll(/<path\b([^>]*)\/>/g)){
      const attrs=attributes(match[1]);
      if(!fillNone(attrs)||!attrs.d||!attrs.transform)continue;
      const matrix=/matrix\(([^)]+)\)/.exec(attrs.transform),d=/^M\s+(-?[\d.]+)\s+(-?[\d.]+)\s+L\s+(-?[\d.]+)\s+(-?[\d.]+)$/.exec(attrs.d.trim());
      if(!matrix||!d)continue;
      const [a,b,c,d0,e,f]=matrix[1].split(',').map(Number);
      const [x1,y1,x2,y2]=d.slice(1).map(Number);
      const y1t=b*x1+d0*y1+f,y2t=b*x2+d0*y2+f;
      if(Math.abs(y1t-y2t)>.001)vertical.push({x:a*x1+c*y1+e});
      else horizontal.push({y:y1t,x:a*x1+c*y1+e,xMax:a*x2+c*y2+e});
    }
    assert.ok(horizontal.length>=2&&vertical.length>=2);
    const box={width:horizontal[0].xMax-horizontal[0].x,
      height:Math.abs(horizontal[1].y-horizontal[0].y)};
    assert.ok(Math.abs(box.width-fbox.width)<.45);
    assert.ok(Math.abs(box.height-(fbox.height+fbox.depth))<.5);

    const tables=relativeCells(source);
    assert.deepEqual(tables[0].attrs.tabularx.specs.map(spec=>spec.collect?.macro),
      [undefined,'fbox','textbf']);
    assert.equal(tables[1].content[0].content[1].attrs.tblrStyle.collectBox.macro,'fbox');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX delarray array display math keeps the math cells and delimiters',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step12-array-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-delarray-array.tex'),'utf8');
    const {pdf}=compile(root,'delarray-array',source);
    assert.ok(existsSync(pdf));
    const tables=relativeCells(source);
    assert.equal(tables.length,1);
    assert.deepEqual(tables[0].attrs.tabularx.delimiters,{left:'(',right:')',position:'t'});
    assert.deepEqual(tables[0].content.map(row=>row.content.map(cell=>cell.content[0].content[0].type)),
      [['math','math'],['math','math']]);
  }finally{rmSync(root,{recursive:true,force:true});}
});
