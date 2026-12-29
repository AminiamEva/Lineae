import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImageBlock,serializeImage,imageBoxGeometry} from '../apps/web/latex/images.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const graphic='\\includegraphics{x}';
const caption='\\caption[short]{Long}';
const figure=(body,wrap=false)=>wrap?'\\begin{wrapfigure}{r}{2cm}\n'+body+'\n\\end{wrapfigure}':
  '\\begin{figure}\n'+body+'\n\\end{figure}';
const attrs=source=>parseImageBlock(source).attrs;
const edit=(source,changes)=>serializeImage({...attrs(source),...changes});
const table=tail=>'\\begin{table}\r\n\\begin{tabular}{cc}\r\nA & B \\\\\r\n\\end{tabular}\r\n'+tail+'\r\n\\end{table}';

function tableChange(body,changes){
  const text='\\begin{document}\n'+body+'\n\\end{document}\n';
  const doc={type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(text,doc);
  const after=structuredClone(doc);
  Object.assign(after.content[0].attrs,changes);
  const edits=richSourceChanges(projection,after);
  assert.ok(edits?.length);
  const result=edits.toReversed().reduce((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),text);
  const reopened=parseDocument(result).blocks.flatMap(importBlocks)[0];
  assert.equal(reopened.type,'table');
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  return [result,serialize(after.content[0])];
}

test('K16 add or remove a whole caption with short title',()=>{
  for(const wrap of [false,true]){
    const added=edit(figure(graphic,wrap),{captionEnabled:true,caption:'Long',captionShort:'short'});
    assert.ok(added.includes(caption));
    const removed=edit(added,{captionEnabled:false,caption:null,captionShort:null});
    assert.ok(!removed.includes('\\caption'));
    assert.ok(removed.includes(graphic));
  }
});
test('K17 newly inserted figure label follows its counter step',()=>{
  for(const wrap of [false,true]){
    const source=edit(figure(graphic,wrap),{caption:'Text',captionEnabled:true,label:'fig:X'});
    assert.match(source,/\\caption\{Text\}\s*\\label\{fig:X\}/);
  }
});
test('K18 caption controls survive source and reopen',()=>{
  for(const wrap of [false,true]){
    const source=figure(graphic+'\n'+caption+'\\label{fig:x}',wrap);
    assert.equal(attrs(edit(source,{captionEnabled:false})).caption,null);
    assert.equal(attrs(edit(source,{captionNumbered:false})).captionNumbered,false);
    const above=edit(source,{captionPosition:'above'});
    assert.equal(attrs(above).captionPosition,'above');
    assert.ok(above.includes(caption));
    assert.equal(attrs(edit(above,{captionPosition:'below'})).captionPosition,'below');
    assert.equal(attrs(edit(figure(graphic,wrap),{captionEnabled:true})).caption,'');
  }
});
test('K19 table caption preserves comments, empty short title and label trivia',()=>{
  const tail='\\caption % note\r\n [] {Long}\r\n\\label {tab:f}';
  for(const result of tableChange(table(tail),{caption:'New'}))assert.ok(result.includes(tail.replace('Long','New')));
  for(const result of tableChange(table(caption),{captionEnabled:false,caption:null}))assert.ok(!result.includes('\\caption'));
});
test('K20 label added to table with existing bottom caption follows it',()=>{
  for(const result of tableChange(table(caption),{label:'tab:f'}))
    assert.match(result,/\\caption\[short\]\{Long\}\s*\\label\{tab:f\}/);
});
test('K21 starred graphic defaults to clipping without inserting redundant keys',()=>{
  const source='\\includegraphics*[trim=1 2 3 4]{x}';
  assert.equal(attrs(source).clip,true);
  assert.equal(edit(source,{}),source);
  assert.equal(attrs(source.replace('trim','clip=false,trim')).clip,false);
});
test('K22 viewport and trim share one ordered crop setting',()=>{
  const width=options=>imageBoxGeometry(attrs('\\includegraphics['+options+']{x}'),{width:200,height:100}).width;
  const viewport='viewport=0 0 50 50',trim='trim=10 0 10 0';
  assert.equal(width(viewport+','+trim),width(trim));
  assert.equal(width(trim+','+viewport),width(viewport));
});
test('K23 width edits retain wrapped graphic decorations',()=>{
  const source=figure('\\reflectbox{'+graphic+'}',true);
  assert.equal(edit(source,{width:'3cm'}),source.replace('{x}','[width=3cm]{x}'));
});
test('K24 alignment environments remain the owner of figure alignment',()=>{
  for(const [env,align] of [['center','center'],['flushleft','left'],['flushright','right']]){
    const source=figure('\\begin{'+env+'}\n'+graphic+'\n\\end{'+env+'}');
    assert.equal(attrs(source).align,align);
    assert.equal(edit(source,{align:'right',centered:false}),source.replaceAll(env,'flushright'));
  }
});

test('K26 column edits retain the full span declaration on reopening',()=>{
  for(const first of ['\\multicolumn{2}{|c|}{X}','\\multicolumn{1}{r}{X} & Y',
    '\\multirow{2}{2cm}{X} & Y','\\multicolumn{2}{p{3cm}}{X}','\\multicolumn{2}{|c|}{\\multirow{2}{2cm}{X}}']){
    const second=first.includes('multirow')?(first.startsWith('\\multirow')?' & Z':' & '):'A & B';
    const body=['\\begin{tabular}{|l|l|}',first+' \\\\',second+' \\\\','\\end{tabular}'].join('\n');
    for(const result of tableChange(body,{columns:'|r|l|'})){
      assert.ok(result.includes('|r|l|'));
      assert.ok(result.includes(first),result);
    }
  }
});
test('K27 a rule argument ends at its brace even before a letter',()=>{
  for(const command of ['\\cline{1-1}','\\cmidrule{1-2}']){
    const source=['\\begin{tabular}{cc}','X & Y \\\\',command+'A & B \\\\','\\end{tabular}'].join('\n');
    const [node]=importBlocks(source);
    assert.equal(node.type,'table');
    assert.deepEqual(node.content[1].attrs.rules,[command]);
    assert.equal(node.content[1].content[0].content[0].content[0].text,'A');
    assert.ok(serialize(node).includes(command));
  }
});
