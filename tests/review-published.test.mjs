import test from 'node:test';
import assert from 'node:assert/strict';
import {suppliedBibliography} from '../apps/web/src/typesetting/rtex/supplied-bibliography.mjs';
const command='\\bibliography{refs}';
const records='\\begin{thebibliography}{1}\n\\bibitem{a} A.\n\\end{thebibliography}';
const view=(bbl=records,source=command)=>suppliedBibliography({mainFile:'book.tex',source,
  files:[{path:'book.bbl',bytes:Array.from(new TextEncoder().encode(bbl))}]});
const compile=source=>view().compileText(source);
const redirected=/\\input\s*\{lb0\.ltx\}/;

test("注释中的宏重定义导致编译器忽略随稿文献", () => assert.match(compile('% \\def\\bibliography{}\n'+command),redirected));
test("逐字示例让真实文献失去重定向", () => assert.match(compile('\\verb|\\renewcommand{\\bibliography}{}|\n'+command),redirected));
test("宏别名替换过的书目命令仍被强行改写", () => {const s='\\let\\bibliography\\custom\n'+command;assert.equal(compile(s),s)});
test("书目命令以字符串展示时被替换", () => {const s='\\string'+command;assert.equal(compile(s),s)});
test("文件终止后的书目命令被处理", () => {const s='\\endinput\n'+command;assert.equal(compile(s),s)});
test("文档结束后的存档源码被改写", () => {const s='\\end{document}\n'+command;assert.equal(compile(s),s)});
test("注释切断的重定义未阻止覆盖自定义书目", () => {const s='\\def% note\n\\bibliography#1{}\n'+command;assert.equal(compile(s),s)});
test("逐字环境里的伪书目内容被当成可编译资源", () => assert.equal(view('\\begin{verbatim}\n'+records+'\n\\end{verbatim}'),null));
test("书目环境前置同一行排版命令时漏掉附件", () => assert.ok(view('\\small '+records)));
test("跨行书目参数无法在不漂移源码的情况下加载", () => assert.match(compile('\\bibliography\r\n{references}'),/\\input *\r\n *\{lb0\.ltx\}/));
