import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mathDocumentSource,mathEditorSource} from '../apps/web/latex/math-environments.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges,sourceProjection} from '../apps/web/src/editor/source-sync.js';

function edit(body,change){
  const source='\\begin{document}\n'+body+'\n\\end{document}';
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(source,doc);
  change(doc.content[0]);
  const patches=richSourceChanges(projection,doc);
  assert.ok(patches?.length,'missing patch: '+body);
  const updated=patches.reduceRight((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source);
  assert.ok(sourceProjection(updated,doc));
  return parseDocument(updated).blocks.join('').slice(0,-1);
}

test('reference and note edits preserve nested formatting, repeated keys, gaps and option comments',()=>{
  const annotated='See \\cite[see] { a, % keep, comma\r\n b }.';
  for(const [keys,expected] of [['a,c,d',' a, % keep, comma\r\n c,d '],['a',' a % keep, comma\r\n  ']]){
    assert.equal(edit(annotated,n=>{
      const cite=n.content.find(c=>c.type==='cite');
      cite.attrs.key=keys;cite.attrs.options[0]='changed';
    }),'See \\cite[changed] {'+expected+'}.');
  }
  const body='\\emph{A \\textbf{B}} \\crefrange { a } % keep\r\n {b} \\footnote  [2]  {old} \\cite [see] { a,  b }.';
  assert.equal(edit(body,n=>{
    n.content.find(c=>c.type==='ref').attrs.args[1]='new';
    n.content.find(c=>c.type==='footnote').attrs.text='edited';
    const cite=n.content.find(c=>c.type==='cite');
    cite.attrs.options[0]='also';cite.attrs.key='a, c';
  }),body.replace('{b}','{new}').replace('{old}','{edited}').replace('[see]','[also]').replace('a,  b','a,  c'));
});

test('proof and quote retain an opaque sibling when editing a known child',()=>{
  for(const name of ['proof','quote']){
    const body='\\begin{'+name+'}\r\nFirst.\n\n\\begin{future}\n% keep\nX\n\\end{future}\r\n\r\nLast.\r\n\\end{'+name+'}';
    assert.equal(edit(body,n=>{
      assert.deepEqual(n.content.map(c=>c.type),['paragraph','raw','paragraph']);
      assert.equal(serialize(n).trim(),body);
      n.content[2].content[0].text='Revised.';
    }),body.replace('Last.','Revised.'));
  }
  const titled='\\begin{theorem}  [Old]\r\n    Statement.\r\n\\end{theorem}';
  assert.equal(edit(titled,n=>n.attrs.title='New'),titled.replace('[Old]','[New]'));
});

test('list structure edits keep item bytes, including the original option line and inner markup',()=>{
  const body='\\begin{enumerate}[leftmargin=*]\r\n  \\item One\r\n  \\item \\emph{Two}\r\n  \\item Three\r\n\\end{enumerate}';
  const inserted=edit(body,n=>n.content.splice(1,0,{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Added'}]}]}));
  assert.equal(inserted,body.replace('  \\item \\emph','  \\item Added\r\n  \\item \\emph'));
  assert.equal(edit(inserted,n=>n.content.splice(1,1)),body);
  const indented=edit(body,n=>n.content[0].content.push({type:'bulletList',content:n.content.splice(1,1)}));
  assert.equal(indented,body.replace('\\item \\emph{Two}','\\begin{itemize}\r\n  \\item \\emph{Two}\r\n  \\end{itemize}'));
  assert.equal(edit(indented,n=>n.content.splice(1,0,...n.content[0].content.pop().content)),body);
  const nested=edit(indented,n=>n.content[0].content[1].content.push({type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Inner'}]}]}));
  assert.equal(nested,indented.replace('\\end{itemize}','\\item Inner\r\n  \\end{itemize}'));
});

test('compact tabular cells, rows and columns use real delimiter ranges rather than physical lines',()=>{
  const body='\\begin{tabular}{ll}  A & B \\\\  C & D \\\\  \\end{tabular}';
  assert.equal(edit(body,n=>n.content[1].content[0].content[0].content[0].text='Changed'),body.replace('C','Changed'));
  assert.equal(edit(body,n=>n.content.shift()),body.replace('A & B \\\\',''));
  const column=edit(body,n=>{n.attrs.columns='l';for(const row of n.content)row.content.pop();});
  assert.equal(column,body.replace('{ll}','{l}').replace('& B','').replace('& D',''));
});

test('wrapped image label edits keep the wrapper and command trivia',()=>{
  const body='\\begin{figure}[ht]\n\\centering\n\\fbox{\\includegraphics[width=3cm]{example}}\n\\caption{Old}\n\\label  {fig:old}\n\\end{figure}';
  assert.equal(edit(body,n=>n.attrs.label='fig:new'),body.replace('fig:old','fig:new'));
});

test('edited alignment row keeps a leading label, trailing tag, comment and starred spacing',()=>{
  const source='\\begin{align}\\label{first} a&=b  \\tag{I} % retain\r\n\\\\*[2pt]\r\nc&=d\\notag\\end{align}';
  const editing=mathEditorSource(source).replace('a&=b','a&=x');
  for(const value of [editing,editing.replace('% retain\r\n','')]){
    assert.equal(mathDocumentSource(value,source),source.replace('a&=b','a&=x'));
  }
});

test('split, edit and remerge reuse the first span format and do not accumulate separator padding',()=>{
  const body='\\begin{tabular}{|l|c|r|}\r\n   \\multicolumn  { 2 } % format\r\n  {|c|} { \\emph{Lead} } & C \\\\ \r\n  D & E  & F  \\\\\r\n\\end{tabular}';
  const split=edit(body,n=>{
    const row=n.content[0].content;
    row[0].attrs.colspan=1;
    row.splice(1,0,{type:'tableCell',attrs:{colspan:1,rowspan:1,align:'center'},content:[{type:'paragraph'}]});
  });
  assert.equal(split,body.replace('{ 2 }','{ 1 }').replace('} & C','} &  & C'));
  const revised=edit(split,n=>n.content[0].content[0].content[0].content[0].text='Title');
  assert.equal(revised,split.replace('Lead','Title'));
  assert.equal(edit(revised,n=>{
    const row=n.content[0].content;
    row[0].attrs.colspan=2;
    row.splice(1,1);
  }),body.replace('Lead','Title'));
});

test('a comment before the cell separator cannot hide the next cell or silently erase a second span format',()=>{
  const merge=n=>{
    const cells=n.content[0].content;
    cells[0].attrs.colspan=2;
    cells[0].content[0].content[0].text+=' B';
    cells.splice(1,1);
  };
  const body='\\begin{tabular}{lcr}\r\n   A % keep\r\n  & B & C \\\\ \r\n  D & E  & F  \\\\\r\n\\end{tabular}';
  assert.equal(edit(body,merge),body.replace('A % keep\r\n  & B','\\multicolumn{2}{l}{A % keep\r\n B}'));
  const source='\\begin{document}\n'+body.replace('A % keep\r\n  & B','A  & \\multicolumn{1}{|c|}{B}')+'\n\\end{document}';
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(source,doc);
  merge(doc.content[0]);
  assert.equal(richSourceChanges(projection,doc),null);
});
