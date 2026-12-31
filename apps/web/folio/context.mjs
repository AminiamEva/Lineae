import {distributeGridColumns} from '../latex/table-styles.mjs';
import {bounds,caret,inside,cellSpanEdit} from './model.mjs';

export function installContext({stack,paper,pages,pick,resizeColumn,select,read,action,t,copy,paste,erase,formulas,message,focusPaper}){
  const menu=document.createElement('div');
  menu.id='folio-context';menu.popover='auto';menu.setAttribute('role','menu');
  const handles=document.createElement('div');
  handles.id='table-tools';handles.hidden=true;
  document.body.append(menu,handles);
  let target,timeout;
  const hide=()=>{clearTimeout(timeout);handles.hidden=true;target=null;};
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
  const resize=handle('resizeColumn','↔',()=>{});
  resize.onpointerdown=e=>{
    if(!target?.spec||target.layout!==read().layout||e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    resizeColumn(e,target.spec,target.top,target.bottom);
  };
  const whole=handle('selectTable','⠿',({block})=>select({anchor:block.from,head:block.to}));
  function pin(button,x,y,label){
    button.title=label;button.setAttribute('aria-label',label);
    button.style.left=Math.round(x-10)+'px';button.style.top=Math.round(y-10)+'px';
  }
  function delay(){if(!handles.hidden&&!timeout)timeout=setTimeout(hide,160);}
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
    const area=layout.areas.find(a=>x>=a.x&&x<=a.x+a.width&&y>=a.y&&y<=a.y+a.height);
    if(!area)return delay();
    clearTimeout(timeout);timeout=null;
    if(target?.area===area&&target.layout===layout)return;
    const {part}=area;
    const block=area.block??layout.lines.find(l=>l.part===part)?.block;
    if(block?.type!=='table')return hide();
    target={area,part,block,layout};
    const cells=new Set(block.rows.flat());
    const areas=layout.areas.filter(a=>cells.has(a.part));
    const r=stack.getBoundingClientRect(),s=pages.scale;
    const left=r.x+s*Math.min(...areas.map(a=>a.x)),top=r.y+s*Math.min(...areas.map(a=>a.y));
    pin(whole,left-12,top-12,t('Select table','选中表格'));
    pin(row,left-12,r.y+s*(area.y+area.height),t('Insert row below','下方插入行'));
    pin(col,r.x+s*(area.x+area.width),top-12,t('Insert column right','右侧插入列'));
    resize.hidden=true;
    const column=block.rows.find(cells=>cells.includes(part))?.indexOf(part);
    const range=block.columnRanges?.[column];
    if(range){
      const raw=read().m.source.slice(range.from,range.to);
      const spec=/^p\s*\{\s*(\d*\.?\d+)\s*(cm|mm|pt|in|px)\s*\}$/.exec(raw);
      if(spec){
        const from=range.from+raw.indexOf(spec[1]);
        const css={cm:96/2.54,mm:96/25.4,pt:96/72.27,in:96,px:1};
        const view=layout.views?.[(area.page??1)-1];
        target.spec={from,to:from+spec[1].length,value:Number(spec[1]),
          factor:css[spec[2]]*(view?.scale??1),at:part.bodyFrom};
        target.top=top;target.bottom=r.y+s*Math.max(...areas.map(a=>a.y+a.height));
        const columnParts=new Set(block.rows.map(row=>row[column]));
        const right=Math.max(...areas.filter(a=>columnParts.has(a.part)).map(a=>a.x+a.width));
        pin(resize,r.x+s*right,top-36,t('Resize fixed column','调整固定列宽'));
        resize.hidden=false;
      }
    }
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
    if(!onField){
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
      if(onField&&formulas.inArray){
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
      if(atom?.type==='image'){
        item('replace','Replace image','替换图片');
        item('remove','Delete image','删除图片');
      }else if(atom?.type==='raw'){
        item('source','Edit source','编辑源码');
      }else{
        item('bold','Bold','加粗');
        item('italic','Italic','斜体');
        item('clear','Clear formatting','清除格式');
        if(block?.type==='list'){
          separator();
          item('indent','Indent item','增加列表缩进');item('outdent','Outdent item','减少列表缩进');
        }else if(block?.type==='table'&&part!==block.caption&&block.spanned){
          separator();
          if(cellSpanEdit(m.source,block,part,'splitCell'))item('splitCell','Split cell','拆分单元格');
          item('deleteTable','Delete table','删除表格');
        }else if(block?.type==='table'&&part!==block.caption){
          separator();
          const cells=block.rows.find(row=>row.includes(part));
          const column=cells?.indexOf(part),spec=block.columnRanges?.[column];
          const current=spec&&m.source.slice(spec.from,spec.to),align=block.align?.[column];
          if(block.repeated||spec&&['l','c','r'].includes(align)&&(['l','c','r'].includes(current)||/^p\{[^{}]+\}$/.test(current))){
            const group=document.createElement('div');
            group.setAttribute('role','group');
            group.setAttribute('aria-label',t('Column alignment','列对齐'));
            menu.append(group);
            for(const [key,en,zh] of [['leftCell','Left','左对齐'],['centerCell','Center','居中'],['rightCell','Right','右对齐']])
              item(key,en,zh,undefined,key[0]===align,group);
          }
          if(cellSpanEdit(m.source,block,part,'mergeRight'))item('mergeRight','Merge with right cell','与右侧单元格合并');
          item('rowAbove','Insert row above','上方插入行');item('row','Insert row below','下方插入行');
          item('columnLeft','Insert column left','左侧插入列');item('column','Insert column right','右侧插入列');
          if(distributeGridColumns(block.columns))item('distributeColumns','Distribute columns evenly','平均分布各列');
          item('hline','Toggle rule below','切换下边线');
          item('removeRow','Delete row','删除行',undefined,block.rows.length<2);
          item('removeColumn','Delete column','删除列',undefined,block.rows[0].length<2);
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
