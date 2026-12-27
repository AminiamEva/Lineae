// Run with node --test tests/review-panels.browser.cjs
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {build}=require('esbuild');
let browser,page,bundle;
before(async()=>{
  const entry=[
    'export {openColorPalette} from "./apps/web/src/ui/color-palette.js";',
    'export {openTableSizePicker} from "./apps/web/src/ui/table-size-picker.js";',
    'export {createOutlinePanel} from "./apps/web/src/ui/outline-panel.js";',
    'export {installGlobalSearch} from "./apps/web/src/project/global-search.js";',
  ].join('\n');
  const result=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,format:'iife',
    globalName:'ui',write:false,loader:{'.html':'text','.yaml':'text'}});
  bundle=result.outputFiles[0].text;
  browser=await chromium.launch();
  page=await browser.newPage();
});
after(async()=>{await browser?.close()});

function setup(){
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
  const button=()=>document.body.appendChild(document.createElement('button'));
  const anchor=button(), picked=[],opened=[],reveals=[],moves=[];
  anchor.innerHTML='<span>A</span>';
  const key=(target=document,key='Escape',init={})=>{
    const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...init});
    if(init.cancelled)event.preventDefault();
    target.dispatchEvent(event);
    return event;
  };
  const palette=(value='',auto=true)=>ui.openColorPalette({anchor,value,allowAuto:auto,
    onPick:hex=>picked.push(hex),onAuto:()=>picked.push(null)}).element;
  const table=()=>{
    const paper=document.body.appendChild(document.createElement('main'));
    paper.className='document-page';
    ui.openTableSizePicker({currentTarget:anchor,detail:0},paper,(...data)=>picked.push(data));
    return $('.table-size-picker');
  };
  const draw=()=>{
    table().lastElementChild.click();
    const layer=$('.table-draw-layer');
    const paper=$('main');
    paper.style.height='400px';
    paper.style.lineHeight='20px';
    layer.setPointerCapture=()=>{};
    const send=(type,pointerId=1,button=0)=>{
      layer.dispatchEvent(new PointerEvent(type,{pointerId,button,clientX:type==='pointerdown'?80:220,clientY:type==='pointerdown'?100:220}));
    };
    return {layer,send};
  };
  const files=[{id:'a',path:'a.tex',draft:'aa'}, {id:'b',path:'b.tex',draft:'bb'}];
  const state={project:{activeFileId:'a',files:new Map(files.map(f=>[f.path,f]))},
    source:'aa',activate:()=>{},callbacks:{},headings:[{position:2,level:1,text:'One'},{position:12,level:2,text:'Two'}]};
  const search=(open=true)=>{
    document.addEventListener('lineae-search-reveal',e=>reveals.push(e.detail));
    const api=ui.installGlobalSearch({toggle:anchor,sessions:{text:()=>state.source},
      getProject:()=>state.project,openFile:id=>{opened.push(id);return state.activate(id)}});
    if(open)api.show();return api;
  };
  const submit=value=>{$('input').value=value;$('form').requestSubmit()};
  const hits=()=>all('.project-search-hit');
  const outline=()=>{
    const editor={view:{focus:()=>moves.push('focus'),nodeDOM:pos=>{moves.push(pos);return null}},
      commands:{setTextSelection:pos=>moves.push(pos),scrollIntoView:()=>{}},
      state:{doc:{forEach:cb=>files.forEach((f,i)=>cb({type:{name:'projectRegion'},attrs:f},10*i))},selection:{from:3}},
      on:(name,fn)=>state.callbacks[name]=fn};
    state.editor=editor;
    const api=ui.createOutlinePanel(editor,{readOutline:()=>state.headings,navigate:()=>moves.push('nav')});
    api.show();return api;
  };
  Object.assign(window,{$,all,key,anchor,button,picked,palette,table,draw,state,files,search,submit,hits,opened,reveals,outline,moves});
}

function check(title,scenario){
  test(title,async()=>{
    await page.reload();
    await page.addScriptTag({content:bundle});
    await page.evaluate(setup);
    assert.equal(await page.evaluate(scenario),true);
  });
}

check("调色板输入法取消候选时关闭", ()=>{const p=palette();key(document,'Escape',{isComposing:true});return p.isConnected});
check("调色板误消费键码229", ()=>{const p=palette();key(document,'Escape',{keyCode:229});return p.isConnected});
check("下层控件已消费Esc仍关闭调色板", ()=>{const p=palette();key(document,'Escape',{cancelled:true});return p.isConnected});
check("点击调色按钮内的图标被视为外部点击", ()=>{const p=palette();$('button span').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));return p.isConnected});
check("重复打开调色板后两个弹层同时生效", ()=>{palette();palette();return all('.color-popover').length===1});
check("调色板关闭后迟到的系统颜色选择仍修改选区", ()=>{const p=palette(),input=$('input');key();input.dispatchEvent(new Event('change'));return !picked.length});
check("来源按钮卸载后旧色块仍发出格式修改", ()=>{palette();anchor.remove();$('.color-swatch').click();return !picked.length});
check("颜色控件禁用时仍能用旧弹窗清除颜色", ()=>{palette();anchor.disabled=true;$('.color-popover-auto').click();return !picked.length});
check("当前颜色按名称传入时漏掉选中色块", ()=>{palette('blue');return $('.is-active')?.dataset.color==='blue'});
check("自定义取色器打开时丢失已选择的命名色", ()=>{palette('red');return $('input').value==='#ff0000'});
check("简写颜色值在选色器中重置为黑色", ()=>{palette('#f00');return $('input').value==='#ff0000'});
check("已选色块只用视觉类标识不向读屏报告", ()=>{palette('#ff0000');return $('.is-active').getAttribute('aria-pressed')==='true'});
check("自动颜色状态没有反馈给辅助技术", ()=>{palette();return $('.color-popover-auto').getAttribute('aria-pressed')==='true'});
check("调色对话框未提供可访问名称", ()=>{return !!palette().getAttribute('aria-label')});
check("键盘唤起调色板后无法直接访问当前色块", ()=>{anchor.focus();palette('#ff0000');return document.activeElement===$('.is-active')});
check("用Esc退出调色板后焦点掉到页面主体", ()=>{anchor.focus();palette();$('.color-swatch').focus();key(document.activeElement);return document.activeElement===anchor});
check("色板节点被移除后遗留监听器仍截获Esc", ()=>{palette().remove();return !key().defaultPrevented});
check("表格选择器抢走输入法退出键", ()=>{const p=table();key(document.activeElement,'Escape',{isComposing:true});return p.isConnected});
check("表格网格忽略控件已消费的退出事件", ()=>{const p=table();key(document.activeElement,'Escape',{cancelled:true});return p.isConnected});
check("表格插入后旧网格再次收到激活会重复建表", ()=>{const p=table(),cell=$('.table-size-grid button');cell.click();cell.click();return picked.length===1});
check("表格触发控件被移除后仍插入", ()=>{const p=table();anchor.remove();$('.table-size-grid button').click();return !picked.length});
check("表格选择过程中变为只读仍提交插入", ()=>{const p=table();anchor.disabled=true;$('.table-size-grid button').click();return !picked.length});
check("绘表时接收其他指针的松开事件", ()=>{const d=draw();d.send('pointerdown');d.send('pointerup',2);return !picked.length});
check("已取消绘表后原指针抬起仍然提交", ()=>{const d=draw();d.send('pointerdown');d.send('pointercancel');d.send('pointerup');return !picked.length});
check("绘表期间无关手指取消操作会中断主笔", ()=>{const d=draw();d.send('pointerdown');d.send('pointercancel',2);return d.layer.isConnected});
check("绘表时仅按Shift就退出操作", ()=>{const d=draw();key(document,'Shift',{shiftKey:true});return d.layer.isConnected});
check("绘表被组合输入键事件意外关闭", ()=>{const d=draw();key(document,'Process',{isComposing:true});return d.layer.isConnected});
check("绘表中途丢失指针捕获仍保留绘制层", ()=>{const d=draw();d.send('pointerdown');d.send('lostpointercapture');return !d.layer.isConnected});
check("绘表拖动期间画布被卸载仍向旧稿提交", ()=>{const d=draw();d.send('pointerdown');$('main').remove();d.send('pointerup');return !picked.length});
check("绘表预览受第二根手指移动干扰", ()=>{const d=draw();d.send('pointerdown');d.send('pointermove',2);return !d.layer.firstChild.dataset.size});
check("文档大纲把后续文件排在前一个文件的标题前", ()=>{outline();return $('.outline-file').nextElementSibling.dataset.headingPosition==='2'});
check("文件标题按钮在事务刷新时失去键盘焦点", ()=>{outline();$('.outline-file').focus();state.callbacks.transaction();return document.activeElement.dataset.outlineFile==='a.tex'});
check("前文编辑移动标题后大纲键盘定位丢失", ()=>{outline();$('[data-heading-position]').focus();state.headings[0].position++;state.callbacks.transaction();return document.activeElement.dataset.headingPosition==='3'});
check("原生导航接管后普通大纲仍滚动编辑器", async ()=>{const a=outline();a.panel.addEventListener('lineae-outline-navigate',e=>e.preventDefault());$('[data-heading-position]').click();await new Promise(requestAnimationFrame);return !moves.length});
check("文档切换后上一帧的导航仍读取过期坐标", async ()=>{outline();$('[data-heading-position]').click();state.editor.state.doc={};await new Promise(requestAnimationFrame);return !moves.includes(2)});
check("已卸载的文件行仍移动新文档选区", ()=>{outline();const f=$('.outline-file');state.callbacks.transaction();f.click();return !moves.length});
check("已被删除的标题仍允许跳转", ()=>{outline();const h=$('[data-heading-position]');state.headings=[];state.callbacks.transaction();h.click();return !moves.length});
check("大纲捕获输入法Esc并抢焦点", ()=>{const a=outline();key(document,'Escape',{isComposing:true});return !a.panel.hidden&&!moves.length});
check("取消文件面板内部操作时外层大纲同时关闭", ()=>{const a=outline();key(document,'Escape',{cancelled:true});return !a.panel.hidden});
check("关闭内层色板同时关闭大纲", ()=>{const a=outline();const p=palette();key();return !p.isConnected&&!a.panel.hidden});
check("编辑器销毁后留下可操作的大纲", ()=>{const a=outline();state.callbacks.destroy();return !a.panel.isConnected});
check("搜索首次显示前按钮没有折叠状态", ()=>{search(false);return anchor.getAttribute('aria-expanded')==='false'});
check("搜索结果误打开新项目中重名文件", ()=>{search();submit('bb');state.project={...state.project};hits()[0].click();return !opened.length});
check("搜索条目对应文件删除后仍尝试激活", ()=>{search();submit('bb');state.project.files.delete('b.tex');hits()[0].click();return !opened.length});
check("同一路径目标换名后仍按旧命中切文件", ()=>{search();submit('bb');files[1].path='c.tex';hits()[0].click();return !opened.length});
check("重新检索后旧按钮仍可发起打开请求", ()=>{search();submit('bb');const h=hits()[0];submit('aa');h.click();return !opened.length});
check("隐藏搜索后旧点击仍能切换当前文件", ()=>{const a=search();submit('bb');a.hide();hits()[0].click();return !opened.length});
check("同一文件连续定位时较慢的第一次点击覆盖新位置", async ()=>{search();submit('a');let done;state.activate=()=>new Promise(r=>done=r);hits()[0].click();state.activate=()=>{};hits()[1].click();await Promise.resolve();done();await Promise.resolve();return reveals.length===1&&reveals[0].start===1});
check("文件激活被拒绝仍在原文件发出定位", async ()=>{search();submit('aa');state.activate=()=>false;hits()[0].click();await Promise.resolve();return !reveals.length});
check("恰好五百个搜索结果误报已截断", ()=>{const a=search();state.source='a'.repeat(500);submit('a');return hits().length===500&&!a.panel.textContent.includes('500+')});
check("搜索框已消费的Esc仍关闭面板", ()=>{const a=search();key($('input'),'Escape',{cancelled:true});return a.isOpen()});
check("搜索表单在输入法尚未提交时检索临时文字", ()=>{search();$('input').dispatchEvent(new CompositionEvent('compositionstart'));submit('aa');return !hits().length});
check("键盘退出搜索时焦点留在隐藏的输入框", ()=>{search();key($('input'));return document.activeElement===anchor});
check("搜索面板打开时再次调用搜索无法选中查询", ()=>{const a=search();submit('a');hits()[0].focus();a.show();return document.activeElement===$('input')&&$('input').selectionEnd===1});
