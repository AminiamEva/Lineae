import {closeHistory} from '@tiptap/pm/history';
import {measurePage} from './caret-motion.js';
import {isResizableGrid} from './table-utils.js';
import {gridColumns,gridTextWidth,minGridTextWidth} from '../../latex/table-styles.mjs';
import {layoutScale} from '../typesetting/layout-geometry.js';
import {t} from '../ui/i18n.mjs';

const pxPerPt=96/72.27;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const px=value=>value+'px';

// Keep one history step per gesture. During the drag only a guide changes;
// the document owns the final p-column preamble and arraystretch.
export function installTableResize(editor){
  const root=editor.view.dom,page=root.closest('.document-page');
  const layer=document.createElement('div');
  layer.className='table-resize-controls';
  page.append(layer);
  let active=null,drag=null;
  const hide=()=>{
    if(drag)return;
    active=null;
    layer.replaceChildren();
  };
  function show(table){
    if(table===active?.table)return;
    hide();
    if(!table||!editor.isEditable||!root.contains(table))return;
    const cell=table.rows[0]?.cells[0];
    if(!cell)return;
    const $pos=editor.state.doc.resolve(editor.view.posAtDOM(cell,0));
    const depth=$pos.depth-2;
    if(depth<1||$pos.node(depth).type.name!=='table')return;
    const node=$pos.node(depth),attrs=node.attrs;
    if(!isResizableGrid(attrs))return;
    const scale=layoutScale(page);
    const rect=table.getBoundingClientRect(),sheet=page.getBoundingClientRect();
    // WebKit exposes zero geometry for <col>. Measure a complete row.
    const count=table.querySelectorAll(':scope > colgroup > col').length;
    const row=table.rows[0]?.cells.length===count?table.rows[0]:Array.from(table.rows).find(row=>row.cells.length===count);
    if(!row)return;
    const widths=Array.from(row.cells,cell=>cell.getBoundingClientRect().width/scale);
    if(!widths.length||widths.some(w=>w<=0))return;
    const width=rect.width/scale,height=rect.height/scale;
    const factor=measurePage(page).zoom/scale;
    active={table,node,pos:$pos.before(depth),widths,width,height,right:rect.right*factor,bottom:rect.bottom*factor};
    Object.assign(layer.style,{left:px((rect.left-sheet.left)/scale),top:px((rect.top-sheet.top)/scale),width:px(width),height:px(height)});
    let edge=0;
    for(let i=0;i<widths.length-1;i++){
      edge+=widths[i];
      const divider=document.createElement('div');
      divider.className='table-column-resize';
      divider.dataset.index=i;
      divider.style.left=px(edge);
      layer.append(divider);
    }
    const corner=document.createElement('div');
    corner.className='table-resize-handle';
    corner.title=t('调整表格大小','Resize table');
    layer.append(corner);
  }
  function move(event){
    if(drag||event.buttons||layer.contains(event.target))return;
    const table=event.target.closest?.('table');
    if(!table&&active&&Math.abs(event.clientX-active.right)<=15&&Math.abs(event.clientY-active.bottom)<=15)return;
    if(!table&&!active)return;
    show(table);
  }
  const controller=new AbortController();
  const {signal}=controller;
  document.addEventListener('pointermove',move,{signal});
  window.addEventListener('scroll',hide,{capture:true,signal});
  window.addEventListener('resize',hide,{signal});
  editor.on('update',hide);
  editor.on('destroy',()=>{controller.abort();layer.remove();});

  layer.addEventListener('pointerdown',event=>{
    if(event.button!==0||!active||drag)return;
    event.preventDefault();
    event.stopPropagation();
    layer.setPointerCapture(event.pointerId);
    const {zoom}=measurePage(page);
    const {width,height,widths,table,node,pos}=active;
    const column=event.target.dataset.index===undefined?null:Number(event.target.dataset.index);
    const guide=document.createElement('div');
    guide.className='table-resize-guide';
    guide.toggleAttribute('data-corner',column===null);
    layer.append(guide);
    const centered=table.dataset.tableAlign==='center';
    const indent=centered?0:parseFloat(getComputedStyle(table.parentElement).marginLeft)||0;
    const columnWidth=parseFloat(getComputedStyle(root).getPropertyValue('--tex-column-width'))||root.clientWidth;
    const maxWidth=Math.max(width,columnWidth-indent);
    // Reserve at least one full-width character after the two cell paddings
    // and grid rule. Clamp every width when converting a legacy empty grid.
    const desired=Math.max(minGridTextWidth,Math.ceil(parseFloat(getComputedStyle(table).fontSize)/pxPerPt+.5));
    const textMin=clamp(gridTextWidth(maxWidth,widths.length),1,desired);
    const minWidth=(textMin+12.4)*pxPerPt;
    const stretch=Number(node.attrs.arrayStretch)||1;
    function resize(e){
      const dx=(e.clientX-event.clientX)/zoom,dy=(e.clientY-event.clientY)/zoom;
      const target=widths.slice();
      let arrayStretch=stretch;
      if(column===null){
        const total=clamp(width+dx,minWidth*widths.length,maxWidth);
        const room=widths.map(w=>Math.max(0,w-minWidth));
        const sum=room.reduce((a,b)=>a+b,0);
        target.forEach((_,i)=>{
          target[i]=sum?minWidth+(total-minWidth*widths.length)*room[i]/sum:total/widths.length;
        });
        arrayStretch=clamp(stretch*(height+dy)/height,.5,Math.max(3,stretch));
        Object.assign(guide.style,{width:px(total),height:px(height*arrayStretch/stretch),
          left:px(centered?(width-total)/2:0)});
      }else{
        const left=widths[column],right=widths[column+1];
        const delta=clamp(dx,Math.min(0,minWidth-left),Math.max(0,right-minWidth)+maxWidth-width);
        target[column]+=delta;
        target[column+1]=Math.max(Math.min(right,minWidth),right-delta);
        guide.style.left=px(target.slice(0,column+1).reduce((sum,w)=>sum+w,0));
      }
      return {target,arrayStretch,dx,dy};
    }
    function finish(e){
      drag=null;
      if(layer.hasPointerCapture(event.pointerId))layer.releasePointerCapture(event.pointerId);
      hide();
      if(e.type!=='pointerup'||editor.state.doc.nodeAt(pos)!==node)return;
      const {target,arrayStretch,dx,dy}=resize(e);
      if(Math.abs(dx)<1&&(column!==null||Math.abs(dy)<1))return;
      const tr=closeHistory(editor.state.tr);
      if(Math.abs(dx)>=1){
        tr.setNodeAttribute(pos,'columns',gridColumns(target.map(w=>w/pxPerPt-12.4),textMin));
      }
      const next=Number(arrayStretch.toFixed(2));
      if(column===null&&Math.abs(dy)>=1&&next!==stretch)tr.setNodeAttribute(pos,'arrayStretch',next);
      if(tr.docChanged)editor.view.dispatch(tr);
    }
    drag={resize,finish};
  });
  layer.addEventListener('pointermove',e=>drag?.resize(e));
  layer.addEventListener('pointerup',e=>drag?.finish(e));
  layer.addEventListener('lostpointercapture',e=>drag?.finish(e));
  window.addEventListener('keydown',e=>{if(drag&&e.key==='Escape')drag.finish(e);},{capture:true,signal});
}
