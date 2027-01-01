import {inlineCode} from './code-body.mjs';
import {bounds,caret,inside} from './model.mjs';
import {canCropPicture,canUngroupImage,selectedImageGroup} from './image-edit.mjs';
import {fittedWidths,distributeFittedColumns} from './table-columns.mjs';
import {tableTools} from './table-tools.mjs';
import {cellSelection,columnSelection} from './table-paste.mjs';
import {captionField} from './ribbon-edits.mjs';
import {columnFrame,resizeGrid,resizeTarget} from './table-resize.mjs';

export function installContext({stack,paper,pages,pick,select,read,action,t,copy,paste,erase,formulas,message,focusPaper}){
  const menu=document.createElement('div');
  menu.id='folio-context';menu.popover='auto';menu.setAttribute('role','menu');
  const handles=document.createElement('div');
  handles.id='table-tools';handles.hidden=true;
  document.body.append(menu,handles);
  const grips=document.createElement('div');
  handles.append(grips);
  let target,timeout,drag;
  const hide=()=>{
    clearTimeout(timeout);timeout=null;drag?.abort();drag=null;
    grips.replaceChildren();handles.hidden=true;target=null;
  };
  function resizeHandles(grid,r,s){
    grips.replaceChildren();
    if(!grid)return;
    const {m,layout}=read(),top=r.y+s*pages.displayY(grid.top),bottom=r.y+s*pages.displayY(grid.bottom);
    function handle(x,column){
      const grip=document.createElement('span'),edge=r.x+s*x,corner=column==null;
      grip.dataset.resize=corner?'table':'column';
      grip.style.cssText='position:fixed;z-index:7;touch-action:none;'+(corner?
        'cursor:nwse-resize;border:1px solid var(--focus);background:var(--wash);width:9px;height:9px;':
        'cursor:col-resize;width:6px;');
      grip.style.left=edge-(corner?2:3)+'px';grip.style.top=(corner?bottom-2:top)+'px';
      if(!corner)grip.style.height=bottom-top+'px';
      grips.append(grip);
      grip.onpointerdown=e=>{
        const state=read();
        if(e.button||drag||state.composing||state.math||state.m!==m||state.layout!==layout)return;
        e.preventDefault();
        clearTimeout(timeout);timeout=null;
        const {revision,selection}=m;
        const guide=document.createElement('span');
        guide.style.cssText='position:fixed;pointer-events:none;z-index:8;border-right:1px solid var(--focus)';
        guide.style.top=top+'px';guide.style.height=bottom-top+'px';guide.style.left=edge+'px';
        if(corner){
          guide.style.left=r.x+s*grid.left+'px';guide.style.width=s*(grid.right-grid.left)+'px';
          guide.style.border='1px solid var(--focus)';
        }
        grips.append(guide);
        grip.setPointerCapture(e.pointerId);
        const {signal}=drag=new AbortController();
        const preview=ev=>resizeTarget(grid,column,(ev.clientX-e.clientX)/s,(ev.clientY-e.clientY)/s);
        grip.addEventListener('pointermove',ev=>{
          if(ev.pointerId!==e.pointerId)return;
          const {dx,dy}=preview(ev);
          if(corner){
            guide.style.width=s*(grid.right-grid.left+dx)+'px';guide.style.height=bottom-top+s*dy+'px';
          }else guide.style.left=edge+s*dx+'px';
        },{signal});
        grip.addEventListener('pointerup',ev=>{
          if(ev.pointerId!==e.pointerId)return;
          const {dx,dy}=preview(ev),state=read();
          hide();
          if(m!==state.m||m.revision!==revision||m.selection!==selection||state.layout!==layout||
            s!==pages.scale||state.composing||state.math||Math.abs(dx)<1&&Math.abs(dy)<1)return;
          action('tableTool',{field:'resize',value:{table:grid.t,column,dx,dy}});
          focusPaper();
        },{signal});
        grip.addEventListener('lostpointercapture',hide,{signal});
        window.addEventListener('blur',hide,{signal});
        window.addEventListener('keydown',ev=>{
          if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();hide();}
        },{capture:true,signal});
      };
    }
    grid.edges.forEach(handle);handle(grid.right,null);
  }
  function handle(key,label,run){
    const button=document.createElement('button');
    button.dataset.action=key;button.textContent=label;
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      if(target&&target.layout===read().layout)run(target);
      hide();
    };
    handles.append(button);
    return button;
  }
  const add=key=>({part})=>{select(caret(part.bodyFrom),true,false);action(key);};
  const row=handle('row','+',add('row'));
  const col=handle('column','+',add('column'));
  const whole=handle('selectTable','⠿',({block})=>select({anchor:block.from,head:block.to}));
  function pin(button,x,y,label){
    button.title=label;button.setAttribute('aria-label',label);
    button.style.left=Math.round(x-10)+'px';button.style.top=Math.round(y-10)+'px';
  }
  function delay(){if(!drag&&!handles.hidden&&!timeout)timeout=setTimeout(hide,160);}
  handles.onpointerenter=()=>{clearTimeout(timeout);timeout=null;};
  handles.onpointerleave=delay;
  stack.addEventListener('pointerleave',delay);
  paper.addEventListener('scroll',hide,{passive:true});
  window.addEventListener('resize',hide);
  stack.addEventListener('pointermove',e=>{
    if(e.buttons||menu.matches(':popover-open'))return;
    const {layout,composing}=read();
    if(!layout||composing)return;
    if(!layout.areas.length)return hide();
    const {x,y}=pages.point(e);
    const area=layout.areas.find(a=>{
      if(y<a.y||y>a.y+a.height)return false;
      const frame=columnFrame(a,layout);
      return x>=frame.x&&x<=frame.x+frame.width;
    });
    if(!area)return delay();
    clearTimeout(timeout);timeout=null;
    if(target?.area===area&&target.layout===layout)return;
    const {part}=area;
    const block=area.block??layout.lines.find(l=>l.part===part)?.block;
    if(block?.type!=='table')return hide();
    const rebuild=target?.block!==block||target.layout!==layout;
    target={area,part,block,layout};
    const cells=new Set(block.rows.flat());
    const areas=layout.areas.filter(a=>cells.has(a.part));
    const r=stack.getBoundingClientRect(),s=pages.scale;
    if(rebuild)resizeHandles(resizeGrid(read().m,layout,block),r,s);
    const left=r.x+s*Math.min(...areas.map(a=>columnFrame(a,layout).x)),top=r.y+s*pages.displayY(Math.min(...areas.map(a=>a.y)));
    pin(whole,left-12,top-12,t('Select table','选中表格'));
    pin(row,left-12,r.y+s*pages.displayY(area.y+area.height),t('Insert row below','下方插入行'));
    row.hidden=!!block.fixedGrid&&!block.regularSpans;
    col.hidden=block.fixedGrid||block.hasCline;
    const frame=columnFrame(area,layout);
    pin(col,r.x+s*(frame.x+frame.width),top-12,t('Insert column right','右侧插入列'));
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
    const pictures=atom?.type==='image'&&selectedImageGroup(m,atom);
    if(!onField&&!pictures){
      if(atom)select({anchor:atom.from,head:atom.to},true,false);
      else if(a===b||at.pos<a||at.pos>b||m.selection.grid&&!m.selection.grid.starts.has(at.line?.part?.bodyFrom))
        select(caret(at.pos),true,false);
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
      item('toggleDisplayStyle','Toggle display style','切换独立公式样式',()=>edit('toggleDisplayStyle'));
      formulas.matrixMenu(item,onField?null:formula);
      item('selectMath','Select formula','选中公式',()=>{
        const from=formulas.finish()?.from??formula.from;
        const node=read().layout.objects.find(c=>c.from===from&&c.atom.type==='math');
        if(node)select({anchor:node.from,head:node.to});
      });
      item('deleteMath','Delete formula','删除公式',()=>{
        const from=formulas.finish()?.from??formula.from;
        const node=read().layout.objects.find(c=>c.from===from&&c.atom.type==='math');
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
      if(pictures){
        item('imageGroup','Combine as subfigure','组合为子图',undefined,!pictures.canCombine);
      }else if(atom?.type==='image'){
        item('replace','Replace image','替换图片');
        if(atom.groupFrom!=null)item('imageUngroup','Ungroup','解除组合',undefined,!canUngroupImage(m,atom));
        else{
          if(canCropPicture(at.cell))item('imageCrop','Crop image','裁剪图片');
          item('remove','Delete image','删除图片');
        }
      }else if(atom?.type==='raw'){
        if(inlineCode(m,atom))item('codeBlock','Edit code','编辑代码');
        item('source','Edit source','编辑源码');
      }else{
        item('bold','Bold','加粗');
        item('italic','Italic','斜体');
        item('clear','Clear formatting','清除格式');
        if(block?.type==='list'){
          separator();
          item('indent','Indent item','增加列表缩进');item('outdent','Outdent item','减少列表缩进');
        }else if(block?.type==='table'&&part!==block.caption){
          separator();
          const cells=block.rows.find(row=>row.includes(part));
          const spec=block.columnRanges?.[cells?.indexOf(part)];
          const current=spec&&m.source.slice(spec.from,spec.to);
          const groupSelect=document.createElement('div');
          groupSelect.setAttribute('role','group');
          groupSelect.setAttribute('aria-label',t('Select','选择'));
          menu.append(groupSelect);
          const row=cells&&(cells.length===1?{anchor:part.bodyFrom,head:part.bodyTo}:
            cellSelection(m,state.layout,cells[0].bodyFrom,cells.at(-1).bodyTo));
          const column=cells&&columnSelection(m,state.layout,part);
          item('selectRow','Select row','选中行',()=>select(row),!row,groupSelect);
          item('selectColumn','Select column','选中列',()=>select(column),!column,groupSelect);
          item('selectTable','Select table','选中表格',()=>select({anchor:block.from,head:block.to}),false,groupSelect);
          const tools=tableTools(m);
          if(!m.selection.grid&&tools?.captionEnabled!=null)
            item('tableCaption',tools.captionEnabled?'Edit caption…':'Add caption…',tools.captionEnabled?'编辑题注…':'添加题注…');
          if(!m.selection.grid&&block.caption&&captionField(m,block,'tableLabel'))
            item('tableLabel','Table label…','表格标签…');
          const tableTool=field=>()=>{focusPaper();action('tableTool',{field});};
          if(tools?.merge)item('merge','Merge cells','合并单元格',tableTool('merge'));
          if(tools?.split)item('split','Split cell','拆分单元格',tableTool('split'));
          if(cells&&(!block.fixedGrid||block.regularSpans)){
            item('rowAbove','Insert row above','上方插入行');item('row','Insert row below','下方插入行');
            item('removeRow','Delete row','删除行',undefined,block.rows.length<2);
          }
          if(!block.fixedGrid&&cells){
            if(distributeFittedColumns(block))
              item('distribute','Distribute columns','平均分布各列',tableTool('distribute'));
            if(['l','c','r'].includes(current)||fittedWidths(block)){
              const group=document.createElement('div');
              group.setAttribute('role','group');
              group.setAttribute('aria-label',t('Column alignment','列对齐'));
              menu.append(group);
              for(const [key,en,zh] of [['leftCell','Left','左对齐'],['centerCell','Center','居中'],['rightCell','Right','右对齐']])
                item(key,en,zh,undefined,!m.selection.grid&&key[0]===block.align[cells.indexOf(part)],group);
            }
            item('columnLeft','Insert column left','左侧插入列',undefined,block.hasCline);
            item('column','Insert column right','右侧插入列',undefined,block.hasCline);
            item('hline','Toggle rule below','切换下边线');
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
  return {refresh(layout){if(target?.layout!==layout)hide();}};
}
