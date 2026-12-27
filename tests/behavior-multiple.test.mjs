import test from 'node:test';
import assert from 'node:assert/strict';
import {MultiSelection} from '../apps/web/src/editor/multi-selection.js';
import {Schema} from '@tiptap/pm/model';
import {EditorState,TextSelection} from '@tiptap/pm/state';
function multi(opts={}){
  const plugin=MultiSelection.config.addProseMirrorPlugins.call({options:{}})[0];
  const schema=new Schema({nodes:{doc:{content:'paragraph+'},paragraph:{content:'text*'},text:{inline:true}}});
  const doc=schema.node('doc',null,[schema.node('paragraph',null,schema.text('abcdef'))]);
  const selection=TextSelection.create(doc,4,6);
  const view={state:EditorState.create({doc,selection,plugins:[plugin]}),dispatch(tr){this.last=tr;this.state=this.state.apply(tr)},...opts};
  view.dispatch(view.state.tr.setMeta(plugin,[{from:1,to:2},{from:4,to:6}]));
  const text=()=>view.state.doc.textContent;
  const key=(key,flags)=>plugin.props.handleKeyDown(view,{key,...flags});
  const paste=(s,flags)=>plugin.props.handleDOMEvents.paste(view,{clipboardData:{getData:()=>s},preventDefault(){},...flags});
  const input=s=>plugin.props.handleTextInput(view,4,6,s);
  const selected=()=>plugin.getState(view.state).length;
  return {key,paste,input,view,text,selected};
}

test("多选粘贴图片没有纯文本时直接删除所有选区", () => {const m=multi();m.paste('');assert.equal(m.text(),'abcdef')});
test("多选粘贴未标注粘贴事务导致钩子漏判", () => {const m=multi();m.paste('x');assert.equal(m.view.last.getMeta('uiEvent'),'paste')});
test("只读多选仍可键盘删除", () => {const m=multi({editable:false});m.key('Delete');assert.equal(m.text(),'abcdef')});
test("禁用编辑时多选粘贴可绕过限制", () => {const m=multi({editable:false});m.paste('x');assert.equal(m.text(),'abcdef')});
test("多选替换文字绕过只读状态", () => {const m=multi({editable:false});m.input('x');assert.equal(m.text(),'abcdef')});
test("输入法处理退格时多选插件抢先删除", () => {const m=multi();m.key('Backspace',{isComposing:true});assert.equal(m.text(),'abcdef')});
test("视图组合期间多选文本替换抢走输入", () => {const m=multi({composing:true});m.input('拼');assert.equal(m.text(),'abcdef')});
test("已取消的粘贴触发二次替换", () => {const m=multi();m.paste('x',{defaultPrevented:true});assert.equal(m.text(),'abcdef')});
test("已由宿主处理的删除键仍修改内容", () => {const m=multi();m.key('Delete',{defaultPrevented:true});assert.equal(m.text(),'abcdef')});
test("Home 移到行首后仍显示旧多选", () => {const m=multi();m.key('Home');assert.equal(m.selected(),0)});
test("程序设置新光标后删除仍作用于旧多选", () => {const m=multi();m.view.dispatch(m.view.state.tr.setSelection(TextSelection.create(m.view.state.doc,3)));m.key('Delete');assert.equal(m.text(),'abcdef')});
test("Ctrl+A 后输入只替换历史多选范围", () => {const m=multi();m.key('a',{ctrlKey:true});assert.equal(m.selected(),0)});
test("多选 Escape 未消费导致同时关闭上层弹窗", () => {const m=multi();assert.equal(m.key('Escape'),true)});
