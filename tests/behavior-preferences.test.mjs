import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createConfigStore,parseYaml,toYaml} from '../apps/web/src/editor/config.mjs';
import {migrateVersion} from '../apps/web/src/editor/config-migrations.mjs';
import {settingsProposal,layoutProposal} from '../apps/web/src/ui/settings-values.mjs';
import {engineFields} from '../apps/web/src/ui/engine-panel.js';

function enginePanel(choice){
  function element(){
    return {options:[],setAttribute(){},addEventListener(){},append(){},replaceChildren(){},
      add(option){this.options.push(option.value)}};
  }
  globalThis.document={createElement:element};
  globalThis.Option=class {constructor(name,value){this.value=value}};
  let select,status;
  const group={...element(),querySelector:()=>({before(label,result){status=result}})};
  document.createElement=tag=>tag==='select'?(select=element()):element();
  engineFields(group,{...element(),value:'pdflatex'},()=>({choice,globalDefault:'pdflatex',
    result:{resolvedEngine:'pdflatex',reason:'default',evidence:[],diagnostics:[]}}));
  return {select,status};
}
const defaults=readFileSync('apps/web/config.yaml','utf8');
const legacy=(entries,fail=false)=>{
  const data=new Map(Object.entries(entries).map(([k,v])=>['lineae.'+k,v]));
  const storage={getItem:k=>data.get(k),setItem:(k,v)=>{if(fail)throw Error('quota');data.set(k,v)},removeItem:k=>data.delete(k)};
  return {data,store:createConfigStore(defaults,{storage}),storage};
};
const propose=(value,raw,key='ff')=>settingsProposal({editing:{ligatures:{[key]:value}}},[{input:{value:raw},value,path:['editing','ligatures',key]}]).editing.ligatures[key];
const layout={paper:'a4',orientation:'portrait',margins:{top:'2cm',bottom:'2cm',left:'2cm',right:'2cm'}};
function page(patch){return Object.fromEntries(Object.entries({paper:'a4',orientation:'portrait',...layout.margins,...patch}).map(([k,value])=>[k,{value}]))}

test("迁移写入配额不足时删除唯一旧设置", () => {const {data}=legacy({theme:'dark'},true);assert.equal(data.get('lineae.theme'),'dark')});
test("旧字号小数令整份有效配置失效", () => {const {store}=legacy({config:'interface: {zoom: 140}',sourceFontSize:'15.5'});assert.equal(store.value.interface.zoom,140)});
test("旧设置键读取异常连带丢弃已加载的新配置", () => {const c=createConfigStore(defaults,{storage:{getItem(k){if(k==='lineae.config')return 'interface: {zoom: 125}';throw Error('denied')}}});assert.equal(c.value.interface.zoom,125)});
test("旧缩进键会在用户导入替代配置后复活", () => {const {store,storage}=legacy({config:'editing: {indentOnSave: false}',indentOnSave:'true'});store.importYaml('version: 2');assert.equal(createConfigStore(defaults,{storage}).value.editing.indentOnSave,false)});
test("第一版同一数学操作多个快捷键只保留最后一个", () => {const v=migrateVersion({version:1,keybindings:{math:{'ctrl+7':'moveToSuperscript','ctrl+8':'moveToSuperscript'}}});assert.deepEqual(v.keybindings.math.superscript,['ctrl+7','ctrl+8'])});
test("旧版退出公式已有自定义键时强加冲突的 Ctrl+J", () => {const {store}=legacy({config:'version: 1\ninterface: {zoom: 190}\nkeybindings:\n  math: {ctrl+j: moveToSuperscript, ctrl+p: moveAfterParent}'});assert.equal(store.value.interface.zoom,190)});
test("保存修改后外部数组变动绕过工具栏校验", () => {const c=createConfigStore(defaults),toolbar=['open'];c.updateInterface({toolbar});toolbar.push('save');assert.deepEqual(c.value.interface.toolbar,['open'])});
test("空白数字字段被静默写成零", () => {assert.throws(()=>settingsProposal({h:4},[{input:{value:''},path:['h'],value:4}]))});
test("连字开关文字填 null 无法停用原替换", () => assert.equal(propose('ﬀ','null'),null));
test("页边距小数省略零被错误拒绝", () => assert.equal(layoutProposal(layout,page({top:'.5in'})).margins.top,'0.5in'));
test("纸张选项未命中时修改其他偏好会写入空纸型", () => assert.equal(layoutProposal(layout,page({paper:''})),null));
test("界面提供的 pdfLaTeX 默认排版选项无法保存", () => {const c=createConfigStore(defaults);c.importYaml('typesetting: {defaultEngine: pdflatex}');assert.equal(c.value.typesetting.defaultEngine,'pdflatex')});
test("自动解析到 pdfLaTeX 却提示尚未选择引擎", () => assert.match(enginePanel('auto').status.textContent,/pdfLaTeX/));
test("重开指定 pdfLaTeX 的工程后当前引擎下拉框缺少对应项", () => assert.ok(enginePanel('pdflatex').select.options.includes('pdflatex')));
