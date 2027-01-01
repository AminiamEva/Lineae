import {gridControl} from './grid-controls.mjs';
import {fontSizes} from './prose.mjs';

// The standalone controls and the desktop ribbon describe the same selection.
export function selectionStyle(block,run,pending){
  const state={
    style:block?.type==='heading'?['chapter','section','subsection','subsubsection','heading4'][block.level]:'paragraph',
    itemize:block?.type==='list'&&!block.ordered,
    enumerate:block?.type==='list'&&!!block.ordered,
  };
  const alignment=({left:'flushleft',right:'flushright',center:'center',justify:'justify'})[block?.paragraphAttrs?.align]
    ??block?.wrapper??block?.container?.name;
  for(const key of ['flushleft','center','flushright','justify','quote'])
    state[key]=block?.type==='paragraph'&&(['center','flushleft','flushright','quote'].includes(alignment)?alignment:'justify')===key;
  for(const key of ['bold','italic','underline','strike','mono','smallcaps','superscript','subscript','box'])
    state[key]=pending.includes(key)||!!run?.marks?.includes(key);
  return state;
}
const icons={
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  find:'M16 16l5 5M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0',
  more:'M5 12h.2m6.8 0h.2m6.8 0h.2M4 12a1 1 0 1 0 2 0 1 1 0 1 0 -2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0 -2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0 -2 0',
  mono:'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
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
  furniture:['Header & Footer','页眉和页脚'],
  more:['More formatting','更多格式'],find:['Find and replace','查找与替换'],link:['Link','链接'],unlink:['Remove link','取消链接'],
  heading4:['Heading 4','标题 4'],smallcaps:['Small caps','小型大写'],mono:['Inline code','行内代码'],
  strike:['Strikethrough','删除线'],clear:['Clear formatting','清除格式'],codeBlock:['Code block','代码块'],
  indent:['Indent','增加缩进'],outdent:['Outdent','减少缩进'],quote:['Quote','引用'],rule:['Horizontal rule','分隔线'],
  flushleft:['Left','左对齐'],center:['Center','居中'],flushright:['Right','右对齐'],justify:['Justify','两端对齐'],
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
const symbols={strike:'S',bold:'B',italic:'I',underline:'U',inline:'𝑓𝑥',marks:'¶',superscript:'x²',subscript:'x₂',int:'∫',sum:'∑',prod:'∏',cases:'{⋮',out:'−',in:'+'};
const $=id=>document.getElementById(id);
export function controls(action,t){
  $('proseOptions')?.remove();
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
    b.onclick=()=>{
      if(b.closest('#proseOptions'))$('proseOptions').hidePopover();
      action(key);
    };
    buttons.set(key,b);parent.append(b);
    return b;
  }
  for(const key of ['new','open'])add($('files'),key);
  for(const key of ['paper','split','source'])add($('switch'),key);
  const save=add($('exports'),'tex',true);
  if(document.body.classList.contains('desktop')){
    save.title=t('Save','保存');save.setAttribute('aria-label',save.title);
    save.querySelector('span').textContent=save.title;
    save.classList.add('primary');
  }
  const zip=add($('exports'),'zip',true);
  if(document.body.classList.contains('desktop')){
    zip.title=t('Export ZIP','导出 ZIP');zip.setAttribute('aria-label',zip.title);
    zip.querySelector('span').textContent=zip.title;
  }else zip.classList.add('primary');
  const group=()=>{const el=document.createElement('div');$('tools').append(el);return el;};
  let g=group();
  for(const k of ['undo','redo'])add(g,k);
  const style=document.createElement('select');
  style.setAttribute('aria-label',t('Paragraph style','段落样式'));
  for(const kind of ['paragraph','section','subsection','subsubsection','heading4'])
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
  const extra=group();
  for(const key of ['strike','mono','link','find'])add(extra,key);
  const more=add(extra,'more');
  const panel=document.createElement('div');
  panel.id='proseOptions';panel.popover='auto';
  document.body.append(panel);
  more.onclick=()=>{
    const r=more.getBoundingClientRect();
    panel.style.left=Math.max(5,Math.min(innerWidth-411,r.left-165))+'px';
    panel.style.top=r.bottom+8+'px';
    panel.togglePopover();
  };
  panel.ontoggle=()=>more.setAttribute('aria-expanded',String(panel.matches(':popover-open')));
  function row(){
    const el=document.createElement('div');panel.append(el);return el;
  }
  function picker(group,name,choices){
    const el=document.createElement('select');
    el.setAttribute('aria-label',name);
    el.add(new Option(name,''));
    for(const [value,caption] of choices)el.add(new Option(caption,value));
    el.onchange=()=>{
      const value=el.value;el.selectedIndex=0;
      if(value){panel.hidePopover();action(value);}
    };
    group.append(el);
  }
  const formats=row();
  picker(formats,t('Typeface','字体'),[['roman',t('Roman','衬线')],['sans',t('Sans serif','无衬线')],['mono',t('Monospace','等宽')]]);
  picker(formats,t('Size','字号'),fontSizes.map(n=>['size:'+n,n+' pt']));
  for(const key of ['superscript','subscript','smallcaps'])add(formats,key);
  for(const [key,label] of [['color',t('Text','文字')],['background',t('Highlight','高亮')]]){
    const colors=row();
    const title=document.createElement('span');title.textContent=label;colors.append(title);
    for(const [color,en,cn] of [['black','Black','黑'],['gray','Gray','灰'],['blue','Blue','蓝'],['cyan','Cyan','青'],['green','Green','绿'],['yellow','Yellow','黄'],['orange','Orange','橙'],['red','Red','红'],['magenta','Magenta','洋红'],['white','White','白']]){
      const el=document.createElement('button');
      el.title=label+' · '+t(en,cn);el.setAttribute('aria-label',el.title);
      el.className='swatch';el.style.setProperty('--swatch',color);el.dataset.action=key+':'+color;
      el.onmousedown=e=>e.preventDefault();
      el.onclick=()=>{panel.hidePopover();action(el.dataset.action);};
      colors.append(el);
    }
  }
  for(const keys of [['flushleft','center','flushright','justify'],['outdent','indent','quote','rule'],['unlink','codeBlock','clear']]){
    const el=row();
    for(const key of keys)add(el,key);
  }
  add(row(),'furniture',true);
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
      extra.style.display=math?'none':'flex';
      styles.style.display=math?'none':'flex';
      for(const key of ['itemize','enumerate','settings','marks'])buttons.get(key).hidden=math;
      for(const key of ({math:['palette','fraction','root','superscript','subscript','int','sum','prod','matrix','cases','addRow','addColumn','removeRow','removeColumn'],table:['row','column','removeRow','removeColumn','inline'],image:['replace','remove']}[state]??[]))add(context,key);
      normal.style.display=state?'none':'flex';
      previous=state;
    }
    if(state==='table'||style.disabled){
      style.disabled=!!m.selection.grid;
      for(const [key,button] of buttons)if(!gridControl(key))button.disabled=style.disabled;
    }
    if(state==='table'){
      buttons.get('column').disabled=block.hasCline;
      buttons.get('removeColumn').disabled=block.hasCline||block.rows[0].length<2;
    }
    if(math)refresh.matrix(inArray);
    const selected=selectionStyle(block,run,pending);
    style.value=selected.style==='chapter'?'section':selected.style;
    chinese.value=cjk||'song';
    buttons.get('linked').setAttribute('aria-pressed',String(linked));
    buttons.get('undo').disabled=!math&&!m.undo.length;
    buttons.get('redo').disabled=!math&&!m.redo.length;
    for(const key of ['bold','italic','underline','strike','mono','smallcaps','itemize','enumerate','paper','split','source','marks']){
      const on=selected[key]||document.body.dataset.view===key||key==='marks'&&marks;
      buttons.get(key).setAttribute('aria-pressed',Boolean(on));
    }
  }
  refresh.matrix=visible=>{
    if(previous!=='math')return;
    for(const key of ['addRow','addColumn','removeRow','removeColumn'])buttons.get(key).hidden=!visible;
  };
  return refresh;
}
