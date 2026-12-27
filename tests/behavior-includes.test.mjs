import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompositionController} from '../apps/web/src/project/composition-controller.js';
import {addReference,removeReference,referenceTarget,includeEdges} from '../apps/web/src/project/include-operations.mjs';
import {projectContextActions} from '../apps/web/src/project/context-actions.js';
const edge={command:'input',path:'root'};
function setup(){
  const files=new Map(['root.tex','d/a.tex','d/root.tex','refs.bib'].map(path=>[path,{id:path,path,kind:path.endsWith('.bib')?'bib':'tex',draft:'x'}]));
  const file=id=>files.get(id);
  const p={adapter:{},files,file,edit:(id,s)=>file(id).draft=s,activeFileId:'d/a.tex',mainFileId:'root.tex'};
  const port={explorer:()=>({model:p,changed(){}}),fileKind:()=>file(p.activeFileId).kind,composing:()=>false,read:()=>file(p.activeFileId).draft,ask:async()=>'root.tex',
    report(){},replace(){},sourceHidden:()=>true,session:{compose(){return {issues:[],regions:[1,2]}}},present(){}};
  const ctrl=createCompositionController(port);
  return {p,file,port,ctrl};
}
function menu(transform,name){const {p,file}=setup();transform(p,file);return projectContextActions(p,file(name),name==='d'?'d':'',{}).map(v=>v.label?.[1])}

test("子稿追加根目录文件时绑定到同名兄弟", () => {const {p,ctrl,file}=setup();ctrl.append('root.tex');const a=file(p.activeFileId);assert.equal(referenceTarget(p,includeEdges(a.draft)[0],a.path).id,'root.tex')});
test("显式相对路径无法从引用对话框添加", async () => {const {port,ctrl,file}=setup();port.ask=async()=>'../root.tex';await ctrl.request('input');assert.equal(includeEdges(file('d/a.tex').draft).length,1)});
test("引用框未按所属文件目录优先查找", async () => {const {p,ctrl,file}=setup();p.files.delete('root.tex');await ctrl.request('input');assert.equal(includeEdges(file('d/a.tex').draft).length,1)});
test("路径对话框等待期间切换活动文件会写入别的稿件", async () => {const {ctrl,p,file}=setup();const op=ctrl.request('input');p.activeFileId='d/root.tex';await op;assert.equal(file(p.activeFileId).draft,'x')});
test("引用对话框未去掉输入两端空格", async () => {const {port,ctrl,file}=setup();port.ask=async()=>' d/root.tex ';await ctrl.request('input');assert.equal(includeEdges(file('d/a.tex').draft).length,1)});
test("缺失文件仍被当作引用目标返回", () => {const {p,file}=setup();file('root.tex').missing=true;assert.equal(referenceTarget(p,edge),undefined)});
test("追加缺失目标创建断链", () => {const {ctrl,file}=setup();file('root.tex').missing=true;assert.equal(ctrl.append('root.tex'),false)});
test("引用面板对书目所有者执行 TeX 内容变换", () => {const {ctrl}=setup();assert.equal(ctrl.edit(s=>s+'z','refs.bib'),false)});
test("组合视图在 IME 期间仍重新挂载正文", () => {const {port,ctrl}=setup();port.composing=()=>true;port.present=()=>assert.fail();ctrl.show()});
test("引用不存在的旧文件 ID 令命令抛错", () => {const {ctrl}=setup();assert.equal(ctrl.append('gone'),false)});
test("书目模式下仍提供追加到正文命令", () => assert.ok(!menu(p=>p.activeFileId='refs.bib','root.tex').includes('Append to current document')));
test("缺失文件仍提供无效磁盘操作", () => assert.ok(!menu((p,file)=>file('d/root.tex').missing=true,'d/root.tex').includes('Delete')));
test("包含主稿的目录仍显示不可执行的删除", () => assert.ok(!menu(p=>p.mainFileId='d/a.tex','d').includes('Delete folder')));
test("纯 CR 文稿追加引用引入 LF", () => assert.equal(addReference('A\rB','c.tex'),'A\rB\r\\input{c}'));
test("混合换行插入引用错误沿用其他段的 CRLF", () => assert.ok(addReference('A\r\nB\n\\input{a}\n','c.tex','input',0).includes('B\n\\input{c}\n')));
test("在带缩进引用之前插入导致多出空白段", () => assert.equal(addReference('A\n  \\input{a}\n','b.tex','input',0),'A\n  \\input{b}\n  \\input{a}\n'));
test("删除 CR 文稿中单独的引用留下空段", () => assert.equal(removeReference('A\r  \\input{b}\rC',0),'A\rC'));
test("删除行首引用吞掉后续正文的缩进", () => assert.equal(removeReference('  \\input{b}  Body',0),'    Body'));
test("追加空路径会写入不可用的输入命令", () => assert.throws(()=>addReference('A','','input')));
test("文件名中波浪号被写入活动字符导致失效", () => assert.throws(()=>addReference('A','a~b.tex','input')));
test("重复 tex 后缀被错误缩短导致指向不同文件", () => assert.ok(addReference('A','a.tex.tex').endsWith('{a.tex.tex}')));
