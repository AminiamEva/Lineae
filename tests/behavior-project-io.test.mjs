import test from 'node:test';
import assert from 'node:assert/strict';
import {Project,DirectoryHandleAdapter} from '../apps/web/src/project/project.mjs';
import {recoveryOffers,recoveryDrafts} from '../apps/web/src/project/recovery.mjs';
const bytes=s=>new TextEncoder().encode(s);
const draft={path:'a.tex',saved:'a',draft:'b'};
async function open(){
  const disk=new Map([['main.tex','m'],['a.tex','a'],['d/b.tex','b'],['photo.png','x']]);
  const p=await new Project({
    list:()=>[{kind:'directory',path:'d'},...[...disk.keys()].map(path=>({kind:'file',path}))],
    read:path=>bytes(disk.get(path)),
    remove:path=>disk.delete(path),
    write:(path,b)=>disk.set(path,new TextDecoder().decode(b)),
    move:()=>{},create:()=>{}
  }).open();
  return {p,disk,a:p.files.get('a.tex'),b:p.files.get('d/b.tex'),img:p.files.get('photo.png')};
}
function browser(entries){
  const directory={
    async *entries(){for(const [key,value] of entries)yield [key,typeof value==='string'?{kind:'file'}:value]},
    getFileHandle:name=>({getFile:()=>new Blob([entries.get(name)])}),
    getDirectoryHandle:name=>entries.get(name),removeEntry:name=>entries.delete(name)
  };
  return new DirectoryHandleAdapter(directory);
}

test("删除队列等待时继续输入仍会删掉新稿", async () => {const {p,a}=await open();const op=p.remove(a.id);p.edit(a.id,'later');await assert.rejects(op,/changed/i)});
test("排队重载会覆盖确认之后的新输入", async () => {const {p,a}=await open();const op=p.reload(a.id);p.edit(a.id,'later');await assert.rejects(op,/changed/i)});
test("目录删除排队期间增加文件也被一并删除", async () => {const {p,disk}=await open();p.adapter.create=path=>disk.set(path,'new');const add=p.create('d/x.tex','new');const op=p.removeDirectory('d');await add;await assert.rejects(op,/changed/i)});
test("删除目录预检时修改子稿仍提交磁盘删除", async () => {const {p,b,disk}=await open();p.adapter.read=()=>{p.edit(b.id,'later');return bytes('b')};await assert.rejects(p.removeDirectory('d'),/changed/i)});
test("删除文件读盘时切换主文档会留下悬空主文件", async () => {const {p,a}=await open();p.adapter.read=()=>{p.setMain(a.id);return bytes('a')};await assert.rejects(p.remove(a.id),/main/i)});
test("移除文件夹提交时仍能把其中的文件设为主文档", async () => {const {p,b}=await open();p.adapter.remove=()=>{assert.throws(()=>p.setMain(b.id),/main/i)};await p.removeDirectory('d')});
test("转成书目库期间原文件还能被选为主文档", async () => {const {p,a}=await open();p.adapter.move=()=>{assert.throws(()=>p.setMain(a.id),/main/i)};await p.move('a.tex','a.bib')});
test("浏览器删除文件没有核对最终句柄里的修改", async () => {const dir=browser(new Map([['a.tex','new']]));await assert.rejects(dir.remove('a.tex',bytes('a')),/changed/i)});
test("浏览器递归删除未核对后来加入的隐藏文件", async () => {const dir=browser(new Map([['d',browser(new Map([['.lineae-data','new']])).handle]]));await assert.rejects(dir.remove('d',undefined,[{path:'d',kind:'directory'}]),/changed/i)});
test("浏览器删除目录未比对子文件磁盘内容", async () => {const dir=browser(new Map([['d',browser(new Map([['x','new']])).handle]]));await assert.rejects(dir.remove('d',undefined,[{path:'d',kind:'directory'},{path:'d/x',kind:'file',bytes:[1]}]),/changed/i)});
test("恢复数据后半段无效时仍覆盖前面的草稿", async () => {const {p,a}=await open();assert.throws(()=>p.restoreDrafts([draft,{}]));assert.equal(a.draft,'a')});
test("同一恢复版本中的路径别名会互相覆盖", async () => {const {p}=await open();assert.throws(()=>p.restoreDrafts([draft,{...draft,path:'./a.tex',draft:'c'}]))});
test("外部已改写文件恢复时不标记冲突", async () => {const {p,a}=await open();p.restoreDrafts([{...draft,saved:'old'}]);assert.equal(a.externalChanged,true)});
test("恢复覆盖源码后还能读到旧编辑会话", async () => {const {p,a}=await open();a.session={};p.restoreDrafts([draft]);assert.equal(a.session,null)});
test("恢复修改未推进修订号导致异步读盘可覆盖新稿", async () => {const {p,a}=await open();p.adapter.read=()=>{p.restoreDrafts([draft]);return bytes('a')};await assert.rejects(p.reload(a.id),/changed/i)});
test("主稿触发的单个从属修改重启后不再随主稿保存", async () => {const {p,a}=await open();p.edit(a.id,'b');const copies=recoveryDrafts(p.files.values());const next=await open();next.p.restoreDrafts(copies);assert.equal(next.a.saveWith,next.p.mainFileId)});
test("相同文本但跨文件保存关系不同的恢复版本被错误去重", async () => {const offers=await recoveryOffers([{drafts:[draft,{...draft,path:'b.tex'}]},{drafts:[draft,{...draft,path:'b.tex'}].map(d=>({...d,writeGroup:'pair'}))}]);assert.equal(offers.versions.length,2)});
test("资源重载将二进制文件变成可编辑草稿", async () => {const {p,img}=await open();await p.reload(img.id);assert.equal(img.draft,null)});
test("对资源指定文本快照会覆写原图", async () => {const {p,img}=await open();await assert.rejects(p.save(img.id,'text'),TypeError)});
test("磁盘重载没有使旧版修订失效", async () => {const {p,disk,a}=await open();disk.set(a.path,'c');const rev=a.revision??0;await p.reload(a.id);assert.ok(a.revision>rev)});
test("外部刷新替换源文件后仍复用原修订", async () => {const {p,disk,a}=await open();disk.set(a.path,'c');const rev=a.revision??0;await p.refresh();assert.ok(a.revision>rev)});
