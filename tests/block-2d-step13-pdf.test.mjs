import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {bodyColorContext,colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const fixtures=resolve('tests/fixtures/chinese');
const have=(command,args)=>{
  try{execFileSync(command,args,{stdio:'ignore'});return true;}catch{return false;}
};
const ready=have('xelatex',['--version'])&&have(pdftotextBinary(),['-v']);
const run=(command,args,cwd)=>execFileSync(command,args,{cwd,encoding:'utf8',
  stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:32*1024*1024});
const decodeXml=text=>String(text).replace(/&lt;/g,'<').replace(/&gt;/g,'>')
  .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const attributes=source=>Object.fromEntries([...source.matchAll(/([A-Za-z]+)="([^"]*)"/g)]
  .map(match=>[match[1],match[2]]));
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
  return join(root,`${name}.pdf`);
}
function readTables(source){
  const parsed=parseDocument(source),definitions=loadEnvironmentDefinitions(parsed.start);
  let colors=colorContext(parsed.start,definitions.packages);
  return parsed.blocks.flatMap(block=>{
    const nodes=importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions,colors});
    colors=bodyColorContext(block,colors);
    return nodes;
  }).filter(node=>node.type==='table'&&node.attrs.threeparttable);
}
const find=(words,text)=>words.filter(word=>word.text===text)
  .sort((left,right)=>left.y-right.y||left.x-right.x)[0];
const bounds=words=>[
  Math.min(...words.map(word=>word.x)),
  Math.max(...words.map(word=>word.right)),
];

test('XeLaTeX threeparttable caption, body and notes share one measured width',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step13-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-threeparttable.tex'),'utf8');
    const pdf=compile(root,'threeparttable',source);
    run(pdftotextBinary(),['-bbox',pdf,join(root,'threeparttable.xhtml')],root);
    const pages=parseBbox(readFileSync(join(root,'threeparttable.xhtml'),'utf8'));
    assert.equal(pages.length,1);
    const words=pages[0].words;
    const caption=find(words,'Table');
    const cell=find(words,'中文单元格');
    const noteText=find(words,'第一条注释');
    const bodyCell=find(words,'Repeated');
    const noteLabel=words.filter(word=>word.text==='a'&&Math.abs(word.y-noteText.y)<3)
      .sort((left,right)=>left.x-right.x)[0];
    const bodyMarker=words.filter(word=>word.text==='a'&&word.x>bodyCell.x&&
      word.y>bodyCell.y-3&&word.y<bodyCell.y+3).sort((left,right)=>left.x-right.x)[0];
    assert.ok(caption&&cell&&noteText&&bodyCell&&noteLabel&&bodyMarker);
    const captionLine=words.filter(word=>Math.abs(word.y-caption.y)<1);
    const bodyWords=words.filter(word=>word.y>=cell.y-3&&word.y<noteText.y-3);
    const noteWords=words.filter(word=>word.y>=noteText.y-3&&word.y<noteText.y+60);
    const [captionLeft,captionRight]=bounds(captionLine);
    const [noteLeft,noteRight]=bounds(noteWords);
    const [,bodyRight]=bounds(bodyWords);
    // The measured width is the table body: caption and note text stay inside
    // the same left/right box.
    assert.ok(Math.abs(captionLeft-cell.x)<1.2);
    assert.ok(noteLeft>cell.x&&Math.abs(noteLeft-cell.x)<15.2);
    assert.ok(noteLabel.x>cell.x&&noteLabel.x<noteText.x);
    assert.ok(captionRight<=bodyRight+1.2);
    assert.ok(noteRight<=bodyRight+1.2);
    // A body \tnote marker and the matching note label are both superscript.
    assert.ok(bodyMarker.y<bodyCell.y-.4&&bodyMarker.h<bodyCell.h);
    assert.ok(noteLabel.y<noteText.y-.4&&noteLabel.h<noteText.h);
    assert.ok(Math.abs((bodyCell.y-bodyMarker.y)-(noteText.y-noteLabel.y))<.6);
    const tables=readTables(source);
    assert.equal(tables.length,1);
    const saved=tables[0].attrs.threeparttable;
    assert.equal(saved.body.environment,'tabular');
    assert.deepEqual(saved.tnotes.map(marker=>marker.label),['a','a','b']);
    assert.deepEqual(saved.notes.items.map(item=>item.label),['a','b']);

    // A cell and a note edit patch only their own source ranges and still
    // compile to the same measured box.
    const table=readTables(source)[0];
    table.content[0].content[0].content[0].content[0].text='改过的单元格';
    table.attrs.threeparttable.notes.items[0].text='改过的注释';
    const edited=serialize(table);
    assert.ok(edited);
    const full=source.replace(table.attrs.threeparttable.source,edited);
    const editedPdf=compile(root,'threeparttable-edited',full);
    run(pdftotextBinary(),['-bbox',editedPdf,join(root,'edited.xhtml')],root);
    const editedWords=parseBbox(readFileSync(join(root,'edited.xhtml'),'utf8'))[0].words;
    const editedCell=find(editedWords,'改过的单元格');
    const editedNote=find(editedWords,'改过的注释');
    assert.ok(editedCell&&editedNote);
    assert.ok(Math.abs(editedCell.x-cell.x)<.1);
    assert.ok(editedNote.x>editedCell.x);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX threeparttable tabularx target width bounds caption and notes',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step13-tabularx-'));
  try{
    const source=readFileSync(join(fixtures,'block-2d-threeparttable-tabularx.tex'),'utf8');
    const pdf=compile(root,'threeparttable-tabularx',source);
    run(pdftotextBinary(),['-bbox',pdf,join(root,'tabularx.xhtml')],root);
    const words=parseBbox(readFileSync(join(root,'tabularx.xhtml'),'utf8'))[0].words;
    const caption=find(words,'Table');
    const cell=find(words,'中文单元格');
    const noteText=find(words,'注释');
    const widthPt=240;
    assert.ok(caption&&cell&&noteText);
    const [captionLeft,captionRight]=bounds(words.filter(word=>Math.abs(word.y-caption.y)<1));
    const noteWords=words.filter(word=>word.y>=noteText.y-3&&word.y<noteText.y+60);
    const [noteLeft,noteRight]=bounds(noteWords);
    assert.ok(Math.abs(captionLeft-cell.x)<1.2);
    assert.ok(noteLeft>=cell.x-.2);
    assert.ok(Math.abs(captionRight-(cell.x+widthPt))<3);
    assert.ok(captionRight<=cell.x+widthPt+1);
    assert.ok(noteRight<=cell.x+widthPt+1);
    const saved=readTables(source)[0].attrs.threeparttable;
    assert.equal(saved.body.environment,'tabularx');
    assert.equal(saved.width.kind,'target');
    assert.ok(Math.abs(saved.width.px-240*96/72.27)<.0001);
    assert.deepEqual(saved.notes.width,saved.width);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('XeLaTeX threeparttable layouts, positions and float wrapper compile as authored',{
  skip:ready?false:'xelatex/poppler not available',
},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2d-step13-layouts-'));
  try{
    for(const name of ['block-2d-threeparttable-layouts','block-2d-threeparttable-positions','block-2d-threeparttable-float']){
      const source=readFileSync(join(fixtures,`${name}.tex`),'utf8');
      const pdf=compile(root,name,source);
      assert.ok(existsSync(pdf),name);
      const tables=readTables(source);
      assert.ok(tables.length,name);
      assert.ok(tables.every(table=>serialize(table)===table.attrs.threeparttable.source),name);
    }
    assert.deepEqual(readTables(readFileSync(join(fixtures,'block-2d-threeparttable-positions.tex'),'utf8'))
      .map(table=>table.attrs.threeparttable.position),['t','b','c']);
  }finally{rmSync(root,{recursive:true,force:true});}
});
