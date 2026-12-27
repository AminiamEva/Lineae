import test from 'node:test';
import assert from 'node:assert/strict';
import {indentLatex} from '../apps/web/src/editor/latex-indent.mjs';
const document = body => '\\begin{document}\n'+body+'\n\\end{document}';
const format = body => indentLatex(document(body)).text;
const protect = (name,args='',data='  a\n\t b') => {
  const raw='\\begin{'+name+'}'+args+'\n'+data+'\n\\end{'+name+'}';
  assert.ok(format(raw).includes('\n'+data+'\n'));
};

test("保存缩进改写内嵌项目文件的内容", () => protect('filecontents','{fragment.tex}'));
test("保存改变多行脚本字面量的缩进", () => protect('insDLJS','{code}{Code}'));
test("保存改写后续复用的逐字文本寄存器", () => protect('SaveVerbatim','{save}'));
test("保存改变逐字写出文件的空白", () => protect('VerbatimOut','{demo.txt}'));
test("带框逐字代码失去制表符", () => protect('BVerbatim','[boxwidth=2cm]'));
test("示例环境的原始代码被重新排版", () => protect('Example'));
test("保存修改 tcolorbox 写入的外部内容", () => protect('tcbverbatimwrite','{example.txt}'));
test("已注册的局部逐字环境内容被重排", () => assert.ok(format('\\DefineVerbatimEnvironment{demo}{Verbatim}{}\n\\begin{demo}\n\tfoo\n\\end{demo}').includes('\n\tfoo\n')));
test("局部 listings 环境中的程序缩进被改写", () => assert.ok(format('\\lstnewenvironment{codes}{}{}\n\\begin{codes}\n\tfoo\n\\end{codes}').includes('\n\tfoo\n')));
test("注释环境的结束标记被缩进后失效", () => assert.ok(format('\\begin{comment}\nabc\n\\end{comment}').includes('\n\\end{comment}\n')));
test("提前结束输入后的字节被改写", () => assert.ok(indentLatex('\\endinput\n   tail').text.endsWith('   tail')));
test("正文之后留存的草稿被去除前导空白", () => assert.ok(indentLatex(document('abc')+'\n    tail').text.endsWith('    tail')));
test("改变 endlinechar 的文档仍自动重排", () => assert.ok(format('\\endlinechar=-1\n\tdata').includes('\n\tdata\n')));
test("间接调用逐字扫描器的环境丢失源码空白", () => assert.ok(format('\\newenvironment{codeblock}{\\verbatim}{\\endverbatim}\n\\begin{codeblock}\n\tline\n\\end{codeblock}').includes('\n\tline\n')));
test("自定义 comment 排除区的关闭标记被缩进", () => assert.ok(format('\\excludecomment{skipme}\n\\begin{skipme}\nabc\n\\end{skipme}').includes('\n\\end{skipme}\n')));
