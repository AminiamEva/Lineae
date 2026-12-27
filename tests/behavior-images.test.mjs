import test from 'node:test';
import assert from 'node:assert/strict';
import {installImageDrop,startImageCrop,chooseImageFile,availableImagePath} from '../apps/web/src/editor/image-node.js';
import {clearProjectAssets,projectAssets,rememberAsset,setProjectAssets,setProjectAssetPersister} from '../apps/web/src/editor/project-assets.js';
const image=(name='pic.png',type='image/png')=>new File(['a'],name,{type});
function scene(){
  clearProjectAssets();setProjectAssetPersister(null);
  globalThis.Image=class {async decode(){}};
  const events={},insertions=[];
  const paper={addEventListener:(k,fn)=>events[k]=fn};
  const chain={focus:()=>chain,command:()=>chain,insertContentAt:(p,c)=>{insertions.push(c);return chain},run:()=>true};
  const editor={chain:()=>chain,state:{doc:{},selection:{from:1,to:2},tr:{setMeta(){}}},view:{dispatch(){},posAtCoords:()=>({pos:2}),dom:{closest:()=>null}}};
  installImageDrop(editor,paper);
  const run=async(kind='paste',files=[image()],extra={})=>{
    const data={items:files.map(file=>({kind:'file',type:file.type,getAsFile:()=>file})),files,getData:()=>''};
    const event={clipboardData:data,dataTransfer:data,composedPath:()=>[],preventDefault(){this.defaultPrevented=true},stopPropagation(){},...extra};
    await events[kind](event);
    return insertions[0]?.[0].attrs.path;
  };
  return {editor,run};
}
function crop(type='documentImage',accepted=true,locked=false){
  return startImageCrop({isEditable:!locked,state:{doc:{nodeAt:()=>({type:{name:type},attrs:{}})}},view:{nodeDOM:()=>({dispatchEvent:e=>{if(accepted)e.preventDefault()}})}},1);
}
async function pick(files){
  const listeners={};let result=[];
  const target={files,addEventListener:(k,f)=>listeners[k]=f,remove(){},click:()=>listeners.change()};
  globalThis.document={createElement:()=>target,body:{append(){}}};
  await chooseImageFile(f=>result=f,{multiple:true});
  return result;
}

test("剪贴板 JPEG 别名生成 undefined 扩展名", async () => assert.match(await scene().run('paste',[image('a.jpg','image/pjpeg')]),/\.jpg$/));
test("只有 files 没有 items 的粘贴数据丢失图片", async () => assert.ok(await scene().run('paste',[],{clipboardData:{files:[image()],getData:()=>''}})));
test("剪贴板文件项缺 MIME 时忽略有效图片文件", async () => assert.ok(await scene().run('paste',[image('x.png','')])));
test("放下系统未标注 MIME 的有效图片无反应", async () => assert.ok(await scene().run('drop',[image('x.png','')])));
test("拖入带圆括号的截图文件名无法插图", async () => assert.ok(await scene().run('drop',[image('Pic (2).png')])));
test("浏览器拖入无扩展名图片产生不可重开引用", async () => assert.equal(await scene().run('drop',[image('pic')]),'pic.png'));
test("多选图片混入普通附件无法在选取阶段剔除", async () => assert.equal((await pick([image(),image('x.txt','text/plain')])).length,1));
test("拖入保留名附件造成不可存的图像引用", async () => assert.equal(await scene().run('drop',[image('aux.png')]),undefined));
test("使用自动编号避让时仍命中待替换无后缀图片", () => assert.equal(availableImagePath(image(),'pic-2',p=>p==='pic.png'),'pic-3.png'));
test("插入与已有附件仅大小写不同的文件造成导出冲突", () => {scene();rememberAsset('Pic.png',image());assert.equal(availableImagePath(image()),'pic-2.png')});
test("粘贴解码期间光标移动仍替换旧范围", async () => {const {run,editor}=scene();const op=run();editor.state.selection={from:4,to:4};assert.equal(await op,undefined)});
test("图片解码期间开始组合输入仍提交插入", async () => {const {run,editor}=scene();const op=run();editor.view.composing=true;assert.equal(await op,undefined)});
test("文档锁定时拖放仍可插图", async () => {const {run,editor}=scene();editor.isEditable=false;assert.equal(await run('drop'),undefined)});
test("公式字段上的图片拖放写入正文", async () => assert.equal(await scene().run('drop',undefined,{composedPath:()=>[{tagName:'MATH-FIELD'}]}),undefined));
test("已处理的粘贴事件再次插入外部图片", async () => assert.equal(await scene().run('paste',undefined,{defaultPrevented:true}),undefined));
test("拖入多图期间文档改变仍继续登记下一张", async () => {const {run,editor}=scene();setProjectAssets({files:new Map()});let count=0;setProjectAssetPersister(()=>{count++;editor.state.doc={};return 'x.png'});await run('drop',[image(),image('b.png')]);assert.equal(count,1)});
test("持久化时退出工程会将旧图写入独立文稿", async () => {const {run,editor}=scene();setProjectAssets({files:new Map()});setProjectAssetPersister(()=>{editor.state.doc={};setProjectAssets(null);return null});await run();assert.deepEqual(projectAssets(),[])});
test("裁剪事件被正确处理反而报告失败", () => assert.equal(crop(),true));
test("只读画布仍能进入裁剪模式", () => {const editor={isEditable:false,state:{doc:{nodeAt:()=>({attrs:{},type:{name:'documentImage'}})}},view:{nodeDOM:()=>assert.fail()}};assert.equal(startImageCrop(editor,0),false)});
