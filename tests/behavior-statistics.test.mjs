import test from 'node:test';
import assert from 'node:assert/strict';
import {installDocumentStatus} from '../apps/web/src/ui/document-status.mjs';
import {Schema} from '@tiptap/pm/model';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {EditorSelection,EditorState as CodeState} from '@codemirror/state';
function count(text,options={}){
  const schema=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'text*'},text:{inline:true}}});
  const doc=schema.node('doc',null,[schema.node('paragraph',null,schema.text(text))]);
  const selection=TextSelection.create(doc,1,options.end??1);
  const state=EditorState.create({schema,doc,selection});
  const code=CodeState.create({doc:text,extensions:[CodeState.allowMultipleSelections.of(true)],
    selection:options.ranges&&EditorSelection.create(options.ranges.map(r=>EditorSelection.range(...r)))});
  const editor={schema,state,on(){},isEditable:!options.locked};
  const calls=[];
  function node(){return {children:[],append(...els){this.children.push(...els)},toggleAttribute(k,v){this[k]=v},dataset:{},addEventListener(){},setAttribute(){},removeAttribute(){},querySelector:()=>null}}
  globalThis.window=node();globalThis.document={...node(),createElement:node};
  globalThis.requestAnimationFrame=f=>calls.push(f);
  const sourceView={hidden:!options.code,editorView:{state:code}};
  const status=installDocumentStatus({editor,sourceView,paper:node(),getNative:()=>options.native});
  calls.shift()();
  const [words,chars]=status.counts.children;
  return {selection:status.counts['data-selection'],words:parseInt(words.textContent.match(/\d+/)[0]),chars:parseInt(chars.textContent.match(/\d+/)[0])};
}

test("只读正文选择文字后仍显示全文统计", () => assert.equal(count('abc def',{locked:true,end:4}).chars,3));
test("只读原生正文忽略实际选中的文本", () => assert.equal(count('abc def',{locked:true,native:{statusSelection:()=> 'abc'}}).words,1));
test("源码多选不相邻国旗区域符号被拼成一个字符", () => assert.equal(count('🇦x🇧',{code:true,ranges:[[0,2],[3,5]]}).chars,2));
