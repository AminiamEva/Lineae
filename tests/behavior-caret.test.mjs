import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberLineEnd,clickedLineEndRect,columnHit,visualLineEnd} from '../apps/web/src/editor/visual-line-end.mjs';
import {selectionTypography} from '../apps/web/src/editor/selection-typography.js';
function edge(offset=1){
  const node={data:'ab',nodeType:3,get length(){return this.data.length}};
  const rect={top:10,bottom:20,left:10,right:20,height:10};
  const range={setStart(n,p){if(p<0||p>n.length)throw RangeError();this.from=p},setEnd(n,p){if(p>n.length)throw RangeError()},getBoundingClientRect:()=>rect};
  const view={state:{doc:{},selection:{head:1,empty:true}},dom:{contains:()=>true,ownerDocument:{createRange:()=>range}}};
  rememberLineEnd(view,{endpoint:{node,offset},upstream:true});
  return {node,view,range,rect:()=>clickedLineEndRect(view)};
}
function hit(x,y,caret=null){
  globalThis.Node={TEXT_NODE:3};
  const view={state:{doc:{resolve:()=>({parent:{isTextblock:true,content:{size:0}}})}},posAtDOM:()=>0,coordsAtPos:()=>({left:0})};
  const doc={caretPositionFromPoint:()=>caret};
  const section={ownerDocument:doc,dataset:{multicol:'2'},getBoundingClientRect:()=>({width:100,left:0,right:100,top:0,bottom:100}),querySelectorAll:()=>[]};
  globalThis.getComputedStyle=()=>({getPropertyValue:key=>key.includes('column')?'40':'100'});
  return columnHit(view,section,{closest:()=>({contains:()=>true})},x,y);
}
function font(family,overrides={},size='16px'){
  const element={nodeType:1};
  globalThis.getComputedStyle=()=>({fontFamily:family,fontSize:size});
  return selectionTypography({getAttributes:()=>overrides,state:{selection:{$from:{pos:1}}},view:{dom:element,domAtPos:()=>({node:element})}});
}

test("行首上游光标偏移零创建负 Range", () => assert.equal(edge(0).rect(),null));
test("文本节点缩短后行尾缓存越界", () => {const e=edge(2);e.node.data='a';assert.equal(e.rect(),null)});
test("同一节点内容替换仍使用原先换行坐标", () => {const e=edge();e.node.data='xy';assert.equal(e.rect(),null)});
test("光标离开再返回同一位置复活旧行尾", () => {const e=edge();e.view.state.selection.head++;e.rect();e.view.state.selection.head--;assert.equal(e.rect(),null)});
test("非折叠选区记录的行尾影响随后收起的光标", () => {const e=edge();e.view.state.selection.empty=false;rememberLineEnd(e.view,{endpoint:{node:e.node,offset:1},upstream:true});e.view.state.selection.empty=true;assert.equal(e.rect(),null)});
test("非 BMP 字符行末只量到半个代理对", () => {const e=edge();e.node.data='😀a';rememberLineEnd(e.view,{endpoint:{node:e.node,offset:2},upstream:true});e.rect();assert.equal(e.range.from,0)});
test("分栏点击采用无效的浏览器文本偏移", () => assert.equal(hit(25,10,{offsetNode:{nodeType:3,data:'a',length:1},offset:3}),null));
test("分栏目标正好被移除导致命中阶段抛错", () => assert.equal(hit(25,10,{offsetNode:{nodeType:3,isConnected:false,data:'a',length:1},offset:1}),null));
test("引用字体名含逗号时工具栏显示截断", () => assert.equal(font('"Family, Display", Arial').fontFamily,'Family, Display'));
test("英文人名中的撇号被字体标签删除", () => assert.equal(font('"O’Brien\'s", Arial').fontFamily,"O’Brien's"));
