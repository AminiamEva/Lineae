import test from 'node:test';
import assert from 'node:assert/strict';
import {createBibEditor as edit,parseBib,serializeBib} from '../apps/web/bib/index.mjs';
const original='@MiSc  { key  ,  title \n =  "old"  ,\r\n year=1990 ,  }';
function patch(source,fields){
  const e=edit(source);
  assert.ok(e.updateEntry('key',{fields}).ok);
  return e.toBibTeX();
}
function renamed(source,from='key',to='new'){
  const e=edit(source);assert.ok(e.renameEntry(from,to).ok);return e.toBibTeX();
}
const links='@misc{key,title={X}}\n@misc{x,xref={key}}';

test("重命名书目键破坏字段布局", () => assert.equal(renamed(original),original.replace('key','new')));
test("更改书目类型时丢失分隔符前空白", () => {const e=edit(original);e.updateEntry('key',{type:'book'});assert.equal(e.toBibTeX(),original.replace('MiSc','book'))});
test("更新跨行字段值清除等号附近原始格式", () => assert.equal(patch(original,{title:'next'}),original.replace('old','next')));
test("修改数字字段导致混合换行同化", () => assert.equal(patch(original,{year:'2000'}),original.replace('1990','2000')));
test("单行条目值编辑在字段间增加空格", () => assert.equal(patch('@misc{key,a={x},b={y}}',{a:'z'}),'@misc{key,a={z},b={y}}'));
test("删除末字段导致其他字段的缩进被重建", () => assert.ok(patch(original,{year:null}).includes('  title \n =  "old"')));
test("增加字段时重排原来字段间的留白", () => assert.ok(patch(original,{url:'U'}).includes('"old"  ,\r\n year=1990')));
test("空圆括号条目改名后原有留白消失", () => assert.equal(renamed('@misc(  key  )'),'@misc(  new  )'));
test("同名重复字段改值时第二项的引号风格丢失", () => assert.ok(patch('@misc{key,title={a}, title="b"}',{title:'x'}).includes('title="x"')));
test("提交未改的文字字段仍然推进修订", () => {const e=edit(original);e.updateEntry('key',{fields:{title:'old'}});assert.equal(e.revision,0)});
test("重复提交同一批修改产生虚假变更计数", () => {const e=edit(original),p={key:'key',patch:{fields:{year:'2000'}}};assert.equal(e.updateEntries([p,p]).count,1)});
test("无效字段数组配合替换模式会清空全部字段", () => assert.equal(edit(original).updateEntry('key',{replaceFields:true,fields:[]}).ok,false));
test("同一补丁字段大小写别名覆盖先前的值", () => assert.equal(edit(original).updateEntry('key',{fields:{Title:'x',title:'y'}}).ok,false));
test("把条目改为注释指令会在重新打开时消失", () => assert.equal(edit(original).updateEntry('key',{type:'COMMENT'}).ok,false));
test("允许新建会被解析成字符串声明的条目", () => assert.equal(edit('').addEntry({key:'k',type:'string'}).ok,false));
test("批量导入前导指令当作普通条目成功", () => assert.equal(edit('').importEntries([{key:'p',type:'preamble'}]).ok,false));
test("空类型被保存为名为null的类型", () => assert.equal(edit(original).updateEntry('key',{type:null}).ok,false));
test("布尔类型被写入新增条目", () => assert.equal(edit('').addEntry({type:false,key:'abc'}).ok,false));
test("键名接受不可往返的空字符", () => assert.equal(edit(original).renameEntry('key','bad\0key').ok,false));
test("新条目键接受孤立代理字符导致保存后变形", () => assert.equal(edit('').addEntry({key:'bad\ud800'}).ok,false));
test("无效代理对作为书目字段提交导致重开替换", () => assert.equal(edit(original).updateEntry('key',{fields:{title:'\udc00'}}).ok,false));
test("重命名未同步同一条目的自引用", () => assert.ok(renamed('@misc{key,related={key,b}}').includes('{new,b}')));
test("重命名交叉引用去掉键两端留白", () => assert.ok(renamed('@misc{key}\n@misc{x,crossref={ key }}').includes('{ new }')));
test("重命名未更新书目父条目xref", () => assert.ok(renamed(links).includes('xref={new}')));
test("删除书目父条目漏报悬空xref", () => assert.equal(edit(links).removeEntry('key').danglingReferences.length,1));
test("更新未定义的字符串宏时被错误改写为文字", () => assert.ok(renamed('@misc{key}\n@misc{x,crossref=key}').includes('crossref=key')));
test("移除末尾换行选项在空行超过一行时仍输出换行", () => assert.equal(serializeBib(parseBib('@misc{k}\n\r\n'),{finalNewline:'none'}),'@misc{k}'));
test("重命名预估数量包含不应更新的自定义命令", () => assert.equal(edit(original).renameEntry('key','n',{texSource:'\\excite{key}'}).externalReferences.length,0));
