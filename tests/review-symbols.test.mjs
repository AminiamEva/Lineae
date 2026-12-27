import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDiagnostics} from '../apps/web/src/editor/project-diagnostics.mjs';
function check(source,bib,other=''){
  const files=new Map([['main.tex',{id:'m',kind:'tex',path:'main.tex',draft:source}],
    ['second.tex',{id:'s',kind:'tex',path:'second.tex',draft:other}]]);
  if(bib!==undefined)files.set('x.bib',{id:'b',kind:'bib',path:'x.bib',draft:bib});
  return projectDiagnostics(source,{files});
}
const spans=(...args)=>check(...args).map(e=>args[0].slice(e.from,e.to));

test("交叉引用命令与键之间有空格时不报缺失", () => assert.deepEqual(spans('\\ref {gone}'),['gone']));
test("标签前含注释时有效引用被误报", () => assert.deepEqual(spans('\\label% note\n{x}\\ref{x}'),[]));
test("单标签包含逗号时错误匹配一半", () => assert.deepEqual(spans('\\label{a,b}\\ref{a}'),['a']));
test("缺失的逗号标签被拆成两条报错", () => assert.deepEqual(spans('\\ref{a,b}'),['a,b']));
test("多键列表中的短键高亮落在另一长键内部", () => assert.equal(check('\\cref{xy,y}')[1].from,9));
test("列表中重复引用的第二处定位返回第一处", () => assert.equal(check('\\cref{x,x}')[1].from,8));
test("星号无链接引用不检查目标", () => assert.deepEqual(spans('\\ref*{x}'),['x']));
test("范围引用遗漏第二个端点", () => assert.deepEqual(spans('\\label{a}\\crefrange{a}{b}'),['b']));
test("跨文件的行号标签被误报为未定义", () => assert.deepEqual(spans('\\ref{x}',undefined,'\\linelabel{x}'),[]));
test("带属性选项的zref缺失未提示", () => assert.deepEqual(spans('\\zref[page]{x}'),['x']));
test("动态标签参数被报告为字面缺失", () => assert.deepEqual(spans('\\ref{\\mykey}'),[]));
test("行间公式中的标签无法被正文引用", () => assert.deepEqual(spans('\\[x\\label{k}\\]\\eqref{k}'),[]));
test("未定义的公式内引用不出现在诊断中", () => assert.deepEqual(spans('$x+\\ref{k}$'),['k']));
test("文档结束后遗留标签掩盖真实缺失", () => assert.deepEqual(spans('\\ref{x}\\end{document}\\label{x}'),['x']));
test("输入终止后的引用触发虚假提示", () => assert.deepEqual(spans('\\endinput\n\\cite{x}'),[]));
test("引用附页码选项时漏掉未定义条目", () => assert.deepEqual(spans('\\citep[3]{x}'),['x']));
test("复合引用未检查后续带注释组", () => assert.deepEqual(spans('\\parencites{a}[p]{b}','@misc{a,title={T}}'),['b']));
test("键列表内的百分号注释被当成键的一部分", () => assert.deepEqual(spans('\\cite{a,% why\n b}','@misc{a,title={T}}'),['b']));
test("手写书目带可选标签时引用被误报", () => assert.deepEqual(spans('\\bibitem[A]{a}\\cite{a}'),[]));
test("圆括号书目在混合库中被漏读", () => assert.deepEqual(spans('\\cite{k}','@misc(other,title={T})\n@misc(k,title={T})\n@misc{b,title={X}}'),[]));
test("无字段条目的键未进入索引", () => assert.deepEqual(spans('\\cite{a}','@misc{a}\n@misc{b,title={B}}'),[]));
test("已知空书目仍压制所有缺失提示", () => assert.deepEqual(spans('\\cite{x}',''),['x']));
test("书目字段中嵌套的示例被当作实际条目", () => assert.deepEqual(spans('\\cite{a}','@misc{b,title={@misc{a,title={X}}}}'),['a']));
