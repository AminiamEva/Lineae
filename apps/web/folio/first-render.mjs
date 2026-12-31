// Non-modal so that loading never steals focus or prevents publication.
export function firstRender(name,t,source){
  const panel=document.createElement('div');
  panel.className='folio-loading';
  panel.innerHTML='<section role="status"><strong></strong><time></time><ol></ol></section>';
  const list=panel.querySelector('ol'),clock=panel.querySelector('time');
  panel.querySelector('strong').textContent=t('Compiling ','正在编译 ')+name;
  const rows=[t('Starting engine','正在启动引擎'),t('Typesetting document','正在排版文档'),
    t('Drawing pages','正在绘制页面')].map(label=>{
      const row=document.createElement('li');
      row.append(label,document.createElement('small'));
      list.append(row);
      return row;
    });
  let stage=0,page=0,line=0;
  const lines=1+(source.match(/\r\n?|\n/g)?.length??0);
  const start=performance.now();
  const seconds=ms=>(ms/1000).toFixed(1)+t(' s',' 秒');
  function update(next,count,total,viewport=false){
    if(next<stage)return;
    if(next>0&&stage===0)rows[0].lastChild.textContent=seconds(performance.now()-start);
    stage=next;
    if(next===1){
      if(Number.isSafeInteger(count)&&count>page)page=count;
      const pos=line+' / '+lines;
      rows[1].lastChild.textContent=line?t('Source line '+pos,'源码第 '+pos+' 行'):
        page?t('Page '+page,'第 '+page+' 页'):'';
      if(page&&line)rows[2].lastChild.textContent=t('Page '+page,'第 '+page+' 页');
    }
    if(next===2&&Number.isInteger(total)&&total>0){
      if(!viewport)rows[1].lastChild.textContent=t(total+(total===1?' page':' pages'),'共 '+total+' 页');
      const progress=count+' / '+total;
      rows[2].lastChild.textContent=viewport?t('Viewport '+progress,'首屏 '+progress+' 页'):
        t('Prepared '+progress,'已准备 '+progress+' 页');
    }
    rows.forEach((row,i)=>row.className=i<stage?'done':i===stage?'current':'');
  }
  update(0);
  const timer=setInterval(()=>{
    clock.textContent=seconds(performance.now()-start);
    if(!panel.isConnected)document.body.append(panel);
  },200);
  function close(){
    clearInterval(timer);
    panel.remove();
    document.removeEventListener('keydown',dismiss,true);
    document.removeEventListener('pointerdown',close,true);
  }
  function dismiss(e){if(e.key==='Escape')close();}
  document.addEventListener('keydown',dismiss,true);
  document.addEventListener('pointerdown',close,true);
  function typesetting(count,sourceLine){
    if(Number.isSafeInteger(sourceLine)&&sourceLine>line&&sourceLine<=lines)line=sourceLine;
    update(1,count);
  }
  return {update,typesetting,close};
}
