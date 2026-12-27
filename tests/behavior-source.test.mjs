import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState,EditorSelection} from '@codemirror/state';
import {history,undo,redo,undoDepth} from '@codemirror/commands';
import {insertLatexSnippet,latexAssist} from '../apps/web/src/editor/latex-assist.js';
import {toolbarSnippets} from '../apps/web/src/editor/latex-snippets.js';
import {sourceWithEndings,sourceEolExtensions} from '../apps/web/src/editor/source-eol-state.js';
import {textPatch} from '../apps/web/src/editor/source-boundaries.mjs';
import {minimalChange} from '../apps/web/src/editor/math-align.mjs';
import {labelSourceZoom,createPreviewControls} from '../apps/web/src/editor/source-presentation.js';
function code(raw='abc',ranges=[[0,3]],readOnly=false){
  const selection=EditorSelection.create(ranges.map(r=>EditorSelection.range(...r)),ranges.length-1);
  const v={state:EditorState.create({doc:raw.replace(/\r\n?/g,'\n'),selection,extensions:[history(),sourceEolExtensions(raw),EditorState.allowMultipleSelections.of(true),EditorState.readOnly.of(readOnly),latexAssist()]}),
    dispatch(tr){v.state=tr.state??v.state.update(tr).state},focus(){},text:()=>sourceWithEndings(v.state)};
  return Object.assign(v,{wrap(spec={text:toolbarSnippets.B}){insertLatexSnippet(v,spec);return v.text()}});
}
function preview(){
  const changes=[];let listener;
  const button=()=>({append(){},setAttribute(){},addEventListener(){}});
  globalThis.document={createElement:button};
  const api=createPreviewControls({panel:{style:{setProperty(){}}},head:button(),preview:{addEventListener:(k,f)=>listener=f},installWheel(){},onChange:v=>changes.push(v)});
  return {api,press:flags=>{listener({key:'+',ctrlKey:true,preventDefault(){},stopPropagation(){},...flags});return changes}};
}

test("反向选区包裹后活动端跑到右端", () => {const v=code('abc',[[3,0]]);v.wrap();assert.ok(v.state.selection.main.head<v.state.selection.main.anchor)});
test("多个源码选区加粗只修改主选区", () => assert.equal(code('a b',[[0,1],[2,3]]).wrap(),'\\textbf{a} \\textbf{b}'));
test("只读源码仍能通过模板命令修改", () => assert.equal(code('abc',undefined,true).wrap(),'abc'));
test("源码片段插入抢走尚在合成的文字", () => {const v=code();v.composing=true;assert.equal(v.wrap(),'abc')});
test("带 CRLF 的显式光标偏移超出 CodeMirror 文档长度", () => {const v=code();v.wrap({text:'a\r\nb',selectionStart:4});assert.equal(v.state.selection.main.head,3)});
test("源码插入片段覆盖完全相同选择时制造空撤销记录", () => {const v=code();v.wrap({text:'abc',selectionStart:0,selectionEnd:3});assert.equal(undoDepth(v.state),0)});
test("跨段源码替换将保留行数的混合换行全部同化", () => {const v=code('a\r\nb\nc',[[0,5]]);v.dispatch({changes:{from:0,to:5,insert:'A\nB\nC'}});assert.equal(v.text(),'A\r\nB\nC')});
test("正文转源码差异切开 UTF16 代理对产生无效补丁", () => assert.equal(textPatch('A😀','A😁')[0].from,1));
test("源码修改单个换行只提交半个 CRLF", () => assert.deepEqual(textPatch('a\r\nb','a\nb'),[{from:1,to:3,insert:'\n'}]));
test("公式替换数学字母时被切为半个 Unicode 字符", () => assert.equal(minimalChange('𝑥','𝑦')[0].from,0));
test("预览接管已被处理的缩放快捷键", () => assert.deepEqual(preview().press({defaultPrevented:true}),[]));
test("分屏预览在键码 229 的输入法事件期间缩放", () => assert.deepEqual(preview().press({keyCode:229}),[]));
test("预览已到上限仍发送越界缩放值", () => {const p=preview();p.api.setZoom(300);assert.deepEqual(p.press({}),[])});
test("非美式键盘按物理减号无法缩小预览", () => assert.deepEqual(preview().press({key:'ß',code:'Minus'}),[90]));
test("源码字号重置按钮把当前字号误报为将恢复的值", () => {const button={setAttribute(){}};labelSourceZoom(button,23);assert.match(button.title,/16px/)});
