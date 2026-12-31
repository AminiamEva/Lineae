import {cropInsets} from './xe-picture.mjs';
import {installXeResize,xeGrids} from './xe-table-resize.mjs';
import {objectState,objectEdit} from './object-tools.mjs';
import {proseContext,rawContext} from './prose-context.mjs';
import {bounds,caret,inside} from './model.mjs';

export function installContext({stack,paper,pages,pick,select,read,transact,action,t,copy,paste,erase,editRaw,formulas,message,focusPaper}){
  const menu=document.createElement('div');
  menu.id='folio-context';menu.popover='auto';menu.setAttribute('role','menu');
  const handles=document.createElement('div');
  handles.id='table-tools';handles.hidden=true;
  document.body.append(menu,handles);
  const resize=installXeResize({handles,pages,t,read,transact});
  let target,timeout,published,grids;
  const hide=()=>{clearTimeout(timeout);timeout=null;resize.clear();handles.hidden=true;target=null;};
  function handle(key,label,run){
    const button=document.createElement('button');
    button.dataset.action=key;button.textContent=label;
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      const {layout,m,composing}=read();
      if(target&&target.layout===layout&&!composing&&(!m.xe||m.revision===layout.revision))run(target);
      hide();
    };
    handles.append(button);
    return button;
  }
  const add=key=>({part})=>{select(caret(part.bodyFrom),true,false);action(key);};
  const row=handle('row','+',add('row'));
  const col=handle('column','+',add('column'));
  const above=handle('rowAbove','+',add('rowAbove'));
  const before=handle('columnLeft','+',add('columnLeft'));
  const whole=handle('selectTable','⠿',({block})=>select({anchor:block.from,head:block.to}));
  function pin(button,x,y,label){
    button.title=label;button.setAttribute('aria-label',label);
    button.style.left=Math.round(x-10)+'px';button.style.top=Math.round(y-10)+'px';
  }
  function delay(){if(!resize.dragging&&!handles.hidden&&!timeout)timeout=setTimeout(hide,160);}
  handles.onpointerenter=()=>{clearTimeout(timeout);timeout=null;};
  handles.onpointerleave=delay;
  stack.addEventListener('pointerleave',delay);
  paper.addEventListener('scroll',hide,{passive:true});
  window.addEventListener('resize',hide);
  stack.addEventListener('pointermove',e=>{
    if(e.buttons||menu.matches(':popover-open'))return;
    const {m,layout,composing}=read();
    if(!layout||composing||m.xe&&(layout.inputOnly||layout.revision!==m.revision))return hide();
    if(!layout.areas.length)return hide();
    const {x,y}=pages.point(e);
    if(layout!==published){published=layout;grids=xeGrids(m,layout);}
    const grid=grids.find(g=>g.left<=x&&x<=g.right&&g.top<=y&&y<=g.bottom);
    const area=(grid?.areas??layout.areas).find(a=>x>=a.x&&x<=a.x+a.width&&y>=a.y&&y<=a.y+a.height);
    if(!area)return delay();
    clearTimeout(timeout);timeout=null;
    if(!handles.hidden&&target?.area===area&&target.layout===layout&&target.scale===pages.scale)return;
    const {part}=area;
    const block=area.block??layout.lines.find(l=>l.part===part)?.block;
    if(block?.type!=='table')return hide();
    target={area,part,block,layout,scale:pages.scale};
    const cells=!grid&&new Set(block.rows.flat());
    const areas=grid?.areas??layout.areas.filter(a=>cells.has(a.part));
    const r=stack.getBoundingClientRect(),s=pages.scale;
    const left=r.x+s*Math.min(...areas.map(a=>a.x)),top=r.y+s*Math.min(...areas.map(a=>a.y));
    resize.show(grid,r,s);
    above.hidden=!grid||!block.rows[0].includes(part);
    before.hidden=!grid||!block.rows.some(cells=>cells[0]===part);
    if(!above.hidden)pin(above,left-28,top,t('Insert row above','上方插入行'));
    if(!before.hidden)pin(before,left,top-28,t('Insert column left','左侧插入列'));
    pin(whole,left-(grid?28:12),top-(grid?28:12),t('Select table','选中表格'));
    pin(row,left-12,r.y+s*(area.y+area.height),t('Insert row below','下方插入行'));
    row.hidden=!!block.fixedGrid;
    col.hidden=block.fixedGrid||block.hasCline;
    pin(col,r.x+s*(area.x+area.width),top-12,t('Insert column right','右侧插入列'));
    handles.hidden=false;
  });
  menu.addEventListener('keydown',e=>{
    const options=[...menu.querySelectorAll('button:not(:disabled)')];
    const index=options.indexOf(document.activeElement);
    if(e.key==='Escape'){
      e.preventDefault();menu.hidePopover();focusPaper();return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const pos=e.key==='Home'?0:e.key==='End'?options.length-1:index+(e.key==='ArrowDown'?1:-1);
    options[(pos+options.length)%options.length]?.focus();
  });
  stack.addEventListener('contextmenu',e=>{
    const state=read();
    if(state.composing)return;
    e.preventDefault();hide();
    const field=e.target.closest('math-field');
    const at=pick(e);
    const formula=field?state.layout.objects.find(c=>c.from===Number(field.dataset.from))?.atom:
      at?.cell?.atom?.type==='math'?at.cell.atom:null;
    if(!at&&!formula)return;
    const {m}=state;
    const [a,b]=bounds(m.selection);
    const onField=state.math&&formula&&state.active===formula;
    const atom=formula??at?.cell?.atom;
    const grouped=atom?.type==='image'&&a<=atom.from&&b>=atom.to&&(a!==atom.from||b!==atom.to)&&
      objectEdit(m,state.layout,null,'groupPictures');
    if(!onField&&!grouped){
      if(atom)select({anchor:atom.from,head:atom.to},true,false);
      else if(a===b||at.pos<a||at.pos>b)select(caret(at.pos),true,false);
    }
    const [from,to]=bounds(m.selection);
    const {block,part}=inside(m.doc,at?.pos??from);
    const revision=m.revision;
    menu.replaceChildren();
    function item(key,en,zh,run=()=>action(key),disabled=false,parent=menu){
      const button=document.createElement('button');
      button.type='button';button.dataset.action=key;button.disabled=disabled;
      button.setAttribute('role','menuitem');button.textContent=t(en,zh);
      button.onmousedown=e=>e.preventDefault();
      button.onclick=async()=>{
        menu.hidePopover();
        if(read().m!==m||m.revision!==revision)return;
        try{await run();}catch(error){message(error.message);}
      };
      parent.append(button);
    }
    const separator=()=>menu.append(document.createElement('hr'));
    if(formula){
      const edit=command=>{
        if(!onField)formulas.edit(formula);
        if(command)formulas.run(command);
      };
      item('editMath','Edit formula','编辑公式',()=>edit());
      item('fraction','Fraction','分数',()=>edit('frac'));
      item('root','Square root','根式',()=>edit('sqrt'));
      if(m.xe)item('display-style','Toggle display style','切换公式显示样式',()=>edit('toggleDisplayStyle'));
      if(!formulas.matrixMenu?.(formula,{item,message})&&onField&&formulas.inArray){
        item('addRow','Add matrix row','添加矩阵行');
        item('addColumn','Add matrix column','添加矩阵列');
      }
      item('selectMath','Select formula','选中公式',()=>{
        formulas.finish();
        const node=read().layout.objects.find(c=>c.from===formula.from&&c.atom.type==='math');
        if(node)select({anchor:node.from,head:node.to});
      });
      item('deleteMath','Delete formula','删除公式',()=>{
        formulas.finish();
        const node=read().layout.objects.find(c=>c.from===formula.from&&c.atom.type==='math');
        if(node){select({anchor:node.from,head:node.to});erase(false);}
      });
      separator();
    }
    if(!onField){
      item('cut','Cut','剪切',()=>copy(true),from===to);
      item('copy','Copy','复制',()=>copy(false),from===to);
      item('paste','Paste','粘贴',paste);
      item('selectAll','Select all','全选',()=>select({anchor:m.doc.from,head:m.doc.to}));
      separator();
    }
    item('undo','Undo','撤销',undefined,!state.math&&!m.undo.length);
    item('redo','Redo','重做',undefined,!state.math&&!m.redo.length);
    if(!formula){
      separator();
      if(grouped)item('groupPictures','Group pictures','组合图片');
      else if(atom?.type==='image'){
        if(objectEdit(m,state.layout,atom,'groupPictures')){
          if(atom.subfigure)item('groupPictures','Ungroup pictures','解除组合');
          else item('groupPictures','Group with next picture','与下一张图片组合');
        }
        if(objectState(m,state.layout,atom).canImageSettings){
          item('imageSettings','Picture…','图片设置…');
          if(cropInsets(m.source,at?.cell))item('cropImage','Crop','裁剪');
        }
        item('replace','Replace image','替换图片');
        item('remove','Delete image','删除图片');
      }else if(atom?.type==='raw'){
        if(m.xe)rawContext(m,atom,item,editRaw);
        item('source','Edit source','编辑源码');
      }else{
        item('bold','Bold','加粗');
        item('italic','Italic','斜体');
        item('clear','Clear formatting','清除格式');
        if(m.xe)proseContext({m,layout:state.layout,block,part,item,separator,menu,t,action,transact});
        if(block?.type==='list'){
          if(!m.xe){
            separator();
            item('indent','Indent item','增加列表缩进');item('outdent','Outdent item','减少列表缩进');
          }
        }else if(block?.type==='table'&&part!==block.caption){
          separator();
          const cells=block.rows.find(row=>row.includes(part));
          const spec=block.columnRanges?.[cells?.indexOf(part)];
          const current=spec&&m.source.slice(spec.from,spec.to);
          const groupSelect=document.createElement('div');
          groupSelect.setAttribute('role','group');
          groupSelect.setAttribute('aria-label',t('Select','选择'));
          menu.append(groupSelect);
          const mapped=new Set(state.layout.lines.map(l=>l.part));
          item('selectRow','Select row','选中行',()=>select({anchor:cells[0].bodyFrom,head:cells.at(-1).bodyTo}),
            block.fixedGrid||!cells?.every(c=>mapped.has(c)),groupSelect);
          item('selectTable','Select table','选中表格',()=>select({anchor:block.from,head:block.to}),false,groupSelect);
          const tools=objectState(m,state.layout);
          if(tools.canMergeCells)item('mergeCells','Merge cells','合并单元格');
          if(tools.canSplitCell)item('splitCell','Split cell','拆分单元格');
          if(tools.canDistribute)item('distribute','Distribute columns','平均分布各列');
          if(tools.canFitTable)item('fitTable',tools.fitted?'Natural width':'Fit page width',tools.fitted?'恢复自然列宽':'适应页宽');
          if((!block.fixedGrid||block.family==='tblr')&&cells){
            if(['l','c','r'].includes(current)||m.xe&&/[pmb]\{/.test(current)){
              const group=document.createElement('div');
              group.setAttribute('role','group');
              group.setAttribute('aria-label',t('Column alignment','列对齐'));
              menu.append(group);
              for(const [key,en,zh] of [['leftCell','Left','左对齐'],['centerCell','Center','居中'],['rightCell','Right','右对齐']])
                item(key,en,zh,undefined,key[0]===block.align[cells.indexOf(part)],group);
            }
            if(!block.fixedGrid)item('rowAbove','Insert row above','上方插入行');
            item('row','Insert row below','下方插入行');
            if(!block.fixedGrid)item('columnLeft','Insert column left','左侧插入列',undefined,block.hasCline);
            item('column','Insert column right','右侧插入列',undefined,block.hasCline);
            if(!block.fixedGrid)item('hline','Toggle rule below','切换下边线');
            item('removeRow','Delete row','删除行',undefined,block.rows.length<2);
            item('removeColumn','Delete column','删除列',undefined,block.hasCline||block.rows[0].length<2);
          }
          item('deleteTable','Delete table','删除表格');
        }else{
          item('link','Link…','链接…');
          item('furniture','Header & Footer…','页眉和页脚…');
        }
      }
    }
    if(!menu.matches(':popover-open'))menu.showPopover();
    menu.style.left=Math.max(5,Math.min(e.clientX,innerWidth-menu.offsetWidth-6))+'px';
    menu.style.top=Math.max(5,Math.min(e.clientY,innerHeight-menu.offsetHeight-6))+'px';
  },true);
  return {refresh(layout){if(published!==layout){published=grids=null;hide();}}};
}
