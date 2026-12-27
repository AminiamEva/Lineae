import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeFrameStream,nativeEventOrder,nativeLayoutDelivery} from '../apps/web/src/typesetting/rtex/frame-stream.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {placedRow,placedRowIndex} from '../apps/web/src/typesetting/rtex/placed-rows.mjs';
import {visiblePageWindow} from '../apps/web/src/typesetting/rtex/page-window.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const frame=(rev,changed=[1],version=rev)=>({event:'LayoutUpdate',versions:{source_revision:rev,layout_version:version},
  pages_total:1,pages_changed:changed.map(page=>({page}))});
const warm=rev=>({event:'ParagraphUpdate',versions:{source_revision:rev}});
function stream(){
  const seen=[],errors=[];
  const paint=m=>seen.push(m.event[0]+m.versions.source_revision);
  return {...nativeFrameStream({layout:paint,paragraph:paint,onError:e=>errors.push(e)}),seen,errors};
}
function transfer(payload,groups){
  const seen=[],errors=[],released=[];
  let id='a';
  const bytes=new TextEncoder().encode(payload);
  const delivery=nativeLayoutDelivery({session:()=>id,fail:e=>errors.push(e),deliver:e=>seen.push(e),
    async invoke(cmd,args){
      if(cmd==='native_tex_release_layout'){released.push(args.sessionId);return;}
      return bytes;
    }});
  delivery.accept({event:'LayoutUpdate',lineaeSequence:1,lineaePageGroups:groups??[bytes.length]});
  return {seen,errors,released,delivery,switchSession(){id='b'}};
}
const page=(x,y)=>({lines:[{x,y}]});

test("完整页面已到达仍接受同修订的段落覆盖", async () => {const s=stream();s.accept(frame(4));s.accept(warm(4));await turn();assert.deepEqual(s.seen,['L4'])});
test("完整页面显示后过期的局部更新仍调用绘制", async () => {const s=stream();s.accept(frame(4));await turn();s.accept(warm(2));await turn();assert.deepEqual(s.seen,['L4'])});
test("局部绘制结束后更旧段落重新进入发布队列", async () => {const s=stream();s.accept(warm(5));await turn();s.accept(warm(4));await turn();assert.deepEqual(s.seen,['P5'])});
test("段落消息修订缺失时仍进入绘制器", async () => {const s=stream();s.accept(warm(undefined));await turn();assert.equal(s.seen.length,0)});
test("缺失基线的行使其他有效文本无法命中", () => {
  const dl={lines:[{x:10,y:900},{x:10},{x:10,y:0}]};
  assert.equal(placedRow(placedRowIndex(dl),10,0)?.index,2);
});
test("一个增量中重复的页号导致前面内容被覆盖", () => assert.throws(()=>completePageDeltas().apply(frame(1,[1,1]),0)));
test("超出总页数的新页面被静默丢掉", () => assert.throws(()=>completePageDeltas().apply(frame(1,[1,2]),0)));
test("缺少版面版本的新文档污染后续同修订增量", () => {const d=completePageDeltas();const a=frame(1);delete a.versions.layout_version;assert.throws(()=>d.apply(a,0));assert.ok(d.apply(frame(1),0))});
test("字符串修订导致后续排版按字典序排序", () => assert.throws(()=>completePageDeltas().apply(frame('9'),0)));
test("空分块头被当作完整布局交付", async () => {const s=transfer('',[]);await turn();assert.equal(s.seen.length,0)});
test("只有空白字节的分块被当成有效页组", async () => {const s=transfer('  ');await turn();assert.equal(s.errors.length,1)});
test("原生页组的非对象记录被交给渲染器", async () => {const s=transfer('null');await turn();assert.equal(s.seen.length,0)});
test("跨会话切换后迟到的大页分块进入新文档", async () => {const s=transfer('{"page":1}');s.switchSession();await turn();assert.deepEqual(s.seen,[])});
test("上一会话的分块占用新文档的首条事件", async () => {const s=transfer('{"page":1}');s.switchSession();s.delivery.accept({event:'new'});assert.equal(s.seen[0]?.event,'new');await turn()});
test("原生消息序号为小数时越过缺页直接发布", () => {const seen=[];nativeEventOrder(e=>seen.push(e),()=>{}).accept({lineaeSequence:1.5});assert.equal(seen.length,0)});
test("乱序缓冲溢出后仍部分交付断裂的事件链", () => {const seen=[];const q=nativeEventOrder(e=>seen.push(e),()=>{});for(let i=2;i<=258;i++)q.accept({lineaeSequence:i});q.accept({lineaeSequence:1});assert.equal(seen.length,0)});
test("不同底稿共用修订映射时点击命中上一页", () => {const map=new Map();placedRowIndex(page(1,2),map);assert.equal(placedRowIndex(page(201,220),map)[0].x,201)});
test("横坐标无效时误选同基线唯一文本行", () => assert.equal(placedRow(placedRowIndex(page(1,2)),NaN,2),null));
test("横向位置缺失的行吸附任意列点击", () => assert.equal(placedRow(placedRowIndex(page(undefined,2)),10,2),null));
test("折叠后用样式隐藏的页仍计入可见窗口", () => {const dom={style:{display:'none'},getBoundingClientRect:()=>({top:0,bottom:0})};assert.equal(visiblePageWindow()([{dom}],'fold',0,100).length,0)});
