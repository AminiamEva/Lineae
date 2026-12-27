import test from 'node:test';
import assert from 'node:assert/strict';
import {browseTemplates} from '../apps/web/src/ui/template-browse.mjs';
import {seedNewProject} from '../apps/web/src/project/opening.js';
import {recentDocuments,rememberDocument,rememberProject,resolveRecentProject,resolveRecentDocument,toggleFavorite} from '../apps/web/src/ui/recent-documents.mjs';
import {Project} from '../apps/web/src/project/project.mjs';
function recent(rows=[]){
  let data=JSON.stringify(rows);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>data,setItem:(_,v)=>data=v}});
}
const row={name:'a.tex',id:'a',date:1};
const item={id:'sample',name:{zh:'一',en:'One'},language:'en',description:{zh:'发票',en:'invoices'},entry:'root.tex',files:['root.tex','parts/child.tex'],dependencies:['fancyhdr'],license:'LPPL-1.3c'};
const match=query=>browseTemplates([item],{query}).length;
async function rejectSeed(paths,entry='main.tex'){
  const calls=[];
  const p=await new Project({list:()=>[],create:path=>calls.push(path),mkdir:path=>calls.push(path)}).open();
  await assert.rejects(seedNewProject(p,true,{entry,files:paths.map(path=>typeof path==='string'?{path,text:'x'}:path)}));
  assert.deepEqual(calls,[]);
}

test("收藏的文档被普通最近文件挤出列表", () => {recent();rememberDocument('old.tex',null,'old');toggleFavorite('old');for(let i=0;i<12;i++)rememberDocument(i+'.tex',null,String(i));assert.ok(recentDocuments().some(r=>r.favorite))});
test("重新关联文件时被目标未收藏记录覆盖原收藏", () => {recent([{...row,favorite:true},{...row,id:'b',date:2}]);rememberDocument('b.tex',null,'b','a');assert.equal(recentDocuments()[0].favorite,true)});
test("打开最近文件列表出现相同身份的旧记录", () => {recent([row,{...row,date:5}]);assert.deepEqual(recentDocuments().map(r=>r.date),[5])});
test("最近记录含空文件名产生不可识别的打开按钮", () => {recent([{...row,name:''}]);assert.equal(recentDocuments().length,0)});
test("旧数据中的字符串 false 显示已收藏", () => {recent([{...row,favorite:'false'}]);assert.ok(!recentDocuments()[0].favorite)});
test("损坏的非字符串路径令最近文件搜索崩溃", () => {recent([{...row,path:0}]);assert.equal(recentDocuments().length,0)});
test("无法持久化身份的同名工程互相覆盖", () => {recent();rememberProject('same',{name:'same'});rememberProject('same',{name:'same'});assert.equal(recentDocuments().length,2)});
test("目录句柄错误关联到文件记录时直接调用缺失接口", async () => {recent();rememberDocument('folder',{kind:'directory'},'misplaced');await assert.rejects(resolveRecentDocument(recentDocuments()[0]),e=>!(e instanceof TypeError))});
test("工程记录错误关联文件句柄时仍允许进入文件树", async () => {recent();rememberProject('file',{kind:'file'},'wrong');await assert.rejects(resolveRecentProject(recentDocuments()[0]))});
test("重开同一记录没有句柄时仍沿用旧句柄", async () => {recent();rememberDocument('x',{getFile:()=>1},'nohandle');rememberDocument('x',null,'nohandle');await assert.rejects(resolveRecentDocument(recentDocuments()[0]))});
test("模板检索忽略说明中的用途关键词", () => assert.equal(match('invoices'),1));
test("模板检索无法查找所需的依赖", () => assert.equal(match('fancyhdr'),1));
test("按模板入口或文件相对路径无法找回项目", () => assert.equal(match('parts/child.tex'),1));
test("许可证编号无法从模板搜索框定位", () => assert.equal(match('LPPL-1.3c'),1));
test("最近模板重复项覆盖可用卡位", () => assert.equal(browseTemplates([item],{category:'recent',recent:['sample','sample']}).length,1));
test("模板缺少主入口时已落盘一部分文件", async () => await rejectSeed(['a.tex']));
test("模板指定资源为主文档时先写盘后报错", async () => await rejectSeed(['a.tex','x.png'],'x.png'));
test("模板重复目标导致新工程部分写入", async () => await rejectSeed(['main.tex','main.tex']));
test("模板子目录与文件同名时先创建空目录", async () => await rejectSeed(['main.tex','main.tex/n.tex']));
test("模板缺少文本内容时静默创建空文件", async () => await rejectSeed(['main.tex',{path:'b.tex'}]));
test("模板中的非规范路径可能引用错误的文件", async () => await rejectSeed(['main.tex','d/../x.tex']));
