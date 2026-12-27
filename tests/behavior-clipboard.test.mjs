import test from 'node:test';
import assert from 'node:assert/strict';
import {createClipboard} from '../apps/web/src/editor/clipboard.js';
const cutRange=()=>({ranges:[[0,1]]});
function scenario(kind='body',data={text:'a'}){
  const writes=[],edits=[];
  const state={selection:{ranges:[{from:0,to:1}],eq:()=>true,$from:{parent:{type:{spec:{code:kind==='code'}}}}},doc:{},sliceDoc:()=>'x',replaceSelection:s=>({insert:s})};
  const field={isConnected:true,value:'x',selection:cutRange(),getValue:()=> 'x',focus(){},executeCommand(cmd){edits.push(cmd);return true},dispatchEvent:()=>{}};
  const view={state,hasFocus:true,dispatch:tr=>edits.push(tr)};
  const owner={field:kind==='math'?field:null,view:kind==='source'?view:null,native:null,generation:1};
  const chain={focus:()=>chain,setMeta:()=>chain,insertContent:c=>{edits.push(c);return chain},run:()=>true};
  const editor={state,chain:()=>chain,schema:{marks:{},text:s=>({toJSON:()=>({type:'text',text:s})})},view:{}};
  const io={writeText:async s=>writes.push(s),readText:async()=>data.text};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:io}});
  globalThis.window={lineaeDesktop:{readClipboard:async()=>data}};
  const cb=createClipboard(editor,{getSource:()=>owner.view,getField:()=>owner.field,getNative:()=>owner.native,getGeneration:()=>owner.generation});
  return {cb,io,owner,view,field,editor,state,writes,edits,chain};
}
function htmlOnly(io,html){
  delete window.lineaeDesktop;
  window.ClipboardItem=class {};
  io.read=async()=>[{types:['text/html'],getType:async()=>new Blob([html])}];
}

test("源码剪切等待写入时切换编辑视图仍删原文", async () => {const {cb,owner,edits}=scenario('source');const pending=cb.cut();owner.view=null;await pending;assert.deepEqual(edits,[])});
test("源码失焦后剪切仍提交删除", async () => {const {cb,view,edits}=scenario('source');const pending=cb.cut();view.hasFocus=false;await pending;assert.deepEqual(edits,[])});
test("源码剪切只读区域仍可修改", async () => {const {cb,state,edits}=scenario('source');state.readOnly=true;await cb.cut();assert.deepEqual(edits,[])});
test("只读源码粘贴仍派发修改", async () => {const {cb,state}=scenario('source');state.readOnly=true;assert.equal(await cb.paste(),false)});
test("多光标无选区复制会用换行覆盖剪贴板", async () => {const {cb,state,writes}=scenario('source');state.selection.ranges=[{from:1,to:1},{from:2,to:2}];state.sliceDoc=()=>'';await cb.copy();assert.deepEqual(writes,[])});
test("源码多选粘贴把逐行文本重复插入每个选区", async () => {const {cb,state,edits}=scenario('source',{text:'a\nb'});state.selection.ranges.push({from:2,to:3});state.changeByRange=fn=>({parts:state.selection.ranges.map(fn)});await cb.paste();assert.deepEqual(edits[0].parts.map(p=>p.changes.insert),['a','b'])});
test("输入法组合中源码粘贴打断合成", async () => {const {cb,view}=scenario('source');view.composing=true;assert.equal(await cb.paste(),false)});
test("源码粘贴等待时被替换的编辑器仍收到派发", async () => {const {cb,owner}=scenario('source');const op=cb.paste();owner.view=null;assert.equal(await op,false)});
test("公式剪切延迟完成抢回已移动选区", async () => {const {cb,field,edits}=scenario('math');const pending=cb.cut();field.selection={ranges:[[1,1]]};await pending;assert.deepEqual(edits,[])});
test("公式剪切切换公式后仍删除旧内容", async () => {const {cb,owner,edits}=scenario('math');const pending=cb.cut();owner.field=null;await pending;assert.deepEqual(edits,[])});
test("公式命令被拒后仍报告粘贴成功", async () => {const {cb,field}=scenario('math');field.executeCommand=()=>false;assert.equal(await cb.paste(),false)});
test("只读公式仍被发出剪切输入事件", async () => {const {cb,field,edits}=scenario('math');field.readOnly=true;await cb.cut();assert.deepEqual(edits,[])});
test("正文代码多行粘贴转成非法硬换行节点", async () => {const {cb,edits}=scenario('code',{text:'a\r\nb'});await cb.paste('text');assert.deepEqual(edits[0],[{type:'text',text:'a\nb'}])});
test("代码块普通粘贴导入外部富格式", async () => {const {cb,edits}=scenario('code',{text:'a',html:'<i>a</i>'});await cb.paste();assert.deepEqual(edits[0],[{type:'text',text:'a'}])});
test("只含 HTML 的剪贴板因缺少纯文本接口无法粘贴", async () => {const {cb,io,edits}=scenario();htmlOnly(io,'<i>x</i>');delete io.readText;await cb.paste();assert.equal(edits[0],'<i>x</i>')});
test("多项剪贴板将第一项的 HTML 与第二项的纯文本拼接", async () => {const {cb,io,edits}=scenario();htmlOnly(io,'<i>x</i>');const read=io.read;io.read=async()=>[{types:['text/plain'],getType:()=>new Blob(['first'])},...await read()];await cb.paste();assert.equal(edits[0][0].text,'first')});
test("正文文稿切换后相同空文档仍接收旧粘贴", async () => {const {cb,owner}=scenario();const op=cb.paste();owner.generation++;assert.equal(await op,false)});
test("原生正文接管后富文本粘贴仍获焦提交", async () => {const {cb,owner}=scenario();const op=cb.paste();owner.native={};assert.equal(await op,false)});
test("粘贴读盘期间启动正文输入法仍提交", async () => {const {cb,editor}=scenario();const op=cb.paste();editor.view.composing=true;assert.equal(await op,false)});
test("正文锁定状态仍允许命令粘贴", async () => {const {cb,editor}=scenario();editor.isEditable=false;assert.equal(await cb.paste(),false)});
test("编辑器销毁后迟到的剪贴板读取仍修改旧实例", async () => {const {cb,editor}=scenario();const op=cb.paste();editor.isDestroyed=true;assert.equal(await op,false)});
test("插入命令返回失败仍向界面报告成功", async () => {const {cb,chain}=scenario();chain.run=()=>false;assert.equal(await cb.paste(),false)});
test("纯文本模式 HTML 独占剪贴板会回读另一时刻的内容", async () => {const {cb,io,edits}=scenario();htmlOnly(io,'<i>x</i>');io.readText=()=>Promise.resolve('stale');await cb.paste('text');assert.deepEqual(edits,[])});
