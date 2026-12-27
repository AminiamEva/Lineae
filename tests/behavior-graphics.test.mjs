import test from 'node:test';
import assert from 'node:assert/strict';
import {TikzEditor} from '../apps/web/src/tikz/controllers/tikzEditor.js';
import {SnapController} from '../apps/web/src/tikz/controllers/snapDrag.js';
import {RectComponent,TextItem,GroupComponent,NodeSymbol,Wire,Component} from '../apps/web/src/tikz/components/components.js';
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
const command=(item,props)=>Object.assign(item,props).toTikZ(x=>x,y=>-y);
const symbol=()=>new NodeSymbol({tikz:'circle'},0,0);
const label=()=>new TextItem('a',10,20,30);

test("矩形面板选择颜色生成非法 TeX 井号", () => assert.match(command(rect(),{strokeColor:'#ff0080'}),/draw=\{rgb,255:red,255;green,0;blue,128\}/));
test("节点镜像时漏掉另一轴的缩放", () => assert.match(command(symbol(),{scaleValue:2,mirror:true}),/yscale=2/));
test("图元旋转导出时没有转换 SVG 与 TeX 的纵轴方向", () => assert.match(command(symbol(),{rotate:90}),/rotate=-90/));
test("矩形翻转没有进入导出的坐标变换", () => assert.match(command(rect(),{flipY:true}),/yscale=-1/));
test("矩形缩放被导出忽略", () => assert.match(command(rect(),{scaleValue:2}),/scale=2/));
test("零线宽导出后恢复为默认粗细", () => assert.match(command(rect(),{lineWidth:0}),/line width=0pt/));
test("导线线色设置仅影响编辑画布", () => assert.match(command(wire(),{strokeColor:'blue'}),/draw=blue/));
test("导线线宽设置导出时丢失", () => assert.match(command(wire(),{lineWidth:1.2}),/line width=1.2pt/));
test("折线填充没有写入导出选项", () => assert.match(command(wire(),{fillColor:'red',fillOpacity:.3}),/fill=red.*fill opacity=0.3/));
test("一条连续导线导出成多个不连续子路径导致箭头重复", () => {const w=wire();w.pts.push({x:40,y:20});assert.match(command(w,{}),/\(10,0\) -- \(40,0\) -- \(40,-20\)/)});
test("文本右对齐导出时定位到文字中心", () => assert.match(command(label(),{align:'right'}),/anchor=base east/));
test("文本旋转面板修改未写入 TeX", () => assert.match(command(label(),{rotate:45}),/rotate=-45/));
test("文本颜色调整未生效", () => assert.match(command(label(),{textColor:'green'}),/text=green/));
test("文本左对齐时包围盒仍偏离锚点", () => {const a=label();a.align='left';near(a.bbox().x,a.x)});
test("矩形旋转后仍按未旋转尺寸参与适配", () => {const a=rect();a.rotateBy(90);near(a.bbox().w,a.h)});
test("矩形旋转后角点手柄留在原位", () => {const a=rect();a.rotateBy(90);near(a.adjustPoints()[0].x,8)});
test("缩到最小宽度时对角固定点漂移", () => {const a=rect();a.setAdjustPoint('nw',{x:9,y:7});near(a.adjustPoints()[2].x,10)});
test("编组后导线丢失命名端点", () => {const a=symbol(),w=wire();a.terminals=()=>[{dx:10,dy:0}];w.endA={comp:a,ti:0};assert.match(exportTikz([new GroupComponent([a,w])]),/\\coordinate/)});
test("更换元件样式导致端口消失时导出抛错", () => {const a=symbol(),w=wire();w.endA={comp:a,ti:1};assert.doesNotThrow(()=>exportTikz([a,w]))});
test("删除元件后残留导线仍在导出已删端口", () => {const a=symbol(),w=wire();a.terminals=()=>[{dx:0,dy:0}];w.endB={comp:a,ti:0};const t=scene(a,w);t.erase(a);assert.doesNotMatch(exportTikz(t.items),/\\coordinate/)});
test("文字设置字号越大越容易被适配视口裁切", () => {const a=label();a.size=40;assert.ok(a.bbox().h>=40*96/72)});
