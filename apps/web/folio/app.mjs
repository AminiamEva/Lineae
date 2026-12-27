import {Manuscript,bounds,caret,inside,moveBlock} from './model.mjs';
import {Compositor,PITCH,hit,locate} from './layout.mjs';
import {textChange,split,remove,format,blockStyle,cellMove,tableAction,insertObject,resizeImage,navigate,patch} from './operations.mjs';
import {surface} from './surface.mjs';
import {typography} from './type.mjs';
import {createFormulas} from './formula.mjs';
import {sourceView} from './source.mjs';
import {sample,empty} from './sample.mjs';
import {addImage,openFiles,saveFiles} from './files.mjs';
import {pageSettings} from './settings.mjs';
import {controls} from './controls.mjs';
import {createFocus} from './focus.mjs';
import {declarations} from './declarations.mjs';

const $=id=>document.getElementById(id);
const input=$('input'),paper=$('paper'),stack=$('stack');
let zh=false,project,m,layout,cm,refresh,active,marks=false,pending=[],math=false,affinity=1,goal=null;
let linked,freshInline,composition,editPrefix=false;
let dirty=false,scheduled=0,toastTimer,composing=false;
const t=(en,cn)=>zh?cn:en;
function message(text){
  clearTimeout(toastTimer);$('message').textContent=text;$('message').hidden=false;
  toastTimer=setTimeout(()=>$('message').hidden=true,3600);
}
function protectedText(){
  message(t('This range includes TeX structure. Edit it in Source.','选区跨越 TeX 结构，请在源码中编辑。'));
}
function reflow(){
  if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;render();});
}
function focusPaper(){
  input.focus({preventScroll:true});
}
const formulas=createFormulas($('math'),{
  focus(node){
    freshInline=null;active=node;math=true;pending=[];
    m.selection={anchor:node.bodyFrom,head:node.bodyTo};
    cm.sync(m.source,m.selection);paint();
  },
  selection(node,anchor,head){
    if(active!==node||!math)return;
    m.selection={anchor,head};
    cm.sync(m.source,m.selection,false);
    paint();
  },
  preview(node,latex){
    if(active!==node||!math)return;
    refresh.matrix(formulas.inArray);
    if(latex==null)return cm.sync(m.source,m.selection,false);
    const text=m.source.slice(0,node.bodyFrom)+latex+m.source.slice(node.bodyTo);
    cm.sync(text,{anchor:node.bodyFrom,head:node.bodyFrom+latex.length},false);
  },
  // ResizeObserver runs before paint. Place the active field and adjacent
  // ink in the same frame, including a move to the next sheet.
  resize(){if(math&&active)render();else reflow();},invalid:protectedText,
  promote(node){
    if(node!==freshInline||m.source.slice(node.bodyFrom,node.bodyTo).trim())return false;
    freshInline=null;active=null;math=false;
    // Replace the first insertion as one gesture without painting an empty frame.
    m.history(false);
    insertMath(true);
    return true;
  },
  commit(node,latex){
    if(!layout.objects.some(c=>c.atom===node))return;
    math=false;active=null;
    transact(patch(node.bodyFrom,node.bodyTo,latex,node.to+latex.length-node.bodyTo+node.bodyFrom),'',false);
  },
  leave(node,direction){
    math=false;active=null;
    const current=layout.objects.find(c=>c.from===node.from);
    select(caret(direction==='after'?current?.to??node.to:node.from));
  }
});
const metrics=typography(formulas.measure,()=>({project,source:m.source}),reflow);
const engine=new Compositor(metrics),pages=surface(formulas,metrics);
function render(reveal=false){
  if(!m)return;
  if(composition)return paintComposition();
  formulas.begin(m.source,m.change);
  layout=engine.layout(m.source,m.doc);
  paint(reveal);
}
function paint(reveal=false){
  clearProbe();
  if(!layout||!refresh||composition)return;
  const {head}=m.selection;
  const {part,block,run}=inside(m.doc,head);
  const pos=locate(layout,head,affinity);
  refresh({m,block,active,marks,pending,run,math,inArray:formulas.inArray,linked:linked.enabled,cjk:metrics.cjkStyle});
  $('pages').textContent=t('Page ','页 ')+(1+Math.floor((pos?.line.y??0)/PITCH))+' / '+layout.pages;
  const [a,b]=bounds(m.selection);
  const kind=active?.type??(part?.type==='caption'?'caption':block?.type)??'source';
  const names={paragraph:['Paragraph','段落'],heading:['Heading','标题'],math:['Equation','公式'],image:['Image','图片'],raw:['Source','源码'],source:['Source','源码'],caption:['Caption','题注'],table:['Table','表格'],list:['List','列表']};
  $('range').title=t('Inspect glyphs and source ranges','检查字形和源码区间');
  $('range').textContent=t(...names[kind])+(block?' '+(m.doc.blocks.indexOf(block)+1):'')+'   ·   '+(a===b?a:a+' – '+b);
  const prefix=m.source.slice(0,head).split(/\r\n?|\n/);
  $('location').textContent=t('Ln ','行 ')+prefix.length+t('   Col ','   列 ')+(prefix.at(-1).length+1);
  dirty=m.source!==project.source;
  document.title=(dirty?'• ':'')+project.name+' · Folio';
  pages.paint({layout,source:m.source,selection:m.selection,active,affinity,marks},reveal);
  linked.update();
}
function select(selection,focus=true,scroll=true){
  if(focus)focusPaper();
  m.selection=selection;
  active=layout.objects.find(c=>c.from===Math.min(selection.head,selection.anchor)&&c.to===Math.max(selection.head,selection.anchor))?.atom;
  math=false;
  cm.sync(m.source,selection,scroll);
  paint(scroll);
}
function transact(change,group='',focus=true){
  if(!change){protectedText();return;}
  if(!change.edits){select(change.next,focus);return;}
  m.apply(change.edits,change.next,group);
  active=null;math=false;affinity=1;
  if(focus)focusPaper();
  render(true);
  if(m.selection.head===m.selection.anchor){
    const snapped=locate(layout,m.selection.head);
    if(snapped&&snapped.pos!==m.selection.head)m.selection=caret(snapped.pos);
  }
  cm.sync(m.source,m.selection);
}
function history(forward){
  formulas.finish();
  if(!m.history(forward))return true;
  active=null;math=false;pending=[];
  cm.sync(m.source,m.selection);
  render(true);
  return true;
}
function changed(edits,selection){
  if(edits.length)m.apply(edits,selection,'source');
  m.selection=selection;
  active=null;pending=[];math=false;
  if(edits.length)render(true);
  else paint(true);
}
function load(data){
  project=data;freshInline=null;
  metrics.clear();math=false;active=null;pending=[];marks=false;
  $('name').value=project.name;
  m=new Manuscript(project.source);
  const para=m.doc.blocks.find(b=>b.type==='paragraph');
  if(para)m.selection=caret(para.bodyFrom);
  if(!cm)cm=sourceView($('source'),()=>m,changed);
  linked??=createFocus({cm,paper,stack,read:()=>({m,layout,active,math,affinity,composing})});
  cm.sync(m.source,m.selection,false);
  cm.view.scrollDOM.scrollTop=0;
  paper.scrollTop=0;
  render();
}
function confirmDiscard(){
  if(!dirty)return Promise.resolve(true);
  const dialog=$('confirm');
  dialog.querySelector('p').textContent=t('Discard unsaved changes to ','放弃未保存的修改？ ')+project.name+(zh?'':'?');
  const [cancel,yes]=dialog.querySelectorAll('button');
  cancel.textContent=t('Cancel','取消');yes.textContent=t('Discard','放弃');
  dialog.returnValue='cancel';
  return new Promise(resolve=>{dialog.onclose=()=>resolve(dialog.returnValue==='continue');dialog.showModal();});
}
window.addEventListener('beforeunload',e=>{if(dirty||math){e.preventDefault();e.returnValue='';}});
$('name').onchange=()=>{
  const name=$('name').value.trim().replace(/[\\/:*?"<>|]/g,'-').replace(/\.tex$/i,'');
  project.name=(name||'main')+'.tex';$('name').value=project.name;
  if(project.path)project.path=project.path.replace(/[^/]*$/,()=>project.name);
  paint();
};
async function save(zip){
  formulas.finish();
  const current=m.source;
  try{
    const {name,blob}=await saveFiles(project,current,zip);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),20000);
    if(zip||!project.assets.size){project.source=current;paint();}
    else message(t('TeX saved separately. Save project to include images.','已单独保存 TeX。保存工程可包含图片。'));
  }catch(err){message(err.message);}
}
async function open(files){
  formulas.finish();
  try{
    const data=await openFiles(files);
    if(await confirmDiscard())load(data);
  }catch(err){message(err.message);}
}
$('open').onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)open(files);};
let replacing=false;
function addPicture(file){
  try{
    const path=addImage(project,file,m.source);
    if(replacing&&active?.type==='image')transact(patch(active.bodyFrom,active.bodyTo,path,active.from));
    else{
      const cmd='\\includegraphics[width=0.6\\linewidth]{'+path+'}';
      const change=insertObject(m,cmd);
      if(!change)return protectedText();
      if(!/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^}]*\bgraphicx\b/.test(m.source.slice(0,m.doc.from))){
        const at=m.source.indexOf('\\begin{document}');
        if(at>=0){
          const insert='\\usepackage{graphicx}'+m.eol;
          change.edits.unshift({from:at,insert});change.next=caret(change.next.head+insert.length);
        }
      }
      transact(change);
    }
    const image=layout.objects.find(c=>c.atom.path===path);
    if(image)select({anchor:image.from,head:image.to});
  }catch(err){message(err.message);}
  replacing=false;
}
$('upload').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)addPicture(file);};
function mode(name){
  document.body.dataset.view=name;
  if(name==='source')cm.view.focus();
  else if(name==='paper')focusPaper();
  cm.view.requestMeasure();render(true);
}
function insertMath(display,command){
  const [a,b]=bounds(m.selection);
  const selected=m.source.slice(a,b);
  const numbered=display==='numbered';
  if(/[\r\n$%&]/.test(selected))return protectedText();
  const text=display?'\\['+selected+'\\]':'$'+(selected||' ')+'$';
  const body=numbered?'\\begin{equation}'+selected+'\\end{equation}':text;
  const op=insertObject(m,body,!display);
  if(!op)return protectedText();
  transact(op);
  const node=layout.objects.find(c=>c.from===m.selection.head&&c.atom.type==='math')?.atom;
  if(node){
    formulas.edit(node);
    freshInline=!display&&!selected?node:null;
    if(command){
      if(selected)formulas.command('selectAll');
      formulas.run(command);
    }
  }
}
function openCommands(){
  const actions={textbf:'bold',textit:'italic',underline:'underline',section:'section',
    subsection:'subsection',subsubsection:'subsubsection',itemize:'itemize',enumerate:'enumerate',
    tabular:'table',includegraphics:'image',equation:'numbered',displaymath:'display',math:'inline'};
  const {macros}=declarations(m.source.slice(0,m.doc.from).split('\\begin{document}')[0]);
  const revision=m.revision;
  formulas.openPalette({
    rect:()=>input.getBoundingClientRect(),macros,extra:Object.keys(actions),
    literal:()=>type('\\'),
    choose(name){
      if(m.revision!==revision)return;
      if(Object.hasOwn(actions,name))action(actions[name]);
      else insertMath(false,name);
    },
  });
}
function action(key,value){
  if(key==='linked'){linked.toggle();paint();return;}
  if(['zoom','in','out','fit'].includes(key)){
    pages.setZoom(key==='fit'?0:key==='zoom'?value/100:pages.scale+(key==='in'?.1:-.1));
    linked.update();
    return;
  }
  if(key==='cjk'){
    if(metrics.setCjkStyle(value))render();
    if(document.body.dataset.view!=='source')focusPaper();
    return;
  }
  if(math){
    if(key==='palette')return formulas.openPalette();
    if(['undo','redo'].includes(key))return formulas.command(key);
    if(['bold','italic','underline','fraction','root','matrix','cases','sum','int','prod',
        'superscript','subscript','addRow','addColumn','removeRow','removeColumn'].includes(key))
      return formulas.run(({fraction:'frac',root:'sqrt',matrix:'pmatrix'})[key]??key);
  }
  formulas.finish();math=false;
  if(['undo','redo'].includes(key))return history(key==='redo');
  if(['paper','split','source'].includes(key))return mode(key);
  if(key==='open')return $('open').click();
  if(key==='new')return confirmDiscard().then(ok=>{if(ok){load({name:'Untitled.tex',source:empty,assets:new Map()});focusPaper();paint();}});
  if(key==='tex'||key==='zip')return save(key==='zip');
  if(key==='language'){
    zh=!zh;document.documentElement.lang=zh?'zh-CN':'en';
    refresh=controls(action,t);paint();return;
  }
  if(key==='settings')return settings();
  if(key==='marks'){marks=!marks;return paint();}
  if(document.body.dataset.view==='source')mode('split');
  if(key==='locate'){
    const [from,to]=bounds(m.selection);
    const cell=layout.objects.find(c=>c.atom.type==='math'&&c.atom.bodyFrom<=from&&to<=c.atom.bodyTo);
    if(cell&&formulas.editSource(cell.atom,from,to))return;
    const at=locate(layout,m.selection.head);
    if(at)select(caret(at.pos));return;
  }
  if(key==='image'||key==='replace'){replacing=key==='replace';$('upload').click();return;}
  if(key==='remove'&&active)return transact(patch(active.from,active.to,''));
  if(key==='table'){
    const nl=m.eol;
    const prefix='\\begin{tabular}{lll}'+nl+'\\hline'+nl;
    const tex=prefix+[' & & \\\\','\\hline',' & & \\\\',' & & \\\\','\\hline','\\end{tabular}'].join(nl);
    return transact(insertObject(m,tex,false,prefix.length));
  }
  if(['row','column','removeRow','removeColumn'].includes(key))return transact(tableAction(m,key));
  if(key==='numbered')return insertMath('numbered');
  if(key==='inline'||key==='display')return insertMath(key==='display');
  if(['bold','italic','underline'].includes(key)){
    if(m.selection.anchor!==m.selection.head)return transact(format(m,key));
    pending=pending.includes(key)?pending.filter(k=>k!==key):pending.concat(key);
    focusPaper();paint();return;
  }
  transact(blockStyle(m,key));
}

function settings(){
  const config=pageSettings(m);
  if(!config)return protectedText();
  const dialog=document.createElement('dialog');
  dialog.id='settings';
  const form=document.createElement('form');
  form.method='dialog';
  dialog.append(form);document.body.append(dialog);
  const draft={};
  const selection=m.selection;
  const projectState={...project,source:m.source};
  const draftEdit=()=>{
    const edits=config.edits(draft);
    const delta=edits.reduce((sum,e)=>sum+e.insert.length-e.to+e.from,0);
    return {edits,next:caret(Math.max(0,selection.head+delta))};
  };
  for(const {id,label,unit,automatic,...attrs} of config.spec){
    const format=v=>(automatic&&v===attrs.min?automatic:v)+unit;
    const row=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
    Object.assign(input,{type:'range',name:id,...attrs});
    out.textContent=format(attrs.value);
    row.append(t(...label),input,out);
    form.append(row);
    input.oninput=()=>{
      draft[id]=+input.value;
      out.textContent=format(+input.value);
      const alt=new Manuscript(projectState.source),op=draftEdit();
      alt.apply(op.edits,op.next);
      formulas.begin(alt.source,alt.change);
      const preview=engine.layout(alt.source,alt.doc);
      pages.paint({layout:preview,source:alt.source,selection:op.next,active:null,marks});
      cm.sync(alt.source,op.next,false);
    };
  }
  const actions=document.createElement('div');form.append(actions);
  for(const [value,label] of [['cancel',t('Cancel','取消')],['apply',t('Apply','应用')]]){
    const btn=document.createElement('button');btn.value=value;btn.textContent=label;actions.append(btn);
  }
  dialog.onclose=()=>{
    dialog.remove();
    if(dialog.returnValue==='apply')transact(draftEdit());
    else{cm.sync(m.source,selection);render();}
  };
  dialog.showModal();
}
function type(text){
  if(!text)return;
  const change=textChange(m,layout,text,pending);
  pending=[];goal=null;
  transact(change,'type');
}
// Shape preedit text in the same paragraph as committed text. The hidden
// textarea stays at its visual caret for the OS candidate window. The source
// and history are untouched until the composition has actually finished.
function paintComposition(){
  const {draft,from}=composition;
  formulas.begin(draft.source,draft.change);
  const preview=engine.layout(draft.source,draft.doc);
  pages.paint({layout:preview,source:draft.source,selection:draft.selection,
    preedit:{from,to:draft.selection.head},active:null,marks},true);
}
input.addEventListener('compositionstart',()=>{
  composing=true;
  linked.update();
});
input.addEventListener('compositionupdate',e=>{
  const operation=e.data&&textChange(m,layout,e.data,pending);
  if(!operation?.edits){
    composition=null;render();return;
  }
  const draft=new Manuscript(m.source);
  draft.apply(operation.edits,operation.next);
  composition={draft,from:operation.edits[0].from};
  paintComposition();
});
input.addEventListener('compositionend',e=>{
  composition=null;composing=false;input.value='';
  if(e.data){
    const change=textChange(m,layout,e.data,pending);
    goal=null;pending=[];
    if(change)transact(change);
    else{render();protectedText();}
  }else render();
  linked.update();
});
input.oninput=e=>{
  if(e.inputType==='insertFromComposition'){input.value='';return;}
  if(composing||e.isComposing)return;
  const value=input.value;input.value='';
  if(e.inputType==='insertText'){
    if(value==='#'||value==='$')return insertMath(false);
    if(value==='##'||value==='$$')return insertMath(true);
    if(value==='\\')return openCommands();
  }
  if(value)type(value);
};
input.onbeforeinput=e=>{
  if(composing||e.isComposing)return;
  const kind=e.inputType;
  if(kind==='deleteContentBackward'||kind==='deleteContentForward'){
    e.preventDefault();transact(remove(m,layout,kind==='deleteContentBackward'),'delete');
  }
  if(['insertParagraph','insertLineBreak'].includes(kind)){e.preventDefault();transact(split(m));}
};
input.addEventListener('blur',()=>{editPrefix=false;});
input.onkeydown=e=>{
  if(composing||e.isComposing||e.keyCode===229||e.defaultPrevented||formulas.paletteOpen)return;
  const mod=e.ctrlKey||e.metaKey,key=e.key;
  const [a,b]=bounds(m.selection);
  if(editPrefix&&!['Control','Meta','Alt','Shift'].includes(key)){
    editPrefix=false;
    if(e.code==='KeyE'){
      e.preventDefault();
      const match=layout.objects.find(c=>c.atom.type==='math'&&
        (a===b?(c.to===a||c.from===a):c.from===a&&c.to===b));
      if(match)return formulas.edit(match.atom,match.to===b);
      return;
    }
    if(e.code==='KeyC'&&e.shiftKey&&!mod){
      e.preventDefault();
      return insertMath(false,'cases');
    }
  }
  if(mod&&!e.altKey&&e.code==='KeyE'){
    e.preventDefault();editPrefix=true;return;
  }
  if(!mod&&!e.altKey&&(key==='#'||key==='$'||key==='\\')){
    e.preventDefault();
    if(key==='\\')return openCommands();
    return insertMath(false);
  }
  if(mod&&key.toLowerCase()==='f'){
    e.preventDefault();
    return insertMath(e.altKey?'numbered':!e.shiftKey);
  }
  if(mod&&key.toLowerCase()==='a'){
    e.preventDefault();select({anchor:m.doc.from,head:m.doc.to});return;
  }
  if(mod&&['b','i','u','8'].includes(key.toLowerCase())){
    e.preventDefault();action(({b:'bold',i:'italic',u:'underline',8:'marks'})[key.toLowerCase()]);return;
  }
  if(mod&&key.toLowerCase()==='m'){e.preventDefault();insertMath(e.shiftKey);return;}
  if(key==='Enter'){
    e.preventDefault();
    if(active?.type==='math')return formulas.edit(active);
    if(active?.type==='raw'){mode('source');return;}
    if(e.shiftKey&&a===b&&inside(m.doc,a).block?.type==='paragraph')transact(patch(a,inside(m.doc,a).part.emptyTo??b,'\\\\'));
    else transact(split(m));
    return;
  }
  if(key==='Tab'){
    const change=cellMove(m,e.shiftKey?-1:1);
    if(change){e.preventDefault();transact(change);}
    return;
  }
  if(key==='Backspace'||key==='Delete'){
    e.preventDefault();
    if(a===b){
      const adjacent=layout.objects.find(c=>(key==='Backspace'?c.to:c.from)===a);
      if(adjacent&&['image','math'].includes(adjacent.atom.type))
        return select({anchor:adjacent.from,head:adjacent.to});
    }
    if(active?.type==='image'||active?.type==='math')transact(textChange(m,layout,''));
    else{
      const op=remove(m,layout,key==='Backspace');
      if(op)transact(op,'delete');
    }
    return;
  }
  if(key.startsWith('Arrow')||key==='Home'||key==='End'){
    e.preventDefault();pending=[];
    const left=key==='ArrowLeft',right=key==='ArrowRight';
    const at=locate(layout,m.selection.head,affinity);
    if(!at)return;
    if(key==='ArrowUp'||key==='ArrowDown')goal??=at.x;
    else goal=null;
    let pos=navigate(m,layout,at,key,goal);
    if(!mod&&!e.shiftKey&&a===b&&key.startsWith('Arrow')){
      const adjacent=layout.objects.find(c=>c.atom.type==='math'&&
        (left?c.to===a:right?c.from===a:c.atom!==active&&c.atom.display&&pos!==a&&(c.from===pos||c.to===pos)));
      if(adjacent)return formulas.edit(adjacent.atom,left||key==='ArrowUp');
    }
    if(!e.shiftKey&&a!==b&&(left||right))pos=left?a:b;
    else if(mod&&(key==='Home'||key==='End'))pos=key==='Home'?layout.lines[0].stops[0].pos:layout.lines.at(-1).stops.at(-1).pos;
    else if(mod&&(left||right)){
      const cells=at.line.cells;
      const tail=left?cells.filter(c=>c.to<=at.pos).reverse():cells.filter(c=>c.from>=at.pos);
      let word=false;
      for(const c of tail){
        if(word&&!/[\p{L}\p{N}]/u.test(c.text))break;
        word=/[\p{L}\p{N}]/u.test(c.text);
        pos=left?c.from:c.to;
      }
    }
    affinity=key==='End'||left?-1:1;
    if(key==='ArrowDown'||key==='ArrowUp')affinity=key==='ArrowDown'?1:-1;
    select({anchor:e.shiftKey?m.selection.anchor:pos,head:pos});
  }
};
function copy(e){
  const [a,b]=bounds(m.selection);
  if(a===b)return;
  const chunks=[];
  let last;
  for(const line of layout.lines){
    for(const c of line.cells){
      if(c.from<a||c.to>b)continue;
      if(last&&last!==line.part)chunks.push('\n');
      last=line.part;chunks.push(c.atom?m.source.slice(c.from,c.to):c.text);
    }
  }
  e.preventDefault();
  e.clipboardData.setData('text/plain',chunks.join(''));
  if(e.type==='cut')transact(textChange(m,layout,''));
}
input.oncut=input.oncopy=copy;
input.onpaste=e=>{
  e.preventDefault();
  if(e.clipboardData.files.length){replacing=false;addPicture(e.clipboardData.files[0]);return;}
  type(e.clipboardData.getData('text/plain'));
};
document.addEventListener('keydown',e=>{
  if(!(e.metaKey||e.ctrlKey)||e.isComposing||formulas.paletteOpen||e.defaultPrevented)return;
  const key=e.key.toLowerCase();
  if(math&&e.shiftKey&&key==='s')return;
  if(key==='s'){e.preventDefault();save(e.shiftKey||project.assets.size>0);}
  if(key==='o'){e.preventDefault();action('open');}
  if((key==='z'||key==='y')&&(e.target===input||cm.view.contentDOM.contains(e.target))){
    e.preventDefault();e.stopPropagation();history(e.shiftKey||key==='y');
  }
},true);
function tracking(el,e,move,finish){
  el.setPointerCapture(e.pointerId);
  el.onpointermove=move;
  el.onlostpointercapture=()=>{
    el.onpointermove=null;el.onlostpointercapture=null;finish?.();
  };
}
// Opt-in inspection uses the same hit result as editing. It never changes
// selection or focus when the pointer moves.
const highlight=$('highlight'),details=$('details'),probe=$('range');
function clearProbe(){highlight.hidden=details.hidden=true;}
probe.onclick=()=>{
  clearProbe();
  probe.setAttribute('aria-pressed',String(probe.getAttribute('aria-pressed')!=='true'));
};
paper.addEventListener('scroll',clearProbe);
stack.addEventListener('pointerleave',clearProbe);
stack.addEventListener('pointermove',e=>{
  if(probe.getAttribute('aria-pressed')!=='true'||e.buttons||math)return clearProbe();
  const found=pick(e),c=found?.cell;
  if(!c)return clearProbe();
  const {x,y}=pages.point(e),r=pages.scale;
  if(y<found.line.y||y>=found.line.y+found.line.height)return clearProbe();
  Object.assign(highlight.style,{left:(e.clientX+(c.x-x)*r)+'px',top:(e.clientY+(c.y-y)*r)+'px',
    width:c.width*r+'px',height:c.height*r+'px'});
  const glyph=c.atom?.type??(c.gid?'GID '+c.gid:t('Font fallback','字体绘制'));
  const value=m.source.slice(c.from,Math.min(c.to,c.from+36)).replace(/[\r\n]+/g,' ');
  details.textContent='['+c.from+', '+c.to+')  '+JSON.stringify(value)+(c.to-c.from>36?'…':'')+
    '\n'+glyph+'   x '+c.x.toFixed(1)+'   '+t('baseline ','基线 ')+found.line.base.toFixed(1)+'   w '+c.width.toFixed(1);
  highlight.hidden=details.hidden=false;
  details.style.left=Math.max(8,Math.min(e.clientX+12,innerWidth-details.offsetWidth-8))+'px';
  details.style.top=(e.clientY+details.offsetHeight+26<innerHeight?e.clientY+20:e.clientY-details.offsetHeight-12)+'px';
});
function pick(e){
  const p=pages.point(e);
  return hit(layout,p.x,p.y);
}
stack.onpointerdown=e=>{
  if(e.button!==0||e.target.closest('button,math-field,textarea'))return;
  e.preventDefault();formulas.finish();
  pending=[];goal=null;math=false;
  const at=pick(e);
  if(!at)return;
  const atom=at.cell?.atom;
  if(atom&&!e.shiftKey){
    if(atom.type==='math')return formulas.edit(atom);
    select({anchor:atom.from,head:atom.to});
    if(atom.type==='raw'&&e.detail>=2)mode('source');
    return;
  }
  if(e.detail>=3&&at.line.part.runs){
    select({anchor:at.line.part.bodyFrom,head:at.line.part.bodyTo});return;
  }
  if(e.detail===2&&at.cell){
    const cells=at.line.cells;
    let i=cells.indexOf(at.cell),j=i;
    const word=c=>c&&/[\p{L}\p{N}]/u.test(c.text);
    if(word(at.cell)){while(word(cells[i-1]))i--;while(word(cells[j+1]))j++;}
    select({anchor:cells[i].from,head:cells[j].to});return;
  }
  const anchor=e.shiftKey?m.selection.anchor:at.pos;
  affinity=at.line.stops.at(-1).pos===at.pos?-1:1;
  select({anchor,head:at.pos},true,false);
  tracking(stack,e,event=>{
    const r=paper.getBoundingClientRect();
    if(event.clientY<r.top||event.clientY>r.bottom)paper.scrollTop+=event.clientY<r.top?-16:16;
    const p=pick(event);if(!p)return;
    affinity=p.line.stops.at(-1).pos===p.pos?-1:1;
    select({anchor,head:p.pos},false,false);
  },()=>cm.sync(m.source,m.selection));
};
$('grip').onpointerdown=e=>{
  e.preventDefault();e.stopPropagation();
  const block=locate(layout,m.selection.head,affinity)?.line.block;
  const index=m.doc.blocks.indexOf(block);
  let dest=index;
  const drop=$('drop');
  tracking(e.currentTarget,e,event=>{
    const {y}=pages.point(event);
    dest=layout.frames.findIndex(f=>y<(f.y+f.bottom)/2);
    if(dest<0)dest=layout.frames.length;
    if(dest>index)dest--;
    const frame=layout.frames[dest];
    drop.style.cssText='display:block;left:'+frame.x+'px;width:'+frame.width+'px;top:'+(dest<=index?frame.y-6:frame.bottom)+'px';
  },()=>{
    drop.style.display='none';
    const edits=moveBlock(m.source,m.doc.blocks,index,dest);
    if(edits){
      const change=edits.reduce((d,e)=>e.from<m.doc.blocks[dest].from?d+e.insert.length-e.to+e.from:d,0);
      const start=m.doc.blocks[dest].from;
      const prefix=edits.find(e=>e.from===start).insert.match(/^\s*/)[0].length;
      const pos=start+change+prefix+(block.bodyFrom??block.from)-block.from;
      transact({edits,next:caret(pos)});
    }else if(index!==dest)protectedText();
  });
};
$('handle').onpointerdown=e=>{
  e.preventDefault();e.stopPropagation();
  const start=pages.point(e),obj=layout.objects.find(c=>c.atom===active);
  if(!obj)return;
  const saved=m.source;
  const from=active.from;
  let last;
  tracking(e.currentTarget,e,event=>{
    const ratio=Math.max(.12,Math.min(1,(obj.width+2*(pages.point(event).x-start.x))/layout.width));
    const op=resizeImage({source:saved},obj.atom,ratio);
    const edit=op.edits[0];
    const preview=saved.slice(0,edit.from)+edit.insert+saved.slice(edit.to);
    last=op;
    const alt=new Manuscript(preview);
    formulas.begin(preview);layout=engine.layout(preview,alt.doc);
    active=layout.objects.find(c=>c.from===from)?.atom;
    pages.paint({layout,source:preview,selection:caret(from),active,affinity,marks});
    cm.sync(preview,caret(from),false);
  },()=>{
    if(last&&m.source===saved)transact(last);
    else{cm.sync(m.source,m.selection);render();}
    const node=layout.objects.find(c=>c.from===from)?.atom;
    if(node)select({anchor:node.from,head:node.to});
  });
};
const divide=percent=>document.documentElement.style.setProperty('--side',Math.max(24,Math.min(68,percent))+'%');
$('divider').onpointerdown=e=>{e.preventDefault();tracking(e.currentTarget,e,event=>divide(100*(1-event.clientX/innerWidth)));};
$('divider').onkeydown=e=>{
  if(['ArrowLeft','ArrowRight'].includes(e.key))
    divide(100*document.querySelector('aside').clientWidth/innerWidth+(e.key==='ArrowLeft'?2:-2));
};
document.ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();};
document.ondrop=e=>{
  const files=[...e.dataTransfer.files];
  if(!files.length)return;
  e.preventDefault();
  if(files.length===1&&files[0].type.startsWith('image/')){
    const at=pick(e);if(at)select(caret(at.pos));
    replacing=false;addPicture(files[0]);
  }else open(files);
};
input.onfocus=()=>requestAnimationFrame(()=>paint());
input.onblur=()=>requestAnimationFrame(()=>paint());
// Keep the sink focused by pointerdown. A subsequent native mousedown
// would focus the canvas stack and swallow the first formula keystroke.
$('math').addEventListener('mousedown',event=>event.preventDefault());
$('math').addEventListener('focusout',()=>queueMicrotask(()=>{
  if(math&&!$('math').contains(document.activeElement)){math=false;active=null;paint();}
}));
refresh=controls(action,t);
new ResizeObserver(()=>{if(m)paint();}).observe(paper);
// Canvas measurements persist across edits. Resolve bundled faces before
// measuring so the first keystroke cannot swap the font under a caret.
const ready=Promise.all([...document.fonts].filter(face=>
  /^(FandolSong|Lineae |Latin Modern Roman |KaTeX_)/.test(face.family.replaceAll('"',''))
).map(face=>face.load())).catch(()=>{
  message(t('A preview font could not be loaded.','预览字体加载失败。'));
});
Promise.all([sample(),ready]).then(([data])=>{
  load(data);
  if(innerWidth<720)mode('paper');
  if(new URLSearchParams(location.search).has('inspect')){
    window.folio={get layout(){return layout;},get model(){return m;},get scale(){return pages.scale;},
      open:load,select,action,cm:cm.view};
  }
});
