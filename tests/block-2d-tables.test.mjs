import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {bodyColorContext,colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges,sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {insertTableSourceColumn,parseColumnTable,removeTableSourceColumn} from '../apps/web/latex/tabularx.mjs';

const fixture=readFileSync(new URL('./fixtures/chinese/block-2d-baseline.tex',import.meta.url),'utf8');
const loadFixture=name=>readFileSync(new URL('./fixtures/chinese/'+name+'.tex',import.meta.url),'utf8');
const readBlocks=source=>{
  const parsed=parseDocument(source);
  const environmentDefinitions=loadEnvironmentDefinitions(parsed.start);
  let colors=colorContext(parsed.start,environmentDefinitions.packages);
  return parsed.blocks.flatMap(block=>{
    const nodes=importBlocks(block,{engine:'xelatex',environmentDefinitions,colors});
    colors=bodyColorContext(block,colors);
    return nodes;
  });
};
const readTable=source=>{
  const nodes=readBlocks(source);
  const table=nodes.find(node=>node.type==='table');
  assert.ok(table?.attrs.tabularx);
  return {doc:{type:'doc',content:nodes},table};
};

const scrguideClass=process.env.LINEAE_SCRGUIDE_CLASS;
test('a terminal table caption edit preserves the authored table with an empty typing paragraph',()=>{
  const source=String.raw`\documentclass{article}
\begin{document}
\begin{table}[htbp]
\centering
\caption{对照 $R_1$}
\begin{tabular}{cc}
电阻 & 电容 \\
$R_1$ & $C_2$
\end{tabular}
\end{table}
\end{document}`;
  const [table]=readBlocks(source);
  const doc={type:'doc',content:[table,{type:'paragraph'}]};
  const projection=sourceProjection(source,doc);
  assert.ok(projection);
  table.attrs.caption+='补充说明。';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('对照 $R_1$','对照 $R_1$补充说明。'));
});

test('a local table note and partial rule survive editing a multiline spanning header',()=>{
  const source=[
    '\\documentclass{article}','\\begin{document}','\\begin{table}[htbp]','  \\centering',
    '  \\caption{Groups}','  \\begin{tabular}{|l|cc|}','    \\hline',
    '    \\rule{0pt}{3ex}\\textbf{Space}',
    '      & \\multicolumn{2}{c|}{Integers $\\mathbb{Z}$}\\\\',
    '    \\cline{2-3}','      & $H^0$ & $H^1$\\\\','    \\hline','  \\end{tabular}',
    '  \\smallskip','  {\\small Here $H^0$ is nonzero.}','\\end{table}','\\end{document}','',
  ].join('\r\n');
  const [table]=readBlocks(source);
  assert.equal(table.type,'table');
  assert.equal(table.attrs.floatSource.note.text,'Here $H^0$ is nonzero.');
  assert.deepEqual(table.content[1].content.map(cell=>cell.attrs.ruleTop??false),[false,true,true]);
  const doc={type:'doc',content:[table]};
  const projection=sourceProjection(source,doc);
  assert.ok(projection);
  table.content[0].content[1].content[0].content[0].text='Cohomology ';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('Integers ','Cohomology '));
});

test('tabbing retains the final strut after an explicit row break',()=>{
  const source='\\documentclass{article}\n\\begin{document}\n\\begin{tabbing}\n'+
    'English cell '+String.raw`\\`+'\n\\end{tabbing}\n\\end{document}';
  const [tabbing]=readBlocks(source);
  assert.equal(tabbing.attrs.tabbingSource.rows.length,2);
  assert.deepEqual(tabbing.attrs.tabbingSource.rows.at(-1).parts,[]);
  assert.deepEqual(tabbing.content.at(-1).content,[{type:'paragraph'}]);
  assert.equal(serialize(tabbing),parseDocument(source).blocks[0]);
});

test('2D fixtures reimport their source-backed blocks without losing authored bytes',()=>{
  const directory=new URL('./fixtures/chinese/',import.meta.url);
  const fixtures=readdirSync(directory).filter(name=>/^block-2d-.*\.tex$/.test(name));
  assert.ok(fixtures.length>50);
  const sourceBacked=node=>node.type==='raw'||node.attrs?.tabbingSource||node.attrs?.tabu||
    node.attrs?.longtable||node.attrs?.tabularx||node.attrs?.nicematrix;
  for(const fixture of fixtures){
    const source=readFileSync(new URL(fixture,directory),'utf8');
    const nodes=readBlocks(source).filter(sourceBacked);
    let edited=source,cursor=0;
    for(const node of nodes){
      const block=serialize(node),at=source.indexOf(block,cursor);
      assert.ok(block&&at>=0,`${fixture} no longer contains the serialized ${node.type}`);
      cursor=at+block.length;
      edited=edited.slice(0,at)+block+edited.slice(cursor);
    }
    assert.equal(edited,source,fixture);
    assert.deepEqual(readBlocks(edited).filter(sourceBacked),nodes,fixture);
  }
});

test('makecell with an incompatible later tabls preamble remains Raw',()=>{
  const source=loadFixture('block-2d-tabls-makecell');
  const [raw]=readBlocks(source);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(source).blocks[0]);
  const reference=JSON.parse(readFileSync(new URL('./fixtures/chinese/expected-errors/block-2d-tabls-makecell.json',import.meta.url)));
  assert.equal(reference.ok,false);
  assert.match(reference.error,/Undefined control sequence[\s\S]*@seesize/);
});

for(const eol of ['\n','\r\n'])test('combined tables preserve authored source and patch one cell '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-combinations').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  assert.deepEqual(nodes.map(node=>node.type),[...Array(10).fill('table'),'blockquote']);
  const parsed=parseDocument(source);
  const authored=parsed.blocks.filter(block=>block.trim());
  assert.deepEqual(nodes.map(node=>serialize(node)),authored);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  assert.ok(projection);
  const cell=nodes[1].content[1].content.find(cell=>cell.content[0].content?.[0]?.text==='Editable');
  assert.ok(cell);
  cell.content[0].content[0].text='Editables';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('Editable','Editables'));
  const reimported=readBlocks(edited);
  assert.deepEqual(reimported.map(node=>serialize(node)),parseDocument(edited).blocks.filter(block=>block.trim()));
  assert.equal(reimported[1].content[1].content[0].content[0].content[0].text,'Editables');
});

for(const eol of ['\n','\r\n'])test('extabular remains an atomic source block '+JSON.stringify(eol),()=>{
  const fixture=readFileSync(new URL('./fixtures/xelatex-extabular.tex',import.meta.url),'utf8');
  for(const original of [fixture,fixture.replace('\\begin{document}',
    '\\usepackage{tcolorbox}\n\\tcbuselibrary{external}\n'+
    '\\newtcbexternalizeenvironment{extabular}{tabular}{}{\\par\\centering}{\\par}\n\\begin{document}')]){
    const source=original.replace(/\r?\n/g,eol);
    const [before,raw,after]=readBlocks(source);
    assert.deepEqual([before.type,raw.type,after.type],['paragraph','raw','paragraph']);
    const authored=/\\begin\{extabular\}[\s\S]*?\\end\{extabular\}/.exec(source)[0];
    assert.equal(serialize(raw),authored);
    assert.ok(source.includes(authored));
    assert.deepEqual(readBlocks(source.replace(authored,serialize(raw))),[before,raw,after]);
  }
});
for(const eol of ['\n','\r\n'])test('desctabular requires the verified scrguide definition '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-desctabular').replace(/\r?\n/g,eol);
  const [raw]=readBlocks(source);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(source).blocks[0]);
});

for(const eol of ['\n','\r\n'])test('scrguide desctabular edits only the authored description '+JSON.stringify(eol),
  {skip:!scrguideClass},()=>{
    const source=loadFixture('block-2d-desctabular').replace(/\r?\n/g,eol);
    const parsed=parseDocument(source);
    const guide=readFileSync(scrguideClass,'utf8');
    const importGuide=(block,text)=>importBlocks(block,{engine:'xelatex',
      environmentDefinitions:loadEnvironmentDefinitions(parsed.start,{readFile:name=>name==='scrguide.cls'?text:null})});
    const [table]=importGuide(parsed.blocks[0],guide);
    assert.ok(table.attrs.tabularx?.description);
    assert.equal(table.attrs.tabularx.description.indent,'2em');
    const original=table.attrs.tabularx.source;
    assert.equal(serialize(table),original);
    const doc={type:'doc',content:[table]},projection=sourceProjection(source,doc);
    assert.ok(projection);
    table.content[1].content[1].content[0].content[0].text='Edited description';
    const changes=richSourceChanges(projection,doc);
    assert.ok(changes?.length);
    const edited=changes.toReversed().reduce((text,change)=>
      text.slice(0,change.from)+change.insert+text.slice(change.to),source);
    assert.equal(edited,source.replace('English cell','Edited description'));
    const modified=guide.replace('\\addtolength{\\descwidth}{-4\\tabcolsep}','\\addtolength{\\descwidth}{-3\\tabcolsep}');
    assert.equal(importGuide(parsed.blocks[0],modified)[0].type,'raw');
  });

for(const eol of ['\n','\r\n'])test('tabbing splits fields and preserves tab definitions '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-tabbing').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  const [block]=nodes;
  assert.equal(block.attrs.latexEnvironment,'tabbing');
  assert.equal(block.attrs.tabbingSource.rows.filter(row=>row.hidden).length,2);
  assert.equal(serialize(block),block.attrs.tabbingSource.source);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  block.content[1].content[1].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  assert.deepEqual(readBlocks(edited)[0].content,block.content);
  const invalid=source.replace('Restored','\\unknown Restored');
  const [raw]=readBlocks(invalid);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(invalid).blocks[0]);
});

test('xtabular preserves a partial declaration block as source when the last head can be inherited',()=>{
  const source=loadFixture('block-2d-xtabular-caption').replace(/\\tablelasthead\{Last [^\r\n]+\r?\n/,'');
  const nodes=readBlocks(source);
  const second=parseDocument(source).blocks.find(block=>block.includes('BOne'));
  assert.equal(nodes.filter(node=>node.type==='table').length,1);
  assert.ok(nodes.some(node=>node.type==='raw'&&serialize(node)===second));
});

for(const eol of ['\n','\r\n'])test('xtabular edits preserve its external declarations '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-xtabular').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  assert.deepEqual(nodes.map(node=>node.type),['table']);
  const [table]=nodes,saved=table.attrs.longtable;
  assert.equal(saved.environment,'xtabular');
  assert.deepEqual(Object.keys(saved.sections),['firsthead','head','lasthead','foot','lastfoot']);
  assert.equal(serialize(table),saved.source);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  assert.ok(projection);
  table.content[6].content[1].content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  assert.deepEqual(readBlocks(edited)[0].content,table.content);
  table.content[0].content[0].content[0].content[0].text='Unsupported structural edit';
  assert.equal(serialize(table),saved.source);
  const missing=source.replace(/\\tablehead\{[^\r\n]+/,'');
  const [raw]=readBlocks(missing);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(missing).blocks.find(block=>block.includes('\\begin{xtabular}')));
  const captions=readBlocks(loadFixture('block-2d-xtabular-caption').replace(/\r?\n/g,eol)).filter(node=>node.type==='table');
  assert.deepEqual(captions.map(node=>[node.attrs.longtable.xtab.caption,node.attrs.label,node.attrs.shortCaption]),[
    ['top','tab:xtab-top','Short top'],['bottom','tab:xtab-bottom','Short bottom'],
  ]);
  const [mp]=readBlocks(loadFixture('block-2d-mpxtabular').replace(/\r?\n/g,eol));
  assert.equal(mp.attrs.longtable.xtab.minipage,true);
  assert.equal(mp.content[5].content[0].content[0].content[1].attrs.text,'First note.');
  assert.equal(serialize(mp),mp.attrs.longtable.source);
});

for(const eol of ['\n','\r\n'])test('nicematrix text and math cells keep their original delimiters '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-nicematrix-plain').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  assert.deepEqual(nodes.map(node=>node.attrs.nicematrix?.name),['NiceTabular','NiceArray']);
  const [table,array]=nodes;
  assert.equal(serialize(table),table.attrs.nicematrix.source);
  assert.equal(serialize(array),array.attrs.nicematrix.source);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[1].content[0].content[0].text='New cell';
  array.content[0].content[0].content[0].content[0].attrs.latex='x^3';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','New cell').replace('x^2','x^3'));
  assert.deepEqual(readBlocks(edited).map(node=>node.content),nodes.map(node=>node.content));
});

for(const eol of ['\n','\r\n'])test('diagonal table headings preserve separate source spans '+JSON.stringify(eol),()=>{
  for(const name of ['block-2d-diagbox','block-2d-slashbox']){
    const source=loadFixture(name).replace(/\r?\n/g,eol).replace('{English cell}', '{% header'+eol+'English cell}');
    const {table,doc}=readTable(source);
    const paragraph=table.content[0].content[0].content[name.endsWith('slashbox')?1:0];
    const original=name.endsWith('slashbox')?'English cell':'中文单元格';
    const replacement=name.endsWith('slashbox')?'Edited cell':'改过的单元格';
    assert.equal(serialize(table),table.attrs.tabularx.source);
    const projection=sourceProjection(source,doc);
    paragraph.content[0].text=paragraph.content[0].text.replace(original,replacement);
    const changes=richSourceChanges(projection,doc);
    assert.ok(changes?.length);
    const edited=changes.toReversed().reduce((text,change)=>
      text.slice(0,change.from)+change.insert+text.slice(change.to),source);
    assert.equal(edited,source.replace(original,replacement));
    assert.deepEqual(readTable(edited).table.content,table.content);
    assert.equal(serialize(readTable(edited).table),serialize(table));
  }
  const source=loadFixture('block-2d-diagbox').replace('trim=l','unknown=1');
  const [node]=readBlocks(source);
  assert.equal(node.type,'raw');
  assert.equal(serialize(node),parseDocument(source).blocks[0]);
});

for(const eol of ['\n','\r\n'])test('arydshln rules keep their parameters and local edits '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-arydshln').replace(/\r?\n/g,eol);
  const {table,doc}=readTable(source);
  const metadata=table.attrs.tabularx;
  assert.deepEqual(metadata.rules.map(rule=>[rule.name,rule.boundary,rule.from,rule.to]),[
    ['hdashline',0,0,3],['cdashline',1,1,3],['hline',2,0,3],['hdashline',2,0,3],['hdashline',3,0,3],
  ]);
  assert.equal(metadata.rules[0].dashColor,'#0000ff');
  assert.deepEqual(metadata.dashlines.verticalRows[0].map(rule=>rule.column),[0,1,3]);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[1].content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  assert.deepEqual(readTable(edited).table.content,table.content);
  const invalidOrder=source.replace('\\usepackage{array}','').replace('\\usepackage{arydshln}',
    '\\usepackage{arydshln}'+eol+'\\usepackage{array}');
  const node=readBlocks(invalidOrder).find(node=>node.type==='raw'&&node.attrs.source.includes('\\begin{tabular}'));
  assert.ok(node);
  assert.equal(serialize(node),parseDocument(invalidOrder).blocks.find(block=>block.includes('\\begin{tabular}')));
});

for(const ending of ['\n','\r\n']) test('2D source table contracts '+JSON.stringify(ending),()=>{
  const source=fixture.replace(/\r?\n/g,ending);
  const {doc,table}=readTable(source);
  const original=table.attrs.tabularx.source;
  assert.equal(serialize(table),original);
  assert.equal(table.content.length,2);
  assert.deepEqual(table.content.map(row=>row.content.length),[4,4]);
  for(const row of table.content)assert.equal(row.content[3].content[0].content[0].type,'math');
  const projection=sourceProjection(source,doc);
  assert.ok(projection);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  const cell=table.content[0].content[1];
  cell.content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  const imported=readTable(edited).table;
  assert.equal(serialize(imported),original.replace('English cell','Edited cell'));
  assert.deepEqual(imported.content,table.content);
  cell.attrs.colspan=3;
  assert.equal(serialize(table),original);
});

for(const eol of ['\n','\r\n'])test('tabularx keeps weighted columns and grouped nested edits '+JSON.stringify(eol),()=>{
  const weighted=loadFixture('block-2d-tabularx-weighted').replace(/\r?\n/g,eol);
  const {table}=readTable(weighted);
  const metadata=table.attrs.tabularx;
  assert.equal(metadata.target.px,250*96/72.27);
  assert.deepEqual(metadata.specs.map(spec=>[spec.type,spec.xWeight,spec.xColumn]),[
    ['X',.6,'m'],['X',1.4,'m'],['l',undefined,undefined],
  ]);
  assert.equal(serialize(table),metadata.source);
  for(const invalid of [
    weighted.replace('1.4\\hsize','1.3\\hsize'),
    weighted.replace('m{#1}','\\unknown{#1}'),
    weighted.replace('{250pt}','{\\unknownwidth}'),
  ]){
    const [node]=readBlocks(invalid);
    assert.equal(node.type,'raw');
    assert.equal(serialize(node),parseDocument(invalid).blocks[0]);
  }
  const nested=loadFixture('block-2d-tabularx-nested').replace(/\r?\n/g,eol);
  const {doc,table:outer}=readTable(nested);
  const inner=outer.content[0].content[0].content[0];
  assert.equal(inner.type,'table');
  assert.equal(outer.content[0].content[2].attrs.rowspan,2);
  assert.equal(serialize(outer),outer.attrs.tabularx.source);
  const projection=sourceProjection(nested,doc);
  assert.ok(projection);
  inner.content[0].content[1].content[0].content[0].text='Nested edit';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),nested);
  assert.equal(edited,nested.replace('Nested','Nested edit'));
  assert.equal(serialize(readTable(edited).table),serialize(outer));
});

test('array uses literal preamble definitions and declines recursive definitions',()=>{
  const source=readFileSync(new URL('./fixtures/chinese/block-2d-array-definition.tex',import.meta.url),'utf8');
  const {doc,table}=readTable(source);
  assert.deepEqual(table.attrs.tabularx.specs.map(column=>[column.type,column.width]),[['l',null],['l',null],['m','65pt'],['c',null]]);
  assert.equal(table.content[0].content[2].attrs.align,'center');
  assert.equal(table.attrs.tabularx.tabcolsep,8*96/72.27);
  assert.ok(Math.abs(parseFloat(table.attrs.tabularx.specs[2].widthCSS)-65*96/72.27)<.00001);
  assert.match(serialize(table),/\{Q\{65pt\}@\{\\hspace\{3pt\}\}c@\{\}\}/);
  assert.equal(table.content[0].content[2].attrs.tblrStyle.paddingRight,'0px');
  assert.equal(table.content[0].content[3].attrs.tblrStyle.paddingLeft,3*96/72.27+'px');
  const projection=sourceProjection(source,doc);
  table.content[0].content[1].content[0].content[0].text='Changed';
  const changes=richSourceChanges(projection,doc);
  assert.equal(changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source),source.replace('English cell','Changed'));
  const recursive=source.replace('>{\\centering\\arraybackslash}m{#1}','Q{#1}');
  const parsed=parseDocument(recursive);
  const nodes=parsed.blocks.flatMap(block=>importBlocks(block,{
    engine:'xelatex',environmentDefinitions:loadEnvironmentDefinitions(parsed.start),
  }));
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(serialize(nodes[0]),parsed.blocks[0]);
  const unknown=parsed.blocks[0].replace('Q{65pt}','>{unhandled}llm{65pt}');
  const [preserved]=importBlocks(unknown,{engine:'xelatex'});
  assert.equal(preserved.type,'raw');
  assert.equal(serialize(preserved),unknown);
});

test('array fixed boxes use the declared physical width and keep their source',()=>{
  const source=readFileSync(new URL('./fixtures/chinese/block-2d-array-fixed-box.tex',import.meta.url),'utf8');
  const {table}=readTable(source);
  const columns=table.attrs.tabularx.specs.slice(0,2);
  assert.deepEqual(columns.map(column=>column.type),['w','W']);
  for(const column of columns){
    assert.equal(column.align,'right');
    assert.equal(column.style.whiteSpace,'nowrap');
    assert.ok(Math.abs(parseFloat(column.widthCSS)-32*96/72.27)<.00001);
  }
  assert.equal(serialize(table),table.attrs.tabularx.source);
});

test('array extra row height and outer rules preserve the row slots',()=>{
  const source=readFileSync(new URL('./fixtures/chinese/block-2d-array-outer-rules.tex',import.meta.url),'utf8');
  const {table}=readTable(source);
  assert.equal(table.attrs.tabularx.extrarowheight,3*96/72.27);
  assert.deepEqual(table.attrs.tabularx.rules.map(({boundary,name})=>[boundary,name]),[[0,'firsthline'],[2,'lasthline']]);
  assert.deepEqual(table.content.map(row=>row.content.length),[4,4]);
  assert.equal(serialize(table),table.attrs.tabularx.source);
});

for(const ending of ['\n','\r\n']) test('array repetition owns its original specification '+JSON.stringify(ending),()=>{
  const source=readFileSync(new URL('./fixtures/chinese/block-2d-array-repeat.tex',import.meta.url),'utf8').replace(/\r?\n/g,ending);
  const {table}=readTable(source);
  const original=table.attrs.tabularx.source;
  assert.deepEqual(table.attrs.tabularx.specs.map(column=>column.type),['l','l','m','c']);
  assert.deepEqual(table.attrs.tabularx.specs.map(column=>column.style.fontWeight),['700','700',undefined,undefined]);
  assert.equal(table.content[0].content[2].attrs.tblrStyle.verticalAlign,'middle');
  assert.equal(serialize(table),original);
  assert.equal(insertTableSourceColumn(original,0,0,original.indexOf('English cell')),null);
  assert.equal(removeTableSourceColumn(original,0,0),null);
  const repeat='*{2}{>{\\bfseries}l!{\\hspace{4pt}}}';
  const nested=original.replace(repeat,'*{1}{'+repeat+'}');
  assert.equal(parseColumnTable(nested,'tabular',{standard:true}).metadata.specs.length,4);
  for(const value of ['*{5000}{l}','*{2}{Z}']){
    const unsupported=original.replace(repeat,value);
    assert.equal(parseColumnTable(unsupported,'tabular',{standard:true}),null);
  }
});

for(const eol of ['\n','\r\n'])test('multirow edits retain source slots and anchors '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-multirow').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  assert.deepEqual(nodes.map(node=>node.type),['table','table','table']);
  const [ordinary,flexible,longtable]=nodes;
  const [first,,third]=ordinary.content;
  assert.equal(first.content[0].attrs.colspan,2);
  assert.equal(first.content[0].attrs.rowspan,2);
  assert.equal(third.content[2].attrs.rowspan,3);
  assert.equal(third.content[2].attrs.tblrStyle.multirow.count,-2.5);
  assert.equal(third.content[2].attrs.tblrStyle.multirow.width,'=');
  const explicit=flexible.content[0].content[0].attrs.tblrStyle.multirow;
  assert.equal(explicit.width,67*96/72.27);
  assert.equal(explicit.offset,2*96/72.27);
  assert.equal(explicit.vpos,'t');
  assert.equal(longtable.content[0].content[0].attrs.tblrStyle.multirow.vpos,'b');
  const doc={type:'doc',content:nodes};
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  third.content[2].content[0].content[0].text='Negative edit';
  ordinary.content[4].content[1].content[0].content[0].text='Last edit';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('{Negative}','{Negative edit}').replace('& Last &','& Last edit &'));
  const reparsed=readBlocks(edited);
  assert.deepEqual(reparsed.map(serialize),nodes.map(serialize));
  const conflicting=source.replace('Two & Fourth & \\\\','Two & Fourth & Conflict \\\\');
  const [raw]=readBlocks(conflicting);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(conflicting).blocks[0]);
});

for(const name of ['booktabs','hhline','nccrules']){
  for(const eol of ['\n','\r\n'])test(name+' rules survive cell edits '+JSON.stringify(eol),()=>{
    const source=loadFixture('block-2d-'+name).replace(/\r?\n/g,eol);
    const {doc,table}=readTable(source);
    const {rules}=table.attrs.tabularx;
    assert.equal(serialize(table),parseDocument(source).blocks[0]);
    if(name==='booktabs'){
      assert.deepEqual(rules.filter(rule=>rule.name==='cmidrule').map(rule=>[rule.from,rule.to]),[[0,2],[2,4],[1,3]]);
      assert.equal(rules.find(rule=>rule.name==='specialrule').above,96/72.27);
    }
    if(name==='hhline')assert.equal(rules[0].pattern,'|-|-|-|-|');
    if(name==='nccrules'){
      assert.deepEqual(table.content[1].content[0].attrs.tblrStyle.dashRule.horizontal,[8,3,12].map(n=>n*96/72.27));
      assert.equal(table.content[1].content[2].attrs.tblrStyle.dashRule.leader,'c');
    }
    const projection=sourceProjection(source,doc);
    table.content[0].content[1].content[0].content[0].text='Edited cell';
    const changes=richSourceChanges(projection,doc);
    assert.ok(changes?.length);
    const edited=changes.toReversed().reduce((text,change)=>
      text.slice(0,change.from)+change.insert+text.slice(change.to),source);
    assert.equal(edited,source.replace('English cell','Edited cell'));
    assert.equal(serialize(readTable(edited).table),serialize(table));
  });
}

for(const ending of ['\n','\r\n'])test('colortbl paint priority and overhang survive a local edit '+JSON.stringify(ending),()=>{
  const source=loadFixture('block-2d-colortbl').replace(/\r?\n/g,ending);
  const {doc,table}=readTable(source);
  const cells=table.content.map(row=>row.content.map(cell=>cell.attrs.tblrStyle));
  assert.deepEqual(cells[0][0].colorPanel,{left:3*96/72.27,right:96/72.27});
  assert.deepEqual(cells[1][1].colorPanel,{left:96/72.27,right:4*96/72.27});
  assert.equal(cells[1][1].backgroundColor,'#0000ff');
  assert.equal(cells[1][0].backgroundColor,'#00ff00');
  assert.equal(cells[2][0].backgroundColor,'#ffff00');
  assert.ok(table.attrs.tabularx.rules.every(rule=>rule.color==='#0000ff'));
  assert.equal(serialize(table),parseDocument(source).blocks[0]);
  const projection=sourceProjection(source,doc);
  table.content[1].content[1].content[0].content[0].text='Edited';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('}Another','}Edited'));
  assert.deepEqual(readTable(edited).table.content,table.content);
  const spans=readTable(loadFixture('block-2d-colortbl-spans')).table;
  assert.deepEqual(spans.content[0].content[0].attrs.tblrStyle.spanPanels.panels.map(({row,color})=>[row,color]),
    [[0,'#ff0000'],[1,'#ffff00']]);
  assert.equal(spans.content[2].content[0].attrs.tblrStyle.backgroundColor,undefined);
  assert.equal(spans.content[3].content[0].attrs.tblrStyle.backgroundColor,'#ffff00');
});

for(const eol of ['\n','\r\n'])test('longtable section, caption and break directives keep their bytes '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-longtable-widths').replace(/\r?\n/g,eol);
  const [table]=readBlocks(source);
  assert.equal(table.type,'table');
  assert.equal(table.attrs.align,'left');
  assert.equal(table.attrs.label,'tab:reference');
  assert.equal(table.attrs.shortCaption,'Reference');
  assert.equal(table.attrs.longtable.longtableCaptionWidth,180*96/72.27);
  assert.deepEqual(Object.keys(table.attrs.longtable.sections),['firsthead','head','foot','lastfoot']);
  assert.equal(table.content[0].attrs.longtableRow.caption,true);
  assert.equal(table.content[2].attrs.longtableRow.caption,false);
  assert.equal(table.content.filter(row=>row.attrs?.longtableRow?.noBreak).length,2);
  assert.equal(table.content.filter(row=>row.attrs?.longtableRow?.kill).length,1);
  const doc={type:'doc',content:[table]};
  assert.equal(serialize(table),parseDocument(source).blocks[0]);
  const projection=sourceProjection(source,doc);
  const cell=table.content.find(row=>row.content[0].content[0].content?.[0]?.text==='Eighteen').content[0];
  cell.content[0].content[0].text='Edited Eighteen';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('Eighteen &','Edited Eighteen &'));
  const [reimported]=readBlocks(edited);
  assert.deepEqual(reimported.content,table.content);
  assert.equal(serialize(reimported),serialize(table));
});

for(const eol of ['\n','\r\n'])test('makecell edits target individual rows and leave the surrounding box intact '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-makecell').replace(/\r?\n/g,eol);
  const {doc,table}=readTable(source);
  const [first,second,third]=table.content;
  assert.equal(first.content[0].content.length,2);
  assert.equal(first.content[1].attrs.tblrStyle.cellBox.font,'footnotesize');
  assert.equal(second.content[0].attrs.tblrStyle.cellBox.width,58*96/72.27);
  assert.equal(second.content[0].attrs.tblrStyle.cellBox.bottom,2*96/72.27);
  assert.equal(third.content[1].attrs.tblrStyle.bigstrut.top,2*96/72.27);
  assert.equal(table.content.at(-1).content[0].attrs.tblrStyle.cellBox.angle,90);
  assert.equal(serialize(table),parseDocument(source).blocks[0]);
  const projection=sourceProjection(source,doc);
  first.content[0].content[1].content[0].text='Edited cell';
  first.content[1].content[1].content[0].attrs.latex='E=mv^2';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell}','Edited cell}').replace('$E=mc^2$','$E=mv^2$'));
  assert.deepEqual(readTable(edited).table.content,table.content);
  const redefined=source.replace('\\begin{document}','\\renewcommand{\\theadfont}{\\bfseries}\n\\begin{document}');
  assert.equal(readBlocks(redefined)[0].type,'raw');
  const spacing=readTable(loadFixture('block-2d-tabls')).table.attrs.tabularx;
  assert.equal(spacing.tabls.lines,2*96/72.27);
  assert.equal(spacing.rules[0].below,96/72.27);
});

for(const eol of ['\n','\r\n'])test('dcolumn decimal modes keep the separator contract and local source '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-dcolumn').replace(/\r?\n/g,eol);
  const {doc,table}=readTable(source);
  const specs=table.attrs.tabularx.specs;
  assert.deepEqual(specs.map(spec=>spec.type),['l','D','D','D']);
  assert.deepEqual(specs.slice(1).map(({decimal})=>[decimal.mode,decimal.places??null,decimal.left??null,decimal.right??null]),
    [['center',null,null,null],['right',2,null,null],['fixed',null,5,1]]);
  assert.deepEqual(specs.slice(1).map(({decimal})=>decimal.sepTex),['.','.','.']);
  assert.deepEqual(table.content[1].content.slice(1).map(cell=>cell.attrs.tblrStyle.decimal.mode),['center','right','fixed']);
  assert.equal(table.content[1].content[0].content[0].content[1].type,'math');
  assert.equal(serialize(table),table.attrs.tabularx.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[2].content[1].content[0].content[0].text='1.24';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('1.23','1.24'));
  assert.deepEqual(readTable(edited).table.content,table.content);
  assert.equal(parseColumnTable(source.replace('D{.}{.}{2}','D{.}{.}{x}'),'tabular',{standard:true,dcolumn:true}),null);
  const noPackage=source.replace('\\usepackage{dcolumn}','');
  assert.equal(readBlocks(noPackage)[0].type,'raw');
});

for(const eol of ['\n','\r\n'])test('delarray keeps paired, empty and positioned delimiters '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-delarray').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source),tables=nodes.filter(node=>node.type==='table');
  assert.deepEqual(tables.map(table=>table.attrs.tabularx.delimiters),[
    {left:'(',right:')',position:'t'},
    {left:'[',right:']',position:'c'},
    {left:'\\{',right:'\\}',position:'b'},
    {left:'.',right:')',position:'t'},
    {left:'(',right:'.',position:'t'},
  ]);
  for(const table of tables)assert.equal(serialize(table),table.attrs.tabularx.source);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  tables[0].content[0].content[0].content[0].content[0].text='改过的单元格';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('中文单元格','改过的单元格'));
  assert.deepEqual(readBlocks(edited).filter(node=>node.type==='table').map(table=>table.attrs.tabularx.delimiters),
    tables.map(table=>table.attrs.tabularx.delimiters));
  const malformed=source.replace('[t]({cc})','[t](Z)');
  assert.equal(readBlocks(malformed).find(node=>node.type==='raw')?.type,'raw');
});

for(const eol of ['\n','\r\n'])test('collcell renders known display macros and keeps unknown ones Raw '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-collcell').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source),tables=nodes.filter(node=>node.type==='table');
  assert.equal(tables.length,2);
  assert.deepEqual(tables[0].attrs.tabularx.specs.map(spec=>spec.collect?.macro),[undefined,'fbox','textbf']);
  assert.deepEqual(tables[0].content[0].content.slice(1).map(cell=>cell.attrs.tblrStyle.collectBox.macro),['fbox','textbf']);
  assert.equal(tables[0].content[0].content[2].attrs.tblrStyle.fontWeight,'700');
  assert.deepEqual(tables[1].attrs.tabularx.specs.map(spec=>spec.collect?.macro),[undefined,'fbox']);
  assert.equal(tables[1].content[0].content[1].attrs.tblrStyle.collectBox.macro,'fbox');
  for(const table of tables)assert.equal(serialize(table),table.attrs.tabularx.source);
  const doc={type:'doc',content:nodes},projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  tables[0].content[1].content[1].content[0].content[0].attrs.latex='E=mv^2';
  tables[1].content[0].content[1].content[0].content[0].text='末列编辑';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('$E=mc^2$','$E=mv^2$').replace('末列','末列编辑'));
  assert.deepEqual(readBlocks(edited).filter(node=>node.type==='table').map(table=>table.content),tables.map(table=>table.content));
  const unknown=loadFixture('block-2d-collcell-raw');
  const [raw]=readBlocks(unknown);
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),parseDocument(unknown).blocks[0]);
  const redefined=source.replace('\\begin{document}','\\renewcommand{\\collectcell}[2]{}'+eol+'\\begin{document}');
  assert.equal(readBlocks(redefined)[0].type,'raw');
});

for(const eol of ['\n','\r\n'])test('delarray array in display math keeps its environment and math cells '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-delarray-array').replace(/\r?\n/g,eol);
  const nodes=readBlocks(source);
  assert.equal(nodes.length,1);
  const [table]=nodes;
  assert.equal(table.type,'table');
  assert.deepEqual(table.attrs.tabularx.delimiters,{left:'(',right:')',position:'t'});
  assert.equal(table.attrs.tabularx.specs.length,2);
  assert.equal(serialize(table),table.attrs.tabularx.source);
  assert.deepEqual(table.content.map(row=>row.content.map(cell=>cell.content[0].content[0].type)),
    [['math','math'],['math','math']]);
  const projection=sourceProjection(source,{type:'doc',content:nodes});
  assert.deepEqual(richSourceChanges(projection,{type:'doc',content:nodes}),[]);
  table.content[1].content[1].content[0].content[0].attrs.latex='E=mv^2';
  const changes=richSourceChanges(projection,{type:'doc',content:nodes});
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('E=mc^2','E=mv^2'));
  assert.equal(readBlocks(edited)[0].attrs.tabularx.delimiters.left,'(');
});

const readTableEntry=source=>{
  const nodes=readBlocks(source);
  return {doc:{type:'doc',content:nodes},nodes,table:nodes.find(node=>node.type==='table')};
};

for(const eol of ['\n','\r\n'])test('threeparttable keeps caption, body and notes in one source projection '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-threeparttable').replace(/\r?\n/g,eol);
  const {doc,table}=readTableEntry(source);
  const saved=table.attrs.threeparttable;
  assert.equal(saved.source,parseDocument(source).blocks.find(block=>block.includes('\\begin{threeparttable}')));
  assert.equal(serialize(table),saved.source);
  assert.equal(saved.position,'t');
  assert.equal(saved.body.environment,'tabular');
  assert.equal(table.attrs.caption,'A measured three part table with 中文 and English notes for the shared width contract');
  assert.deepEqual(saved.tnotes.map(marker=>marker.label),['a','a','b']);
  assert.equal(saved.notes.items.length,2);
  assert.deepEqual(saved.notes.layout,{para:false,flushleft:false,online:false});
  const marker=table.content[1].content[0].content[0].content.find(node=>node.type==='text'&&node.text==='a');
  assert.ok(marker.marks.some(mark=>mark.type==='superscript'));
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[1].content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  const reimported=readTableEntry(edited).table;
  assert.deepEqual(reimported.content,table.content);
  assert.deepEqual(reimported.attrs.threeparttable.width,saved.width);
  assert.equal(serialize(reimported),serialize(table));

  const noteTable=readTableEntry(source).table;
  const note=noteTable.attrs.threeparttable.notes.items[0];
  note.text='改过的注释';
  assert.equal(serialize(noteTable),noteTable.attrs.threeparttable.source.replace(note.sourceText,'改过的注释'));

  const captionTable=readTableEntry(source).table;
  const caption=captionTable.attrs.threeparttable.captionSource;
  captionTable.attrs.caption='Edited caption';
  assert.equal(serialize(captionTable),
    captionTable.attrs.threeparttable.source.replace(caption.title,'Edited caption'));
});

test('threeparttable tabularx shares the target width with notes',()=>{
  const source=loadFixture('block-2d-threeparttable-tabularx');
  const {table}=readTableEntry(source);
  const saved=table.attrs.threeparttable;
  assert.equal(saved.position,'b');
  assert.equal(saved.body.environment,'tabularx');
  assert.equal(saved.width.kind,'target');
  assert.ok(Math.abs(saved.width.px-240*96/72.27)<.0001);
  assert.deepEqual(saved.notes.width,saved.width);
  assert.deepEqual(saved.notes.layout,{para:false,flushleft:true,online:false});
  assert.equal(serialize(table),saved.source);
  const noteTable=readTableEntry(source).table;
  noteTable.content[1].content[0].content[0].content[0].text='改过的单元格';
  const edited=serialize(noteTable);
  assert.equal(edited,noteTable.attrs.threeparttable.source.replace('中文单元格','改过的单元格'));
  const editedFull=source.replace(noteTable.attrs.threeparttable.source,edited);
  assert.deepEqual(readTableEntry(editedFull).table.attrs.threeparttable.width,saved.width);
});

test('threeparttable stores each vertical position and notes layout',()=>{
  const positions=readTableEntry(loadFixture('block-2d-threeparttable-positions')).nodes;
  assert.deepEqual(positions.map(node=>node.attrs.threeparttable.position),['t','b','c']);
  const layouts=readTableEntry(loadFixture('block-2d-threeparttable-layouts')).nodes;
  assert.deepEqual(layouts.map(node=>node.attrs.threeparttable.notes.layout),
    [{para:false,flushleft:false,online:false},{para:true,flushleft:false,online:false},
      {para:false,flushleft:true,online:false},{para:false,flushleft:false,online:true}]);
  for(const table of [...positions,...layouts])assert.equal(serialize(table),table.attrs.threeparttable.source);
});

for(const eol of ['\n','\r\n'])test('threeparttable inside a table float edits only the body span '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-threeparttable-float').replace(/\r?\n/g,eol);
  const {doc,table}=readTableEntry(source);
  const saved=table.attrs.threeparttable;
  assert.equal(saved.float.environment,'table');
  assert.equal(serialize(table),saved.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[1].content[0].content[0].text='Edited floating';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited floating'));
  assert.equal(readTableEntry(edited).table.type,'table');
});

test('threeparttable keeps unmappable containers Raw',()=>{
  for(const [name,source] of [
    ['raw',loadFixture('block-2d-threeparttable-raw')],
    ['missing',loadFixture('block-2d-threeparttable').replace('\\usepackage{threeparttable}','')],
    ['redefined',loadFixture('block-2d-threeparttable').replace('\\begin{document}',
      '\\newenvironment{threeparttable}{}{}'+'\n'+'\\begin{document}')],
    ['options',loadFixture('block-2d-threeparttable').replace('\\usepackage{threeparttable}',
      '\\usepackage[normalsize]{threeparttable}')],
  ]){
    const nodes=readBlocks(source);
    const raw=nodes.find(node=>node.type==='raw');
    assert.ok(raw, name);
    assert.equal(raw.attrs.source.includes('\\begin{threeparttable}'),true,name);
    assert.equal(serialize(raw),parseDocument(source).blocks.find(block=>block.includes('\\begin{threeparttable}')));
    assert.equal(nodes.some(node=>node.type==='table'),false,name);
  }
});

const readTabu=source=>{
  const nodes=readBlocks(source);
  return {nodes,doc:{type:'doc',content:nodes},
    tables:nodes.filter(node=>node.type==='table'&&node.attrs.tabu),table:nodes.find(node=>node.type==='table'&&node.attrs.tabu)};
};
const rawTabuSource=source=>parseDocument(source).blocks.find(block=>block.includes('\\begin{tabu}')||block.includes('\\begin{longtabu}'));

for(const eol of ['\n','\r\n'])test('tabu natural and to targets keep X options and local edits '+JSON.stringify(eol),()=>{
  const natural=loadFixture('block-2d-tabu-natural').replace(/\r?\n/g,eol);
  const {table:naturalTable}=readTabu(natural);
  assert.equal(naturalTable.attrs.tabu.environment,'tabu');
  assert.equal(naturalTable.attrs.tabu.tabuTargetMode,'natural');
  assert.equal(naturalTable.attrs.tabu.target,null);
  assert.equal(serialize(naturalTable),naturalTable.attrs.tabu.source);

  const source=loadFixture('block-2d-tabu-target').replace(/\r?\n/g,eol);
  const {doc,table}=readTabu(source);
  assert.equal(table.attrs.tabu.tabuTargetMode,'to');
  assert.ok(Math.abs(table.attrs.tabu.target.px-250*96/72.27)<.0001);
  assert.deepEqual(table.attrs.tabu.specs.map(spec=>[spec.type,spec.xWeight,spec.xColumn,spec.align]),[
    ['X',1,'p','left'],['X',2,'p','center'],['X',1,'p','right'],
  ]);
  assert.deepEqual(table.attrs.tabu.rules.map(rule=>rule.name),['hline','hline']);
  assert.equal(serialize(table),table.attrs.tabu.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[1].content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  const reimported=readTabu(edited).table;
  assert.deepEqual(reimported.content,table.content);
  assert.equal(serialize(reimported),serialize(table));
  assert.ok(table.attrs.tabu.source.includes(eol));
});

for(const eol of ['\n','\r\n'])test('tabu spread without X keeps its source and natural-width layout '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-tabu-spread').replace(/\r?\n/g,eol);
  const {nodes}=readTabu(source);
  assert.deepEqual(nodes.map(node=>node.type),['table','table']);
  assert.match(nodes[0].attrs.tabu.source,/\bspread 0pt/);
  assert.match(nodes[1].attrs.tabu.source,/\bspread 20pt/);
  for(const node of nodes)assert.equal(serialize(node),node.attrs.tabu.source);
  const table=parseColumnTable('\\begin{tabu} spread 20pt {X[1,l]X[2,r]}\nA & B \\\\\n\\end{tabu}','tabu',{standard:true});
  assert.equal(table.metadata.tabuTargetMode,'spread');
  assert.ok(Math.abs(table.metadata.spread.px-20*96/72.27)<.0001);
});

for(const eol of ['\n','\r\n'])test('tabu rowfont, spacing and extended vertical rules survive edits '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-tabu-styles').replace(/\r?\n/g,eol);
  const {doc,table}=readTabu(source);
  const metadata=table.attrs.tabu;
  assert.ok(Math.abs(metadata.tabuSpacing.extrarowheight-96/25.4)<.001);
  assert.ok(Math.abs(metadata.tabuSpacing.above-6*96/72.27)<.0001);
  assert.ok(Math.abs(metadata.tabuSpacing.below-6*96/72.27)<.0001);
  assert.deepEqual(metadata.specs.map(spec=>[spec.xWeight,spec.xColumn,spec.align]),[
    [1,'p','left'],[1,'p','center'],[1,'p','right'],
  ]);
  const header=table.content[0];
  assert.ok(header.content.every(cell=>cell.attrs.tblrStyle.fontWeight==='700'));
  assert.ok(header.content.every(cell=>cell.attrs.align==='center'));
  assert.equal(header.content[0].attrs.tblrStyle.borderLeft,'2.6567px solid #ff0000');
  assert.equal(serialize(table),metadata.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[1].content[1].content[0].content[0].text='Edited cell';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('English cell','Edited cell'));
  assert.deepEqual(readTabu(edited).table.content,table.content);
});

for(const eol of ['\n','\r\n'])test('tabu p/m/b and math X columns keep their source '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-tabu-align').replace(/\r?\n/g,eol);
  const {doc,table}=readTabu(source);
  assert.deepEqual(table.attrs.tabu.specs.map(spec=>[spec.xWeight,spec.xColumn,spec.align,spec.math]),[
    [1,'p','left',undefined],[1,'p','center',undefined],[1,'p','right',undefined],
    [1,'p','center','inline'],[1,'p','right','display'],
  ]);
  assert.deepEqual(table.content[0].content.map(cell=>cell.attrs.tblrStyle.verticalAlign),
    ['top','top','top','top','top']);
  assert.equal(table.content[0].content[3].content[0].content[0].type,'math');
  assert.equal(table.content[0].content[4].content[0].content[0].type,'math');
  assert.equal(serialize(table),table.attrs.tabu.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[1].content[0].content[0].content[0].text='改过的短';
  table.content[0].content[3].content[0].content[0].attrs.latex='\\alpha+\\gamma';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace(/短(\s*)&/,'改过的短$1&').replace('\\alpha+\\beta','\\alpha+\\gamma'));
  assert.deepEqual(readTabu(edited).table.content,table.content);
});

for(const eol of ['\n','\r\n'])test('longtabu reuses the row plan without longtable section syntax '+JSON.stringify(eol),()=>{
  const source=loadFixture('block-2d-tabu-longtabu').replace(/\r?\n/g,eol);
  const {doc,table}=readTabu(source);
  assert.equal(table.attrs.tabu.environment,'longtabu');
  assert.equal(table.attrs.tabu.long,true);
  assert.equal(table.content.length,50);
  assert.deepEqual(table.attrs.tabu.rules.map(rule=>rule.name),['hline','hline']);
  assert.equal(serialize(table),table.attrs.tabu.source);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  table.content[0].content[0].content[0].content[0].text='R99';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes?.length);
  const edited=changes.toReversed().reduce((text,change)=>
    text.slice(0,change.from)+change.insert+text.slice(change.to),source);
  assert.equal(edited,source.replace('R01','R99'));
  assert.equal(readTabu(edited).table.content.length,50);
  assert.equal(serialize(readTabu(edited).table),serialize(table).replace('R01','R99'));
});

test('tabu parser records compile-limited constructs while the adapter keeps them Raw',()=>{
  for(const name of ['block-2d-tabu-negative','block-2d-tabu-spread-x','block-2d-tabu-longtabu-x','block-2d-tabu-rowcolor','block-2d-tabu-vertical']){
    const source=loadFixture(name);
    const [node]=readBlocks(source);
    assert.equal(node.type,'raw',name);
    assert.ok(rawTabuSource(source).includes(serialize(node)),name);
  }
  const negative=parseColumnTable(rawTabuSource(loadFixture('block-2d-tabu-negative')),'tabu',{standard:true});
  assert.equal(negative.metadata.tabuTargetMode,'to');
  assert.equal(negative.metadata.specs.find(spec=>spec.type==='X'&&spec.xWeight<0).xWeight,-1);
  const spread=parseColumnTable(rawTabuSource(loadFixture('block-2d-tabu-spread-x')),'tabu',{standard:true});
  assert.equal(spread.metadata.tabuTargetMode,'spread');
  assert.ok(Math.abs(spread.metadata.spread.px-20*96/72.27)<.0001);
  const long=parseColumnTable(rawTabuSource(loadFixture('block-2d-tabu-longtabu-x')),'longtabu',{standard:true});
  assert.equal(long.metadata.long,true);
  assert.equal(long.metadata.specs.filter(spec=>spec.type==='X').length,2);
  const vertical=parseColumnTable(rawTabuSource(loadFixture('block-2d-tabu-vertical')),'tabu',{standard:true});
  assert.deepEqual(vertical.metadata.specs.map(spec=>spec.xColumn),['p','m','b']);
});

test('tabu requires the package, no package options and no local redefinition',()=>{
  const source=loadFixture('block-2d-tabu-natural');
  for(const broken of [
    source.replace('\\usepackage{tabu}',''),
    source.replace('\\usepackage{tabu}','\\usepackage[foo]{tabu}'),
    source.replace('\\begin{document}','\\newenvironment{tabu}{}{}'+'\n'+'\\begin{document}'),
    source.replace('\\documentclass{ctexart}','\\documentclass{article}\n\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}')
      .replace(/\r?\n\\usepackage\{array\}/,''),
  ]){
    const nodes=readBlocks(broken);
    assert.equal(nodes.some(node=>node.type==='table'),false);
    assert.equal(nodes.find(node=>node.type==='raw')?.type,'raw');
  }
});

