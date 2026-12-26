import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,richSourceChanges,structuralProseDraft,standaloneParagraphDraft,prepareSourceTransaction,importEditorBlocks,inlineSourceRange} from '../apps/web/src/editor/source-sync.js';

const wrap=body=>'\uFEFF% preamble\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
const doc=source=>({type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)});
const apply=(source,changes)=>changes?.reduceRight((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),source);

test('a protected call inside a font group keeps editable text, marks and paragraph indentation',()=>{
  const read=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(raw=>importEditorBlocks(raw))});
  for(const command of ['textbf','textit','emph']){
    const body='Left \\'+command+'{pre \\opaque* [opt] {a} post} end.';
    const source=wrap(body),doc=read(source),projection=sourceProjection(source,doc);
    const children=doc.content[0].content;
    assert.equal(children[2].attrs.source,'\\opaque* [opt] {a}');
    assert.equal(children[1].text,'pre ');
    for(const prefix of ['\\noindent ','\\indent ']){
      const draft=source.replace(body,prefix+body);
      assert.equal(prepareSourceTransaction(projection,read(draft))?.draft,draft);
    }
    const after=structuredClone(doc);
    after.content[0].content[1].text='edited ';
    assert.equal(prepareSourceTransaction(projection,after)?.draft,source.replace('pre ','edited '));
    const off=structuredClone(doc);
    const leaf=off.content[0].content[1];
    leaf.marks=leaf.marks.filter(m=>m.type==='latexStyle');
    const draft=prepareSourceTransaction(projection,off)?.draft;
    assert.ok(draft?.includes('Left pre '));
    assert.ok(draft.includes('\\opaque* [opt] {a} post} end.'));
  }
});

test('physical CJK line boundaries retain source ownership without inserting glue',()=>{
  const source='\\documentclass{ctexart}\r\n'+wrap('哈  \r\n  哈\r\nEnglish\r\nwords');
  const read=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(raw=>importBlocks(raw,{documentClass:'ctexart'}))});
  const before=read(source),expected=source.replace('  哈','  中哈');
  assert.equal(before.content[0].content.map(n=>n.text).join(''),'哈哈 English words');
  assert.equal(apply(source,richSourceChanges(sourceProjection(source,before),read(expected),{editProse:true})),expected);
  assert.equal(importBlocks('哈\n哈',{documentClass:'article'})[0].content.map(n=>n.text).join(''),'哈 哈');
});

test('editing a CJK join preserves the line, indentation and exactly the typed spaces (#259)',()=>{
  const read=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(raw=>importEditorBlocks(raw,{documentClass:'ctexart'}))});
  for(const [boundary,kept] of [['\n','%\n'],['  \r\n  ','%  \r\n  '],['% keep\n  ','% keep\n  ']]){
    let source='\\documentclass{ctexart}\r\n'+wrap('哈'+boundary+'哈');
    const before=read(source);
    assert.equal(before.content[0].content.map(n=>n.text).join(''),'哈哈');
    const expected=source.replace('哈'+boundary+'哈','哈'+kept+'哈');
    let doc=before;
    for(const n of [1,2,3,2,1]){
      const after=structuredClone(before);
      after.content[0].content=[{type:'text',text:'哈',marks:[]},
        {type:'text',text:' '.repeat(n),marks:[{type:'typedSpace'}]},{type:'text',text:'哈',marks:[]}];
      const tx=prepareSourceTransaction(sourceProjection(source,doc),after);
      assert.equal(tx?.draft,expected.replace(kept+'哈',kept+'\\ '.repeat(n)+'哈'));
      assert.equal(read(tx.draft).content[0].content.map(n=>n.text).join(''),'哈'+' '.repeat(n)+'哈');
      doc=after;
      source=tx.draft;
    }
  }
});

test('a mid-paragraph float keeps one line and independent cell and prose source spans',()=>{
  const table='\\begin{table}[htbp]\r\n  \\begin{tabular}{cc} A & B \\\\ C & D \\end{tabular}\r\n\\end{table}';
  const source=wrap('left\r\n'+table+'\r\nright');
  const before=doc(source),projection=sourceProjection(source,before);
  assert.deepEqual(before.content.map(n=>n.type),['paragraph','table']);
  assert.equal(before.content[0].content.map(n=>n.text).join(''),'left right');
  for(const expected of [source.replace('left','Left'),source.replace('right','Right'),wrap('leX'+table+'ght')]){
    assert.equal(apply(source,richSourceChanges(projection,doc(expected),{editProse:true})),expected);
  }
  const after=structuredClone(before);
  after.content[1].content[0].content[0].content[0].content[0].text='Z';
  assert.equal(apply(source,richSourceChanges(projection,after,{editProse:true})),source.replace('A &','Z &'));
  assert.deepEqual(doc(source.replace('htbp','H')).content.map(n=>n.type),['paragraph','table','paragraph']);
  assert.deepEqual(doc(source.replace('right','\r\nright')).content.map(n=>n.type),['paragraph','table','paragraph']);
  assert.deepEqual(importBlocks('A\\begin{figure}[ht]\\rule{2cm}{1cm}\\end{figure}B').map(n=>n.type),['paragraph','documentImage']);
});
function edit(source,expected) {
  const before=doc(source),after=doc(expected);
  const patch=structuralProseDraft(source,before,after);
  assert.equal(patch?.draft,expected);
  const changes=richSourceChanges(sourceProjection(source,before),after,{editProse:true});
  assert.equal(apply(source,changes),expected);
  assert.deepEqual(doc(patch.draft),after);
  return patch;
}

test('a new wrapper and its next edits reuse the same authored paragraph and delimiter',()=>{
  const source=wrap('\\unknown{keep}\n\nA\\par\r\nAlpha \\emph{word} text');
  let projection=sourceProjection(source,doc(source));
  const change=expected=>{
    const result=prepareSourceTransaction(projection,doc(expected));
    assert.equal(result?.draft,expected);
    assert.equal(apply(projection.text,result.changes),expected);
    assert.equal(result.projection.text,expected);
    projection=result.projection;
  };
  const list=source.replace('Alpha','\\begin{itemize}\r\n\\item Alpha').replace(' text',' text\r\n\\end{itemize}');
  change(list);
  change(list.replace('word','changed'));
  change(source.replace('word','changed'));
  change(source.replace('Alpha','\\noindent Alpha').replace('word','changed'));
  const original=projection.text;
  assert.equal(prepareSourceTransaction(projection,doc(original.replace('\\unknown{keep}','lost'))),null);
  assert.equal(projection.text,original);
  change(original.replace('changed','again'));
});
test('a structural edit transfers only the selected owners and keeps the next edit writable',()=>{
  const source=wrap('\\unknown{keep}\r\n\r\nOne \\emph{word}\r\n\r\nTwo % note');
  const list=wrap('\\unknown{keep}\r\n\r\n\\begin{itemize}\r\n\\item One \\emph{word}\r\n\\item Two % note\r\n\\end{itemize}');
  const converted=prepareSourceTransaction(sourceProjection(source,doc(source)),doc(list));
  assert.equal(converted?.draft,list);
  assert.equal(apply(source,converted.changes),list);
  const edited=list.replace('word','edited');
  assert.equal(prepareSourceTransaction(converted.projection,doc(edited))?.draft,edited);
  const mixed=wrap('One\r\n\r\n\\section{Title}\r\n\r\nTwo');
  const replacement=prepareSourceTransaction(sourceProjection(mixed,doc(mixed)),doc(wrap('New')));
  assert.equal(replacement?.draft,wrap('New'));
  assert.equal(prepareSourceTransaction(sourceProjection(source,doc(source)),doc(wrap('New'))),null);
});

test('clearing a paragraph with a comment leaves a writable caret before the comment',()=>{
  const source=wrap('One % note\r\n\r\nTwo');
  const empty={type:'doc',content:[{type:'paragraph'}]};
  const cleared=prepareSourceTransaction(sourceProjection(source,doc(source)),empty);
  assert.equal(cleared?.draft.trim().includes('% note'),true);
  const typed=standaloneParagraphDraft(cleared.draft,cleared.projection,JSON.stringify(empty),empty,doc(wrap('New')),0);
  assert.equal(typed?.draft,cleared.draft.replace('% note','New% note'));
});

test('a heading keeps its opaque inline command while adjacent words remain writable',()=>{
  const title='\\section{Left \\custom{fixed} right}';
  const [heading]=importEditorBlocks(title);
  assert.equal(heading.type,'heading');
  assert.equal(heading.content[1].type,'rawInline');
  const range=inlineSourceRange(title,heading,1);
  assert.equal(title.slice(range.from,range.to),'\\custom{fixed}');
  const base=sourceProjection(wrap(title),{type:'doc',content:[heading]});
  const changed={type:'doc',content:importEditorBlocks(title.replace('right','edited'))};
  assert.equal(prepareSourceTransaction(base,changed)?.draft,wrap(title.replace('right','edited')));
  assert.equal(prepareSourceTransaction(base,doc(wrap('\\section{Lost}'))),null);
});

test('cutting across pages leaves a writable paragraph and keeps surrounding source',()=>{
  const source=wrap('A\r\n\r\n\\newpage\r\n\r\nB');
  const empty={type:'doc',content:[{type:'paragraph'}]};
  const cut=prepareSourceTransaction(sourceProjection(source,doc(source)),empty);
  assert.equal(cut?.draft,wrap('\r\n\r\n'));
  const next=prepareSourceTransaction(cut.projection,doc(wrap('Next')));
  assert.deepEqual(doc(next.draft),doc(wrap('Next')));
});
test('changing list labels preserves CRLF and the following edit',()=>{
  const source=wrap('\\begin{enumerate}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{enumerate}');
  const model=doc(source),base=sourceProjection(source,model);
  model.content[0].attrs.labelStyle='lower-alpha';
  const result=prepareSourceTransaction(base,model);
  const styled=source.replace('\\begin{enumerate}','\\begin{enumerate}[label=\\protect\\alphalph{\\arabic*}.]');
  assert.equal(result?.draft,styled);
  const edited=styled.replace('Beta','Beta2');
  assert.equal(prepareSourceTransaction(result.projection,doc(edited))?.draft,edited);
});
test('temporary formula slots never become source and remain editable at the next revision',()=>{
  for(const body of ['Before $x$ after','\\[x\\]','\\begin{equation}x\\end{equation}']){
    const source=wrap(body),model=doc(source);
    let projection=sourceProjection(source,model);
    const node=model.content[0];
    const formula=node.type==='mathBlock'?node:node.content.find(c=>c.type==='math');
    for(const denominator of ['\\placeholder{}','2']){
      formula.attrs.latex='\\frac{1}{'+denominator+'}';
      const result=prepareSourceTransaction(projection,model);
      assert.equal(result?.draft,source.replace('x',denominator==='2'?'\\frac{1}{2}':'\\frac{1}{}'));
      projection=result.projection;
    }
  }
});
test('one transaction edits either side of formulas and aliased marks, then continues at rebased offsets',()=>{
  const source=wrap('Start \\emph{one} % anchor\r\n$x$ with \\textsl{two}.\n\nEnd \\ldots and \\TeX.');
  const changed=source.replace('Start','开始').replace('one','longer').replace('two','二').replace('End','Final');
  const patch=edit(source,changed);
  assert.equal(patch.changes.length,4);
  const next=changed.replace('and','next to');
  assert.equal(standaloneParagraphDraft(changed,patch.projection,JSON.stringify(doc(changed)),doc(changed),doc(next),1)?.draft,next);
});
test('delete a formatted paragraph without dropping neighboring blank lines or its comment',()=>{
  const body='First\r\n\t\n\\emph{remove} % keep\r\nthis\n\nLast.';
  edit(wrap(body),wrap(body.replace('\\emph{remove} ','').replace('this\n\n','')));
});
test('cross-paragraph replacement retains inline and gap comments and escaped percent',()=>{
  const source=wrap('A \\emph{left} gone% keep\r\n\r\n% right\nOld \\% tail\n\nOutside.');
  edit(source,source.replace('gone% keep\r\n\r\n% right\nOld ','NEW% keep\r\n% right\n'));
});
test('one visual edit across formatting boundaries leaves protected spellings alone',()=>{
  const source=wrap('Intro \\textsl{keep} left \\emph{middle} right \\footnote [2]{unchanged}\\newline tail');
  const after=source.replace('left \\emph{middle} right','X');
  const before=doc(source),projection=sourceProjection(source,before);
  assert.equal(standaloneParagraphDraft(source,projection,JSON.stringify(before),before,doc(after),0)?.draft,after);
});
test('a selection spanning two mark interiors preserves the spelling of both wrappers',()=>{
  const original=wrap('Lead \\textbf{bold} \\emph{italic} tail. % keep');
  edit(original,original.replace('bold} \\emph{italic','bo}\\emph{alic'));
});
test('typing into an Enter-created gap reuses the actual source separator',()=>{
  const input='Child.\r\n\r\nNext.\r\n';
  const model={type:'doc',content:parseDocument(input,{fragment:true}).blocks.flatMap(importBlocks)};
  const split=structuredClone(model);
  split.content.splice(1,0,{type:'paragraph'});
  const typed=structuredClone(split);
  typed.content[1]={type:'paragraph',content:[{type:'text',text:'New'}]};
  const write=(source,old,next)=>apply(source,richSourceChanges(sourceProjection(source,old,{fragment:true}),next,{editProse:true}));
  const intermediate=write(input,model,split);
  assert.equal(write(intermediate,split,typed),input.replace('Next.', 'New\r\n\r\nNext.'));
});

test('a split and a separate edit leave intervening comments and markup byte-identical',()=>{
  const source=wrap('One\r\n\r\nTwo \\emph{mark}. % preserve\r\n\nThree\n\nLast');
  const next=source.replace('One','OneX').replace('Three','Th\n\nree');
  edit(source,next);
});
test('explicit paragraph commands own their delimiters across edits and joins',()=>{
  const source=wrap('A\\par\r\n  B \\TeX\\par\tC');
  const updated=source.replace('B ', 'Edited ');
  edit(source,updated);
  const inserted=updated.replace('Edited','New\\par\r\n  Edited');
  edit(updated,inserted);
  edit(inserted,updated);
  edit(updated,updated.replace('\\TeX\\par\tC','\\TeX{}C'));
});
test('a nested mark split reopens the original commands; a cross-run deletion balances them',()=>{
  const source=wrap('Alpha \\emph{two \\textbf{bold} words} tail');
  edit(source,source.replace('bold','bo}}\r\n\r\n\\emph{\\textbf{ld'));
  edit(source,source.replace('\\textbf{bold} wo',''));
});

test('formatting one run preserves both comment joins and physical CJK joins',()=>{
  for(const [old,marked] of [['Hello% keep\r\nworld','H\\textbf{e}llo% keep\r\nworld'],
    ['甲乙\r\n丙丁','甲\\textbf{乙}%\r\n丙丁']]){
    const read=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(raw=>importEditorBlocks(raw,{documentClass:'ctexart'}))});
    const source='\\documentclass{ctexart}\r\n'+wrap(old),expected=source.replace(old,marked);
    const change=prepareSourceTransaction(sourceProjection(source,read(source)),read(expected));
    assert.equal(change?.draft,expected);
    assert.equal(apply(source,change.changes),expected);
  }
});

test('wrapping prose keeps a float as a sibling and its bytes intact',()=>{
  const table='\\begin{table}\\begin{tabular}{cc}A & B \\\\C & D\\end{tabular}\\end{table}';
  const source=wrap('Hello\r\n'+table+'\r\nworld');
  const after=doc(source);
  after.content[0]={type:'bulletList',content:[{type:'listItem',content:[after.content[0]]}]};
  const result=prepareSourceTransaction(sourceProjection(source,doc(source)),after);
  assert.equal(result?.draft,wrap('\\begin{itemize}\r\n\\item Hello\r\nworld\r\n\\end{itemize}\r\n'+table));
  assert.deepEqual(doc(result.draft).content.map(n=>n.type),['bulletList','table']);
});

test('a split in a tabular cell survives reimport, typing and joining',()=>{
  const source=wrap('\\begin{tabular}{cc}Hello & B \\\\C & D\\end{tabular}');
  const after=doc(source);
  const cell=after.content[0].content[0].content[0];
  cell.content=['H','','ello'].map(value=>({type:'paragraph',content:value?[{type:'text',text:value,marks:[]}]:[]}));
  const pair=structuredClone(after);
  pair.content[0].content[0].content[0].content.splice(1,1);
  const split=prepareSourceTransaction(sourceProjection(source,doc(source)),pair);
  assert.equal(split?.draft,source.replace('Hello','\\shortstack{\\strut{}H\\\\\\strut{}ello}'));
  const merged=source.replace('Hello','H\n\nello');
  const editedMerge=merged.replace('ello','ello!');
  assert.equal(prepareSourceTransaction(sourceProjection(merged,doc(merged)),doc(editedMerge))?.draft,editedMerge);
  const result=prepareSourceTransaction(sourceProjection(source,doc(source)),after);
  assert.equal(result?.draft,source.replace('Hello','\\shortstack{\\strut{}H\\\\\\strut{}\\\\\\strut{}ello}'));
  assert.deepEqual(doc(result.draft),after);
  const edited=result.draft.replace('ello','ello!');
  const next=prepareSourceTransaction(result.projection,doc(edited));
  assert.equal(next?.draft,edited);
  assert.equal(prepareSourceTransaction(next.projection,doc(source))?.draft,source);
});

test('a display on the trailing typing line never replaces the preceding block',()=>{
  for(const raw of [
    '\\includegraphics[width=7.357cm]{portrait.png}',
    '\\begin{multicols}{2}\r\nAlpha\r\n\r\nBravo\r\n\\end{multicols}',
    '\\begin{tabular}{cc}a&b\\\\c&d\\end{tabular}',
  ]){
    const text=wrap(raw);
    const before=doc(text);
    before.content.push({type:'paragraph'});
    const projection=sourceProjection(text,before);
    const after={...before,content:[...before.content.slice(0,-1),{type:'mathBlock',attrs:{latex:'x'}}]};
    const result=prepareSourceTransaction(projection,after);
    assert.ok(result,raw);
    assert.equal(result.changes.length,1);
    const [{from,to,insert}]=result.changes;
    assert.equal(from,to);
    assert.ok(from>=text.indexOf(raw)+raw.length);
    assert.equal(insert.trim(),'\\[\r\nx\r\n\\]');
    assert.equal(result.draft.slice(0,from)+result.draft.slice(from+insert.length),text);
    assert.equal(doc(result.draft).content.at(-1).type,'mathBlock');
  }
});
