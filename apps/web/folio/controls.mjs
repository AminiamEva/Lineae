const icons={
  linked:'M8 4H4V10M16 4H20V10M8 20H4V14M16 20H20V14M8 12H16M11 9L8 12L11 15M13 9L16 12L13 15',
  fraction:'M5 12H19M10 4H14V8H10ZM10 16H14V20H10Z',
  matrix:'M7 4H4V20H7M17 4H20V20H17M9 8H10V10H9ZM14 8H15V10H14ZM9 14H10V16H9ZM14 14H15V16H14Z',
  root:'M2 12H5L9 19L13 5H22M16 11H20V15H16Z',
  palette:'M4 5L10 19M13 6H21M14 12H21M16 18H21',
  settings:'M3 6H8M12 6H21M3 12H14M18 12H21M3 18H5M9 18H21M12 6A2 2 0 1 1 8 6A2 2 0 1 1 12 6M18 12A2 2 0 1 1 14 12A2 2 0 1 1 18 12M9 18A2 2 0 1 1 5 18A2 2 0 1 1 9 18',
  new:'M5 3H14L19 8V21H5ZM14 3V8H19M9 14H15M12 11V17',
  open:'M3 18V5H10L12 8H20V11M3 19L6 11H22L19 19Z',
  tex:'M5 3H14L19 8V21H5ZM14 3V8H19M8 13H16M8 17H14',
  zip:'M12 3V15M7 10L12 15L17 10M4 15V20H20V15',
  undo:'M4 10L9 5M4 10L9 15M4 10H14Q20 10 20 16V19',
  redo:'M20 10L15 5M20 10L15 15M20 10H10Q4 10 4 16V19',
  itemize:'M9 6H21M9 12H21M9 18H21M3 6H4M3 12H4M3 18H4',
  enumerate:'M10 6H21M10 12H21M10 18H21M3 4L5 3V8M3 8H7M3 14Q6 11 6 15L3 19H7',
  table:'M3 4H21V20H3ZM3 9H21M3 14H21M9 9V20M15 9V20',
  image:'M3 4H21V20H3ZM3 17L9 11L14 16L17 13L21 17M16 8a1.5 1.5 0 1 1 -3 0a1.5 1.5 0 1 1 3 0',
  display:'M18 7V4H6L13 12L6 20H18V17',
  locate:'M12 2V6M12 18V22M2 12H6M18 12H22M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12M14 12A2 2 0 1 1 10 12A2 2 0 1 1 14 12',
  align:'M4 5H20M4 10H16M4 15H20M4 20H13'
};
const labels={
  linked:['Highlight matching elements','同步框选纸面和源码'],palette:['Commands  (\\)','命令列表  (\\)'],
  cjk:['Chinese typeface (preview)','中文字体（预览）'],superscript:['Superscript','上标'],subscript:['Subscript','下标'],
  int:['Integral','积分'],sum:['Sum','求和'],prod:['Product','连乘'],cases:['Cases','分段函数'],
  addRow:['+ Row','+ 行'],addColumn:['+ Column','+ 列'],
  settings:['Page settings','页面设置'],new:['New document','新建文档'],open:['Open TeX, ZIP or TeX with images','打开 TeX、ZIP 或同时选择 TeX 与图片'],
  tex:['Save .tex','保存 .tex'],zip:['Save project','保存工程'],paper:['Paper','纸面'],source:['Source','源码'],split:['Split','分栏'],
  undo:['Undo','撤销'],redo:['Redo','重做'],paragraph:['Normal text','正文'],section:['Heading 1','标题 1'],subsection:['Heading 2','标题 2'],subsubsection:['Heading 3','标题 3'],
  bold:['Bold','加粗'],italic:['Italic','斜体'],underline:['Underline','下划线'],itemize:['Bulleted list','无序列表'],enumerate:['Numbered list','有序列表'],
  table:['Table','表格'],image:['Image','图片'],inline:['Inline math','行内公式'],display:['Equation','独立公式'],marks:['Show formatting marks','显示格式标记'],
  row:['+ Row','+ 行'],column:['+ Column','+ 列'],removeRow:['− Row','− 行'],removeColumn:['− Column','− 列'],
  replace:['Replace image','替换图片'],remove:['Delete','删除'],fraction:['Fraction','分数'],root:['Square root','根式'],matrix:['Matrix','矩阵'],
  locate:['Show on paper','定位到纸面'],out:['Zoom out','缩小'],in:['Zoom in','放大'],fit:['Fit page width','适应页宽'],language:['中文','English'],
};
const symbols={bold:'B',italic:'I',underline:'U',inline:'𝑓𝑥',marks:'¶',superscript:'x²',subscript:'x₂',int:'∫',sum:'∑',prod:'∏',cases:'{⋮',out:'−',in:'+'};
const $=id=>document.getElementById(id);
export function controls(action,t){
  const groups=['files','switch','exports','zoom','tools','codebuttons'];
  for(const id of groups)$(id).replaceChildren();
  const buttons=new Map();
  function add(parent,key,show=false){
    const b=document.createElement('button');
    b.type='button';b.dataset.action=key;
    const name=t(...labels[key]);
    b.title=name+({inline:'  (#)',display:'  (##)'}[key]??'');b.setAttribute('aria-label',name);
    if(icons[key])b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.65"><path d="'+icons[key]+'"/></svg>';
    if(symbols[key]){b.textContent=symbols[key];b.className='symbol';}
    else if(show||!icons[key]){
      const span=document.createElement('span');span.textContent=name;b.append(span);b.className='word';
    }
    b.onmousedown=e=>e.preventDefault();
    b.onclick=()=>action(key);
    buttons.set(key,b);parent.append(b);
    return b;
  }
  for(const key of ['new','open'])add($('files'),key);
  for(const key of ['paper','split','source'])add($('switch'),key);
  add($('exports'),'tex',true);add($('exports'),'zip',true).classList.add('primary');
  const group=()=>{const el=document.createElement('div');$('tools').append(el);return el;};
  let g=group();
  for(const k of ['undo','redo'])add(g,k);
  const style=document.createElement('select');
  style.setAttribute('aria-label',t('Paragraph style','段落样式'));
  for(const kind of ['paragraph','section','subsection','subsubsection'])
    style.add(new Option(t(...labels[kind]),kind));
  style.onchange=()=>action(style.value);
  const styles=group();
  styles.append(style);
  const chinese=document.createElement('select');
  chinese.id='chinese';chinese.title=t(...labels.cjk);chinese.setAttribute('aria-label',chinese.title);
  for(const [key,en,cn] of [['song','宋 Song','宋体'],['kai','楷 Kai','楷体'],['xing','行 Xing','行楷'],['hei','黑 Hei','黑体']])
    chinese.add(new Option(t(en,cn),key));
  chinese.onchange=()=>action('cjk',chinese.value);
  styles.append(chinese);
  g=group();
  for(const k of ['bold','italic','underline'])add(g,k);
  g=group();
  for(const k of ['itemize','enumerate','marks'])add(g,k);
  add(g,'settings');
  const normal=group();
  for(const k of ['table','image','inline','display'])add(normal,k,true);
  const context=group();
  add($('codebuttons'),'locate');
  add($('zoom'),'linked');
  add($('zoom'),'language');add($('zoom'),'out');
  const level=document.createElement('input');
  level.type='range';level.min=45;level.max=200;level.id='level';level.setAttribute('aria-label',t('Zoom','缩放'));
  level.oninput=()=>action('zoom',+level.value);
  $('zoom').append(level);add($('zoom'),'in');add($('zoom'),'fit').id='ratio';
  let previous;
  function refresh({m,block,active,math,marks,pending,run,linked,cjk,inArray}){
    const state=math?'math':active?.type==='image'?'image':block?.type==='table'?'table':'';
    if(previous!==state){
      context.replaceChildren();
      styles.style.display=math?'none':'flex';
      for(const key of ['itemize','enumerate','settings','marks'])buttons.get(key).hidden=math;
      for(const key of ({math:['palette','fraction','root','superscript','subscript','int','sum','prod','matrix','cases','addRow','addColumn','removeRow','removeColumn'],table:['row','column','removeRow','removeColumn','inline'],image:['replace','remove']}[state]??[]))add(context,key);
      normal.style.display=state?'none':'flex';
      previous=state;
    }
    if(math)refresh.matrix(inArray);
    style.value=block?.type==='heading'?['section','section','subsection','subsubsection'][block.level]:'paragraph';
    chinese.value=cjk||'song';
    buttons.get('linked').setAttribute('aria-pressed',String(linked));
    buttons.get('undo').disabled=!math&&!m.undo.length;
    buttons.get('redo').disabled=!math&&!m.redo.length;
    for(const key of ['bold','italic','underline','itemize','enumerate','paper','split','source','marks']){
      const on=pending.includes(key)||run?.marks?.includes(key)||document.body.dataset.view===key||
        block?.type==='list'&&(block.ordered?'enumerate':'itemize')===key||key==='marks'&&marks;
      buttons.get(key).setAttribute('aria-pressed',Boolean(on));
    }
  }
  refresh.matrix=visible=>{
    if(previous!=='math')return;
    for(const key of ['addRow','addColumn','removeRow','removeColumn'])buttons.get(key).hidden=!visible;
  };
  return refresh;
}
