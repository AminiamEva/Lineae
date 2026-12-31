// Non-modal so that loading never steals focus or prevents publication.
export function firstRender(name,t){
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
  let stage=0,page=0;
  const start=performance.now();
  const seconds=ms=>(ms/1000).toFixed(1)+t(' s',' 秒');
  function update(next,count){
    if(next<stage)return;
    if(next>0&&stage===0)rows[0].lastChild.textContent=seconds(performance.now()-start);
    stage=next;
    if(count>page){
      page=count;
      rows[1].lastChild.textContent=t('Page '+page,'第 '+page+' 页');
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
  return {update,close};
}
