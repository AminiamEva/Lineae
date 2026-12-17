import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema,Fragment} from '@tiptap/pm/model';
import {EditorState} from '@tiptap/pm/state';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {importEditorBlocks,inlineSourceRange,sourceProjection,standaloneParagraphDraft,richSourceChanges,structuralProseDraft} from '../apps/web/src/editor/source-sync.js';

const schema=new Schema({
  nodes:{doc:{content:'paragraph+'},paragraph:{content:'inline*'},text:{group:'inline'},
    rawInline:{group:'inline',inline:true,atom:true,attrs:{source:{},label:{}}},
    math:{group:'inline',inline:true,attrs:{latex:{},delimiter:{default:'$'},display:{default:false}}}},
  marks:{bold:{},italic:{},textCommand:{attrs:{name:{}}}},
});
const read=text=>{
  const doc=schema.nodeFromJSON({type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)});
  // Simulate the editor's adjacent-text normalization across hidden tokens.
  return doc.copy(Fragment.fromArray(doc.content.content.map(p=>p.copy(Fragment.fromArray(p.content.content)))));
};
const wrap=body=>'\\begin{document}\r\n'+body+'\r\n\r\nTail.\n\\end{document}% original';
test('recover independent edits around repeated opaque commands without rewriting either owner',()=>{
  const call='\\custom[opt]{a{b}}{c}',body='左'+call+'中'+call+'右',source=wrap(body+'\\par');
  const doc=schema.nodeFromJSON({type:'doc',content:parseDocument(source).blocks.flatMap(raw=>importEditorBlocks(raw))});
  const state=EditorState.create({doc}),before=doc.toJSON(),projection=sourceProjection(source,before);
  const first=before.content[0];
  assert.deepEqual(first.content.map(n=>n.type),['text','rawInline','text','rawInline','text']);
  const range=inlineSourceRange(body,first,3);
  assert.equal(range.from,body.lastIndexOf(call));
  assert.equal(body.slice(range.from,range.to),call);
  const tr=state.tr.insertText('丙',5,6).insertText('乙',3,4).insertText('甲',1,2);
  const expected=source.replace(body,'甲'+call+'乙'+call+'丙');
  const edit=standaloneParagraphDraft(source,projection,JSON.stringify(before),before,tr.doc.toJSON(),0,tr);
  assert.equal(edit?.draft,expected);
  assert.equal(edit.changes.length,3);
  const deletion=state.tr.delete(2,3);
  assert.equal(richSourceChanges(projection,deletion.doc.toJSON(),{editProse:true,transaction:deletion}),null);
  assert.equal(importEditorBlocks('左\\custom{unclosed 右')[0].type,'raw');
});
test('typing after Enter keeps an existing explicit paragraph break after the new text',()=>{
  for(const suffix of ['\r\n\r\nEnd','\r\nEnd','']){
    const source='\\begin{document}\r\nabc\\par'+suffix+'\r\n\\end{document}';
    const state=EditorState.create({doc:read(source)}),split=state.tr.split(4);
    const before=split.doc.toJSON();
    const patch=structuralProseDraft(source,state.doc.toJSON(),before,{transaction:split});
    assert.equal(patch.draft,source.replace('abc','abc\\par\r\n\r\n\\strut{}'));
    assert.equal(read(patch.draft).childCount,split.doc.childCount);
    const input=state.apply(split).tr.insertText('中',6);
    const typed=standaloneParagraphDraft(patch.draft,patch.projection,JSON.stringify(before),before,input.doc.toJSON(),1,input);
    assert.equal(typed?.draft,source.replace('abc','abc\\par\r\n\r\n中'));
    assert.ok(read(typed.draft).eq(input.doc));
  }
});
function write(source,edit,expected){
  const state=EditorState.create({doc:read(source)}),tr=edit(state.tr);
  const before=state.doc.toJSON(),after=tr.doc.toJSON();
  const projection=sourceProjection(source,before);
  const standalone=standaloneParagraphDraft(source,projection,JSON.stringify(before),before,after,0,tr);
  assert.equal(standalone?.draft,expected);
  const changes=richSourceChanges(projection,after,{editProse:true,transaction:tr});
  assert.equal(changes?.reduceRight((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),source),expected);
  assert.ok(read(expected).eq(tr.doc));
  assert.equal(standalone.projection.text,expected);
  return standalone.draft;
}

test('a real replacement owns both visible sides, not the intervening comments or layout commands',()=>{
  const source=wrap('alpha% preserve \t\r\n% second\nomega\\hspace{2pt}end');
  const first=write(source,tr=>tr.insertText('Z',2,10),wrap('aZ% preserve \t\r\n% second\na\\hspace{2pt}end'));
  write(first,tr=>tr.insertText('中文',3,6),wrap('aZ% preserve \t\r\n% second\n中文\\hspace{2pt}d'));
});
test('repeated text uses the actual PM offset, including disjoint edits in one paragraph',()=>{
  const source=wrap('aa% hidden\r\naa');
  write(source,tr=>tr.insertText('a',1),wrap('aaa% hidden\r\naa'));
  write(source,tr=>tr.insertText('a',1).insertText('X',6),wrap('aaa% hidden\r\naaX'));
});
test('PM merged siblings retain separate physical spellings for boundary and cross-scope edits',()=>{
  const original=wrap('Left \\emph{abc}\\textsl{def} right.');
  write(original,tr=>tr.insertText('X',7,11),wrap('Left \\emph{aX}\\textsl{f} right.'));
  write(original,tr=>tr.insertText('Q',9),wrap('Left \\emph{abc}\\textsl{Qdef} right.'));
});
test('a formula between repeated text runs remains outside the user edit',()=>{
  const source=wrap('A $x^2$ abc% keep\nabc');
  write(source,tr=>tr.insertText('中',7,10),wrap('A $x^2$ ab中% keep\nc'));
});
test('a hidden control word cannot absorb the newly exposed letters',()=>{
  const source=wrap('a\\medskip!end');
  write(source,tr=>tr.delete(2,3),wrap('a\\medskip{}end'));
  write(wrap('a\\medskip{}end'),tr=>tr.insertText('x',1,4),wrap('x\\medskip{}d'));
});
test('a command with an authored delimiter does not prevent editing nearby text islands',()=>{
  const source=wrap('\\copyright abc% keep\r\ndef.');
  write(source,tr=>tr.insertText('Z',3,6),wrap('\\copyright aZ% keep\r\nef.'));
});
test('a split inside a nested scope preserves its comment and reopens the physical commands',()=>{
  const source=wrap('Left \\emph {in \\textbf{ab% keep\r\ncd} end}.');
  const state=EditorState.create({doc:read(source)}),tr=state.tr.split(11);
  const expected=wrap('Left \\emph {in \\textbf{ab% keep\r\n}}\r\n\r\n\\emph {\\textbf{cd} end}.');
  const patch=structuralProseDraft(source,state.doc.toJSON(),tr.doc.toJSON(),{transaction:tr});
  assert.equal(patch?.draft,expected);
  assert.ok(read(expected).eq(tr.doc));
});

test('inline math on a new final line leaves the document closer intact for subsequent typing',()=>{
  for(const eol of ['\n','\r\n']){
    const text=['\\begin{document}','Before\\par','','\\end{document}% keep'].join(eol);
    const blank=schema.nodes.paragraph.create();
    const doc=read(text),before=doc.copy(doc.content.append(Fragment.from(blank)));
    const state=EditorState.create({doc:before});
    const inserted=state.tr.insert(before.content.size-1,schema.nodes.math.create({latex:'x'}));
    const formula=inserted.doc.toJSON();
    const projection=sourceProjection(text,before.toJSON());
    const changes=richSourceChanges(projection,formula);
    const draft=changes.reduceRight((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),text);
    assert.equal(draft,text.replace('\\end{document}','$x$'+eol+'\\end{document}'));
    const typed=state.apply(inserted).tr.insertText('Z',inserted.doc.content.size-1);
    const result=standaloneParagraphDraft(text,projection,JSON.stringify(before.toJSON()),formula,typed.doc.toJSON(),1,typed);
    assert.equal(result?.draft,draft.replace('$x$','$x$Z'));
  }
});
