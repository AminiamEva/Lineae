import test from 'node:test';
import assert from 'node:assert/strict';
import {promptDialog,noticeDialog,confirmDialog,saveChangesDialog} from '../apps/web/src/editor/dialog.js';
function stage(){
  const listeners=new Set(),nodes=[];
  function createElement(tag){
    const events={};
    const node={tag,children:[],attr:{},dataset:{},isConnected:true,setAttribute:(k,v)=>node.attr[k]=v,append:(...a)=>{for(const el of a){node.children.push(el);el.parentElement=node}},
      addEventListener:(k,f)=>events[k]=f,emit:(k,data)=>events[k]?.({target:node,preventDefault(){},...data}),
      remove(){this.isConnected=false},focus(){document.activeElement=this},select(){},close(){this.open=false;this.emit('close')},showModal(){this.open=true},
      querySelectorAll:()=>nodes.filter(item=>['input','button'].includes(item.tag))};
    nodes.push(node);return node;
  }
  const body=createElement('body'),prior=createElement('div');
  globalThis.document={body,activeElement:prior,createElement,addEventListener:(k,f)=>listeners.add(f),removeEventListener:(k,f)=>listeners.delete(f),
    querySelectorAll:()=>body.children.filter(el=>el.isConnected)};
  globalThis.window={};
  function press(key,flags){
    const event={key,target:document.activeElement,preventDefault(){this.defaultPrevented=true},stopPropagation(){},...flags};
    for(const fn of [...listeners])fn(event);
    return event;
  }
  const last=tag=>nodes.filter(n=>n.tag===tag).at(-1);
  const show=(fn=promptDialog)=>{fn({title:'ask'});return {form:last('form'),input:last('input'),back:body.children.at(-1),buttons:nodes.filter(n=>n.tag==='button')}};
  return {press,show,last,prior};
}

test("单行对话框按 Escape 取消候选词同时关闭输入框", () => {const s=stage(),a=s.show();s.press('Escape',{isComposing:true});assert.ok(a.back.isConnected)});
test("通知对话框把输入法的回车当成已确认", () => {const s=stage(),a=s.show(noticeDialog);s.press('Enter',{keyCode:229});assert.ok(a.back.isConnected)});
test("已消费的 Escape 再次关闭确认窗口", () => {const s=stage(),a=s.show(confirmDialog);s.press('Escape',{defaultPrevented:true});assert.ok(a.back.isConnected)});
test("嵌套弹窗一次 Escape 连关两层", () => {const s=stage(),a=s.show();s.show(confirmDialog);s.press('Escape');assert.ok(a.back.isConnected)});
test("关闭弹窗后焦点没有恢复到触发控件", () => {const s=stage();s.show();s.press('Escape');assert.equal(document.activeElement,s.prior)});
test("单行输入缺少读屏可识别名称", () => {const a=stage().show();assert.equal(a.input.attr['aria-label'],'ask')});
test("确认窗口未暴露对话框语义", () => {const a=stage().show(confirmDialog);assert.equal(a.form.attr.role,'dialog')});
test("通知没有可识别的标题关联", () => {const a=stage().show(noticeDialog);assert.equal(a.form.attr['aria-label'],'ask')});
test("焦点在最后一个按钮 Tab 逃到编辑器", () => {const s=stage(),a=s.show();a.buttons.at(-1).focus();s.press('Tab');assert.equal(document.activeElement,a.input)});
test("逆向 Tab 绕过首个输入项进入背景", () => {const s=stage(),a=s.show();s.press('Tab',{shiftKey:true});assert.equal(document.activeElement,a.buttons.at(-1))});
test("右击遮罩立即丢弃正在填写的内容", () => {const a=stage().show();a.back.emit('pointerdown',{button:2});assert.ok(a.back.isConnected)});
test("输入框合成期间表单提交意外关闭", () => {const s=stage(),a=s.show();a.input.emit('compositionstart');a.form.emit('submit');assert.ok(a.back.isConnected)});
test("保存询问被外部关闭后悬挂无法继续替换文档", async () => {const s=stage();const op=saveChangesDialog('a');s.last('dialog').close();assert.equal(await Promise.race([op,Promise.resolve('pending')]),'cancel')});
test("多个保存询问复用相同标题 ID 读错文件名", () => {const s=stage();saveChangesDialog('a');const first=s.last('label');saveChangesDialog('b');assert.notEqual(first.id,s.last('label').id)});
test("弹窗打开期间按住回车立刻跳过新通知", () => {const s=stage(),a=s.show(noticeDialog);s.press('Enter',{repeat:true});assert.ok(a.back.isConnected)});
