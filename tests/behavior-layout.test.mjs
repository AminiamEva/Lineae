import test from 'node:test';
import assert from 'node:assert/strict';
import {changePageLayout} from '../apps/web/src/editor/page-layout-history.js';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';
import {Schema} from '@tiptap/pm/model';
import {EditorState} from '@tiptap/pm/state';
import {history,undoDepth} from '@tiptap/pm/history';
const cls='\\documentclass{article}\r\n',start='\\begin{document}',body='\r\nx\r\n\\end{document}';
function change(patch,options={}){
  const {engine='xelatex',prefix=cls,paper=false,tail=body,composing=false}=options;
  const preamble=prefix+start;
  const schema=new Schema({nodes:{doc:{attrs:{layoutPreamble:{default:null}},content:'text*'},text:{}}});
  const editor={state:EditorState.create({schema,plugins:[history()]}),view:{composing:paper&&composing,dispatch:tr=>{editor.state=editor.state.apply(tr)}}};
  const sourceView={hidden:paper,value:preamble+tail,flush(){},composing:!paper&&composing,
    applyChanges(changes){for(const c of [...changes].reverse())this.value=this.value.slice(0,c.from)+c.insert+this.value.slice(c.to)}};
  const current=readPageSetup(preamble,engine);
  const result=changePageLayout({editor,sourceView,current,preamble,patch,engine});
  return {text:paper?(editor.state.doc.attrs.layoutPreamble??preamble):sourceView.value,editor,result,current};
}
const custom={margins:{left:'22mm'}};

test("源码改页边距会改写正文里的 geometry 示例", () => {const tail='\n\\begin{verbatim}\n\\usepackage[margin=1cm]{geometry}\n\\end{verbatim}'+body;assert.ok(change(custom,{tail}).text.endsWith(tail))});
test("切换纸张时错误改写已注释的页面命令", () => {const prefix=cls+'% \\usepackage[margin=1cm]{geometry}\r\n';assert.ok(change({paper:'a5'},{prefix}).text.startsWith(prefix))});
test("写入单边页边距时重写其他已创作选项", () => {const prefix=cls+'\\usepackage[margin=1in,showframe]{geometry}\r\n';assert.ok(change(custom,{prefix}).text.startsWith(prefix))});
test("A3 纸张 在源码模式调整方向时回退为其他纸型", () => {const prefix=cls+'\\usepackage[a3paper]{geometry}\r\n';assert.equal(change({orientation:'landscape'},{prefix}).result.paper,'a3')});
test("不变的页面设置在正文产生多余撤销步骤", () => {const {editor}=change({orientation:'portrait'},{paper:true});assert.equal(undoDepth(editor.state),0)});
test("源码模式修改页面时仍污染隐藏正文的历史属性", () => assert.equal(change(custom).editor.state.doc.attrs.layoutPreamble,null));
test("源码输入法尚在组合时页面命令覆盖源码", () => assert.equal(change(custom,{composing:true}).text,cls+start+body));
test("正文输入法组合中布局命令插入历史事务", () => assert.equal(undoDepth(change(custom,{paper:true,composing:true}).editor.state),0));
