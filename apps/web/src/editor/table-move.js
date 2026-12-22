import {closeHistory} from '@tiptap/pm/history';
import {Selection} from '@tiptap/pm/state';
import {layoutScale} from '../typesetting/layout-geometry.js';
import {measurePage} from './caret-motion.js';

// The handle is outside contenteditable. Keep the original node in place
// until drop so the gesture can't split a cell or duplicate its contents.
export function installTableMove(editor,button,getTable,hide){
  button.dataset.tooltipZh=button.dataset.zhTitle='拖动移动表格，单击选择整表';
  button.dataset.tooltipEn=button.dataset.enTitle='Drag to move, click to select table';
  button.style.touchAction='none';
  button.addEventListener('pointerdown',start);
  editor.on('destroy',()=>button.removeEventListener('pointerdown',start));
  function start(event){
    if(event.button!==0||!event.isPrimary||!editor.isEditable)return;
    const table=getTable(),cell=table?.rows[0]?.cells[0];
    const {view,state:{doc}}=editor;
    if(!cell||!view.dom.contains(cell))return;
    const $cell=doc.resolve(view.posAtDOM(cell,0));
    if($cell.depth!==3||$cell.node(1).type.name!=='table')return;
    event.preventDefault();
    const from=$cell.before(1),node=$cell.node(1),end=from+node.nodeSize;
    const page=view.dom.closest('.document-page'),{zoom}=measurePage(page);
    const scale=zoom/layoutScale(page);
    const box=table.getBoundingClientRect(),body=view.dom.getBoundingClientRect();
    const width=box.width*scale,room=Math.max(0,body.width*scale-width);
    const canShift=!['captionEnabled','caption','label','centered','placement','floatSource','longtable','tabularx','threeparttable','tblr','tabu','nicematrix'].some(key=>node.attrs[key]);
    const blocks=[];
    doc.forEach((child,pos)=>{
      if(child.type.name==='layoutCommand'||pos===from)return;
      const rect=view.nodeDOM(pos)?.getBoundingClientRect?.();
      if(!rect?.height)return;
      blocks.push({pos,end:pos+child.nodeSize,mid:(rect.top+rect.height/2)*scale,
        top:rect.top*scale,bottom:rect.bottom*scale,empty:child.isTextblock&&!child.content.size});
    });
    const atEnd=!blocks.some(b=>b.pos>=end&&!b.empty);
    const controller=new AbortController();
    const options={signal:controller.signal,capture:true};
    const guide=document.createElement('div');
    guide.className='table-move-guide';
    guide.style.width=width+'px';
    guide.style.height=box.height*scale+'px';
    let dragging=false;
    function move(e){
      if(e.pointerId!==event.pointerId)return;
      const dx=e.clientX-event.clientX,dy=e.clientY-event.clientY;
      if(!dragging){
        if(Math.hypot(dx,dy)<4)return;
        dragging=true;
        hide();
        document.body.append(guide);
      }
      let to=from,top=box.top*scale;
      // Drop at a block boundary, keeping document commands and title in place.
      const attrs={...node.attrs},dropY=top+dy;
      for(const block of blocks){
        if(block.pos<from&&block.pos<to&&dropY<block.mid&&dy< -4){
          to=block.pos;
          top=block.top;
        }else if(block.pos>=end&&dropY>block.mid&&dy>4){
          to=block.end;
          top=block.bottom-box.height*scale;
        }
      }
      if(to!==from)attrs.tableGap=null;
      // In the blank area at the end of a document there may be no other
      // paragraph to drop against. Keep the spacing on the table itself.
      if(canShift&&atEnd&&to>=from&&Math.abs(dy)>4){
        to=from;
        const base=box.top*scale-(node.attrs.tableGap||0)*96/72.27*zoom;
        const gap=Math.max(0,Math.min((body.bottom-box.height)*scale,dropY)-base);
        attrs.tableGap=gap>3?Number((gap/zoom*72.27/96).toFixed(2)):null;
        top=base+(attrs.tableGap?gap:0);
      }
      let offset=(box.left-body.left)*scale;
      if(canShift&&Math.abs(dx)>4){
        offset=Math.min(room,Math.max(0,offset+dx));
        if(Math.abs(offset-room/2)<7){
          offset=room/2;
          attrs.align='center';
          attrs.tableOffset=null;
        }else{
          attrs.align=null;
          attrs.tableOffset=Number((offset/zoom*72.27/96).toFixed(2));
        }
      }
      guide.style.left=body.left*scale+offset+'px';
      guide.style.top=top+'px';
      return {to,attrs};
    }
    function cancel(){
      controller.abort();
      guide.remove();
    }
    function drop(e){
      if(e.pointerId!==event.pointerId)return;
      const target=move(e);
      cancel();
      if(!target||editor.isDestroyed||doc!==editor.state.doc||!editor.isEditable)return;
      const {attrs,to}=target;
      const moved=node.type.create(attrs,node.content,node.marks);
      if(to===from&&node.eq(moved))return;
      const tr=closeHistory(editor.state.tr);
      if(to===from)tr.setNodeMarkup(from,undefined,attrs);
      else{
        tr.delete(from,end);
        tr.insert(tr.mapping.map(to),moved);
      }
      tr.setSelection(Selection.near(tr.doc.resolve(to>from?to-node.nodeSize+1:to+1)));
      view.dispatch(tr);
      view.focus();
    }
    window.addEventListener('pointermove',move,options);
    window.addEventListener('pointerup',drop,options);
    window.addEventListener('pointercancel',cancel,options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('scroll',cancel,options);
    window.addEventListener('keydown',e=>{if(e.key==='Escape')cancel();},options);
  }
}
