import test from 'node:test';
import assert from 'node:assert/strict';
import {TikzEditor} from '../apps/web/src/tikz/controllers/tikzEditor.js';
import {SnapController} from '../apps/web/src/tikz/controllers/snapDrag.js';
import {RectComponent,TextItem,GroupComponent,Wire,Component} from '../apps/web/src/tikz/components/components.js';
import {exportTikz} from '../apps/web/src/tikz/controllers/exportController.js';
const def={kind:'rect',w:20,h:16,tikz:'rectangle'};
const rect=(x=0,w=20,y=0)=>new RectComponent({...def,w},x,y);
const wire=()=>new Wire([{x:10,y:0},{x:40,y:0}]);
function scene(...items){
  const t=new TikzEditor();
  Object.assign(t,{items,selection:[...items],selected:items.at(-1),snap:new SnapController(),render(){},renderPreview(){},renderGuides(){},refreshProperties(){},
    canvas:{view:{k:1},toWorld:(x,y)=>({x,y}),setGhost(){},fit(){},setTextwidthCm(){}},overlay:{querySelector:()=>({value:'X'}),remove(){}}});
  return t;
}
const click={button:0,clientX:3,clientY:4};
const keys=t=>t.items.map(i=>i.uid);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6);

test("放置电路元件后的第一次撤销没有删除元件", () => {const t=scene();t.placingDef=def;t.pointerDown(click);t.undo();assert.equal(t.items.length,0)});
test("文字工具读取不存在的输入框导致新增标注报错", () => {const t=scene();t.tool='text';t.pointerDown(click);assert.equal(t.items.length,1);t.undo();assert.equal(t.items.length,0)});
test("完成导线后撤销仍保留整条线", () => {const t=scene();t.wirePts=wire().pts;t.finishWire();t.undo();assert.equal(t.items.length,0)});
test("拖动后撤销记录终点而非起点", () => {const t=scene(rect());t.hitTerminal=()=>null;t.hitTest=()=>t.items[0];t.pointerDown(click);t.items[0].moveTo(100,10);t.pointerUp({});t.undo();assert.equal(t.items[0].x,0)});
test("调整角点后撤销不能恢复原始尺寸", () => {const t=scene(rect());t.hitTerminal=()=>({item:t.items[0]});t.pointerDown(click);t.items[0].w=80;t.pointerUp({});t.undo();assert.equal(t.items[0].w,20)});
test("只点选一次就清空可重做历史", () => {const t=scene(rect());t.pushHistory();t.items[0].w=70;t.undo();t.hitTerminal=()=>null;t.hitTest=()=>t.items[0];t.pointerDown(click);t.pointerUp({});t.redo();assert.equal(t.items[0].w,70)});
test("删除元件再撤销恢复成没有导出能力的普通对象", () => {const t=scene(rect());t.deleteSelected();t.undo();assert.equal(typeof t.items[0].toTikZ,'function')});
test("组合图形平移后撤销无法复原子图坐标", () => {const t=scene(new GroupComponent([rect(),rect(40)]));t.pushHistory();t.items[0].moveBy(9,0);t.undo();assert.equal(t.items[0].items[0].x,0)});
test("撤销不会清除后来添加的图形属性", () => {const t=scene(rect());t.pushHistory();t.items[0].mirror=true;t.undo();assert.ok(!t.items[0].mirror)});
test("撤销整体删除后导线仍指向原已删除实例", () => {const a=rect(),w=wire();w.endA={comp:a,ti:0};const t=scene(a,w);t.deleteSelected();t.undo();assert.equal(t.items[1].endA.comp,t.items[0])});
test("撤销期间仍持有旧对象拖动引用", () => {const t=scene(rect());t.pushHistory();t._drag={item:t.selected};t.undo();assert.ok(!t._drag)});
test("清空画布后未完成导线还能被提交", () => {const t=scene();t.wirePts=wire().pts;t.useTool('clear');t.finishWire();assert.equal(t.items.length,0)});
test("Shift 取消一项多选会拖动刚取消的对象", () => {const t=scene(rect(),rect(60));t.hitTerminal=()=>null;t.hitTest=()=>t.items[0];t.pointerDown({...click,shiftKey:true});assert.ok(!t._drag)});
test("组合逆序选中的图形改变遮挡关系", () => {const a=rect(),b=rect();const t=scene(a,b);t.selection.reverse();t.groupSelection();assert.equal(t.selected.items[0],a)});
test("多选置顶依据点击顺序翻转层次", () => {const a=rect(),b=rect(),c=rect(),t=scene(a,b,c);t.selection=[b,a];t.reorderSelection('front');assert.deepEqual(keys(t),[c.uid,a.uid,b.uid])});
test("顶层连续多选再上移会互换顺序", () => {const t=scene(rect(),rect(),rect());t.selection=t.items.slice(1);const old=keys(t);t.reorderSelection('forward');assert.deepEqual(keys(t),old)});
test("原地重排也会创建无效撤销步骤", () => {const t=scene(rect());t.reorderItem(t.selected,'back');assert.equal(t.history.length,0)});
test("删除已不存在的图形会丢弃重做", () => {const t=scene(rect());t.pushHistory();t.undo();t.erase(rect());assert.equal(t.future.length,1)});
test("对齐左边缘时把包围盒坐标当作中心坐标", () => {const t=scene(rect(30),rect(65,40));t.alignSelection('start',true);assert.deepEqual(t.items.map(i=>i.bbox().x),[20,20])});
test("按中心分布使中间项偏移半个宽度", () => {const t=scene(rect(),rect(10),rect(100));t.distributeSelection('center',true);near(t.items[1].x,50)});
test("等间距分布移动了两端的固定图形", () => {const t=scene(rect(),rect(10),rect(100));t.distributeSelection('gap',true);assert.deepEqual(t.items.map(i=>i.x),[0,50,100])});
test("导线绝对移动未改变实际折点", () => {const w=wire();w.moveTo(20,10);assert.deepEqual(w.pts[1],{x:50,y:10})});
test("旋转导线时只有属性变化没有几何变化", () => {const w=wire();w.rotateBy(90);near(w.pts[1].x-w.pts[0].x,0)});
test("拖离端点后导出仍连回原来的元件", () => {const w=wire();w.endA={comp:rect(),ti:1};w.setAdjustPoint('vertex-0',{x:70,y:5});assert.ok(!w.endA)});
test("关闭吸附后布线首点仍被强制吸到网格", () => {const t=scene();t.snapEnabled=false;t.tool='wire';t.pointerDown(click);near(t.wirePts[0].x,3)});
test("关闭吸附后布线预览仍取网格终点", () => {const t=scene();t.snapEnabled=false;t.tool='wire';t.wirePts=[{x:0,y:0}];t.pointerMove(click);near(t._wirePreview.x,3)});
test("工具栏旋转操作未刷新引脚吸附点", () => {const t=scene(rect());t.selected.terminals=()=>[{dx:t.selected.rotate,dy:0}];t.recomputeSnap();t.rotateSelected();assert.equal(t.snap.terminals[0].x,90)});
test("切换新绘图后旧图操作仍可撤销回来", async () => {const t=scene(rect());t.pushHistory();t.buildDom=()=>{};t.loadSymbolArtwork=async()=>{};t.open(()=>{});await Promise.resolve();assert.equal(t.history.length,0)});
test("载入符号期间关闭窗口仍修改画布", async () => {const t=scene();t.buildDom=()=>{};t.loadSymbolArtwork=async()=>{};t.open(()=>{});await t.close(true);assert.equal(t.baseline,undefined)});
