import test from 'node:test';
import assert from 'node:assert/strict';
import {nextIndex,installRovingFocus} from '../apps/web/src/ui/keyboard-nav.mjs';
import {installTooltips} from '../apps/web/src/ui/tooltips.mjs';
import {macWindowAction} from '../apps/web/src/ui/macos-window-shortcuts.mjs';
import {installFontWheel} from '../apps/web/src/editor/editor-font.mjs';
const grid=options=>nextIndex({orientation:'grid',columns:3,length:5,...options});
function node(){
  const attr={},events={};
  return {attr,style:{},dataset:{tooltip:'help'},tabIndex:0,getAttribute:k=>attr[k],setAttribute:(k,v)=>attr[k]=v,removeAttribute:k=>delete attr[k],
    addEventListener:(k,fn)=>events[k]=fn,fire:(k,data={})=>events[k]?.({target:root,...data}),closest(s){return s.includes('tooltip')?this:null},
    append(){},contains:()=>true,getBoundingClientRect(){return {left:5,top:10,bottom:20,width:20,height:10}}};
}
const root=node();
function nav(){
  const box=node(),items=[node(),node(),node()],calls=[];
  box.querySelectorAll=()=>items;
  const stop=installRovingFocus(box,{onActivate:(_,i)=>calls.push(i)});
  return {items,calls,stop,box,key:(key,props)=>box.fire('keydown',{target:items[0],key,...props})};
}
function tip(){
  const box=node(),a=node(),b=node(),doc={...node(),createElement:node};
  const api=installTooltips(box,{document:doc,delay:0});
  const fire=(type,target,props)=>box.fire(type,{target,...props});
  return {api,fire,a,b,el:api.element};
}
const mac=event=>macWindowAction({ctrlKey:true,code:'KeyF',...event});
function wheel(...events){
  const target=node(),values=[];
  installFontWheel(target,x=>values.push(x));
  for(const e of events)target.fire(e.type??'wheel',{ctrlKey:true,deltaY:50,preventDefault(){},stopPropagation(){},...e});
  return values;
}

test("禁用首项后前移越过下一按钮", () => assert.equal(nextIndex({length:4,current:0,disabled:[0],key:'ArrowRight'}),1));
test("不完整网格纵向循环漂移到别列", () => assert.equal(grid({current:3,key:'ArrowDown'}),0));
test("网格开启从右到左布局仍按正向移动", () => assert.equal(grid({current:1,key:'ArrowRight',rtl:true}),0));
test("网格禁用项被过滤后破坏列坐标", () => {const {items,box}=nav();items[1].disabled=true;installRovingFocus(box,{orientation:'grid',columns:2});box.fire('keydown',{target:items[0],key:'ArrowDown'});assert.equal(items[2].tabIndex,0)});
test("网格关闭循环仍可从行尾跳至下行", () => assert.equal(grid({current:2,key:'ArrowRight',wrap:false}),-1));
test("折叠前方按钮时丢失当前 Tab 停靠项", () => {const {items,box}=nav();box.fire('focusin',{target:items[1]});items[0].hidden=true;box.fire('ribbonlayout');assert.equal(items[1].tabIndex,0)});
test("aria-disabled 按钮仍占 Tab 顺序", () => {const {items,box}=nav();items[0].attr['aria-disabled']='true';box.fire('ribbonlayout');assert.equal(items[0].tabIndex,-1)});
test("隐藏容器的子项仍可接收方向导航", () => {const {items,key}=nav();items[1].closest=s=>s.includes('[hidden]')?{}:null;key('ArrowRight');assert.equal(items[2].tabIndex,0)});
test("卸载漫游焦点后按钮永久退出 Tab 序列", () => {const {items,stop}=nav();stop();assert.equal(items[2].tabIndex,0)});
test("功能区 Enter 抢走输入法确认键", () => {const {key,calls}=nav();key('Enter',{isComposing:true});assert.deepEqual(calls,[])});
test("上层已处理的空格再次触发按钮", () => {const {key,calls}=nav();key(' ',{defaultPrevented:true});assert.deepEqual(calls,[])});
test("按住回车重复执行按钮操作", () => {const {key,calls}=nav();key('Enter',{repeat:true});assert.deepEqual(calls,[])});
test("带系统修饰键的箭头仍移动功能区焦点", () => {const {key,items}=nav();key('ArrowRight',{altKey:true});assert.equal(items[0].tabIndex,0)});
test("提示弹出时覆盖控件的读屏说明", () => {const {a,fire}=tip();a.attr['aria-describedby']='hint';fire('focusin',a);assert.match(a.attr['aria-describedby'],/\bhint\b/)});
test("提示收起删除动态追加的错误说明", () => {const {api,a,fire}=tip();fire('focusin',a);a.attr['aria-describedby']+=' error';api.hide();assert.equal(a.attr['aria-describedby'],'error')});
test("其他按钮移出事件关闭当前提示", () => {const {a,b,fire,el}=tip();fire('focusin',a);fire('pointerout',b);assert.equal(el.hidden,false)});
test("无关控件失焦清空鼠标提示", () => {const {a,b,fire,el}=tip();fire('pointerover',a);fire('focusout',b);assert.equal(el.hidden,false)});
test("控件删除后切换语言又显示孤立提示", () => {const {api,a,fire,el}=tip();fire('focusin',a);a.isConnected=false;api.setLanguage('en');assert.equal(el.hidden,true)});
test("同一按钮动态变更命令后提示仍是旧文本", () => {const {a,fire,el}=tip();fire('pointerover',a);a.dataset.tooltip='new';fire('focusin',a);assert.equal(el.textContent,'new')});
test("英文独立提示被默认选择器漏掉", () => {const {a,fire,el}=tip();a.dataset={tooltipEn:'test'};a.closest=s=>s.includes('tooltip-en')?a:null;fire('focusin',a);assert.equal(el.hidden,false)});
test("macOS 组合键码 229 触发窗口铺满", () => assert.equal(mac({keyCode:229}),null));
test("macOS 重复按键反复执行窗口管理", () => assert.equal(mac({repeat:true}),null));
test("macOS 截获其他控件已取消的快捷键", () => assert.equal(mac({defaultPrevented:true}),null));
test("已由子控件处理的滚轮再次调整字号", () => assert.deepEqual(wheel({defaultPrevented:true}),[]));
test("移出源码区后滚轮残量仍影响下一轮缩放", () => assert.deepEqual(wheel({deltaY:30},{type:'pointerleave'},{deltaY:15}),[]));
test("普通滚动前后的微小缩放增量被错误合并", () => assert.deepEqual(wheel({deltaY:30},{ctrlKey:false},{deltaY:15}),[]));
