import {measurePage} from '../editor/caret-motion.js';
import {t} from './i18n.mjs';
import {installRovingFocus} from './keyboard-nav.mjs';

const dimensions=(rows,cols)=>t(`${cols} 列 × ${rows} 行`,`${cols} columns × ${rows} rows`);

export function openTableSizePicker(event,paper,insert){
  const trigger=event.currentTarget;
  if(trigger.getAttribute('aria-expanded')==='true')return;
  const controller=new AbortController();
  const {signal}=controller;
  const picker=document.createElement('div');
  picker.className='table-size-picker';
  picker.setAttribute('role','dialog');
  picker.setAttribute('aria-label',t('插入表格','Insert table'));
  const label=document.createElement('output');
  const grid=document.createElement('div');
  grid.className='table-size-grid';
  const draw=document.createElement('button');
  draw.type='button';
  draw.textContent=t('绘制表格','Draw table');
  picker.append(label,grid,draw);
  document.body.append(picker);
  trigger.setAttribute('aria-expanded','true');

  const close=()=>{
    controller.abort();
    picker.remove();
    trigger.setAttribute('aria-expanded','false');
  };
  trigger.addEventListener('click',close,{signal});
  function choose(cell){
    if(!cell)return;
    close();
    insert(Number(cell.dataset.rows),Number(cell.dataset.cols));
  }
  let last;
  function highlight(cell){
    if(!cell||last===cell)return;
    last=cell;
    const rows=Number(cell.dataset.rows),cols=Number(cell.dataset.cols);
    label.textContent=dimensions(rows,cols);
    for(const item of grid.children)
      item.toggleAttribute('data-picked',item.dataset.rows<=rows&&item.dataset.cols<=cols);
  }
  for(let rows=1;rows<=8;rows++)for(let cols=1;cols<=10;cols++){
    const cell=document.createElement('button');
    cell.type='button';
    cell.dataset.rows=rows;
    cell.dataset.cols=cols;
    cell.setAttribute('aria-label',dimensions(rows,cols));
    grid.append(cell);
  }
  installRovingFocus(grid,{orientation:'grid',columns:10,itemSelector:'button',initial:11,onActivate:choose});
  grid.addEventListener('focusin',e=>highlight(e.target));
  picker.addEventListener('mousedown',e=>e.preventDefault());
  const at=e=>document.elementFromPoint(e.clientX,e.clientY)?.closest('.table-size-grid button');
  grid.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    grid.setPointerCapture(e.pointerId);
    highlight(at(e));
  });
  grid.addEventListener('pointermove',e=>highlight(at(e)));
  grid.addEventListener('pointerup',e=>{
    if(e.button===0&&grid.hasPointerCapture(e.pointerId))choose(at(e));
  });
  grid.addEventListener('click',e=>{if(!e.detail)choose(e.target.closest('button'));});
  draw.addEventListener('click',()=>{
    close();
    drawTable(paper,insert);
  });
  document.addEventListener('pointerdown',e=>{
    if(!picker.contains(e.target)&&!trigger.contains(e.target))close();
  },{capture:true,signal});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      e.preventDefault();
      close();
      if(event.detail===0)trigger.focus();
    }else if(!picker.contains(e.target))close();
  },{capture:true,signal});
  picker.addEventListener('focusout',e=>{if(!picker.contains(e.relatedTarget))close();},{signal});
  window.addEventListener('resize',close,{signal});
  window.addEventListener('blur',close,{signal});
  const rect=trigger.getBoundingClientRect();
  picker.style.left=Math.max(6,Math.min(rect.left,innerWidth-picker.offsetWidth-6))+'px';
  picker.style.top=Math.max(6,Math.min(rect.bottom+6,innerHeight-picker.offsetHeight-6))+'px';
  highlight(grid.children[11]);
  if(event.detail===0)last.focus();
}

// Measure in document pixels, independent of the page zoom. The rectangle
// specifies a size; TeX places the resulting tabular at the insertion point.
function drawTable(paper,insert){
  const layer=document.createElement('div');
  layer.className='table-draw-layer';
  const preview=document.createElement('div');
  layer.append(preview);
  document.body.append(layer);
  const controller=new AbortController();
  const {signal}=controller;
  const close=()=>{controller.abort();layer.remove();};
  window.addEventListener('keydown',e=>{if(e.key==='Escape')e.preventDefault();close();},{capture:true,signal});
  window.addEventListener('blur',close,{signal});
  window.addEventListener('resize',close,{signal});
  layer.addEventListener('pointercancel',close);
  layer.addEventListener('pointerdown',start=>{
    start.preventDefault();
    const rect=paper.getBoundingClientRect();
    const x=start.clientX,y=start.clientY;
    if(start.button!==0||rect.width<=0||!document.elementsFromPoint(x,y).some(el=>el.matches('.document-page,.native-tex-page')))return close();
    layer.setPointerCapture(start.pointerId);
    const {zoom}=measurePage(paper.closest('.document-page'));
    const line=parseFloat(getComputedStyle(paper).lineHeight)||20;
    const limit=paper.offsetWidth-(parseFloat(getComputedStyle(paper.querySelector('p')??paper).textIndent)||0);
    function measure(e){
      const width=Math.min(limit,Math.abs(e.clientX-x)/zoom);
      const height=Math.abs(e.clientY-y)/zoom;
      const cols=Math.max(1,Math.round(width/72)),rows=Math.max(1,Math.round(height/(1.5*line)));
      return {width,height,rows,cols};
    }
    layer.onpointermove=e=>{
      const {width,height,rows,cols}=measure(e);
      Object.assign(preview.style,{
        left:(e.clientX<x?x-width*zoom:x)+'px',top:Math.min(y,e.clientY)+'px',
        width:width*zoom+'px',height:height*zoom+'px',backgroundSize:100/cols+'% '+100/rows+'%',
      });
      preview.dataset.size=dimensions(rows,cols);
    };
    layer.onpointerup=e=>{
      const {width,height,rows,cols}=measure(e);
      close();
      if(width<28||height<line)return;
      // Standard tabular uses two 6pt separations per column and .4pt rules.
      const points=(width*72.27/96-.4*(cols+1))/cols-12;
      const stretch=Math.max(1,(height-.4*(rows+1)*96/72.27)/(line*rows));
      insert(rows,cols,{columns:(`p{${points.toFixed(2)}pt}`).repeat(cols),arrayStretch:Number(stretch.toFixed(2))});
    };
  },{once:true});
}
