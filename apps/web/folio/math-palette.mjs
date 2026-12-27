import {mathCommandCatalog} from '../latex/command-catalog.mjs';
import {mathSymbols} from '../latex/math-symbols.mjs';
import {templates} from './math-commands.mjs';

const labels=new Map(mathCommandCatalog.map(({name,labels})=>[name,labels]));
for(const [name,en,zh] of [
  ['frac','Fraction','分数'],['sqrt','Square root','平方根'],['indexedRoot','Nth root','高次根式'],
  ['dfrac','Display fraction','独立分式'],['tfrac','Inline fraction','行内分式'],['binom','Binomial coefficient','二项式系数'],
  ['sum','Sum','求和'],['prod','Product','连乘'],['int','Integral','积分'],['iint','Double integral','二重积分'],
  ['iiint','Triple integral','三重积分'],['oint','Contour integral','围道积分'],['oiint','Surface integral','曲面积分'],
  ['matrix','Matrix','矩阵'],['pmatrix','Parenthesized matrix','圆括号矩阵'],['bmatrix','Bracketed matrix','方括号矩阵'],
  ['Bmatrix','Braced matrix','花括号矩阵'],['vmatrix','Determinant','行列式'],['Vmatrix','Double bars','双竖线矩阵'],
  ['smallmatrix','Small matrix','小矩阵'],['cases','Piecewise function','分段函数'],['aligned','Aligned equations','对齐公式'],
  ['gathered','Centered equations','居中公式'],['left','Left delimiter first','先输入左定界符'],['right','Right delimiter first','先输入右定界符'],
  ['operatorname','Named operator','算符名称'],['text','Text','文本'],['mathbf','Bold','粗体'],['mathit','Italic','斜体'],
  ['mathbb','Blackboard bold','黑板粗体'],['mathrm','Upright','正体'],['mathcal','Calligraphic','花体'],
  ['displaystyle','Display style','独立公式样式'],['textstyle','Text style','行内公式样式'],
  ['superscript','Superscript','上标'],['subscript','Subscript','下标'],['hat','Hat','尖帽'],['vec','Vector','向量'],
])labels.set(name,{en,zh});
const symbols=mathSymbols.filter(name=>/^[A-Za-z]+$/.test(name)&&!['color','textcolor','bm','textrm','textnormal'].includes(name));
const chinese=()=>document.documentElement.lang.startsWith('zh');

// The text sink remains focused. A second input would commit the formula on
// blur, break the pending script slot and scroll the paper on mobile devices.
export function createPalette(){
  const menu=document.createElement('div'),query=document.createElement('div'),list=document.createElement('div');
  menu.className='folio-math-menu';
  menu.hidden=true;
  menu.setAttribute('role','dialog');
  query.setAttribute('aria-live','polite');
  list.setAttribute('role','listbox');
  menu.append(query,list);
  document.body.append(menu);
  let session,names,results,selected,text;
  const row=30;
  function position(){
    if(!session)return;
    const rect=typeof session.rect==='function'?session.rect():session.rect;
    if(!rect||!session.origin.isConnected)return close();
    const top=Math.max(document.querySelector('#bar')?.getBoundingClientRect().bottom??0,4)+4;
    const floor=(document.querySelector('footer')?.getBoundingClientRect().top??innerHeight)-6;
    const above=rect.top-top-5,below=floor-rect.bottom-5;
    const down=below>=254||below>=above;
    const height=Math.min(254,Math.max(72,down?below:above));
    menu.style.maxHeight=height+'px';
    menu.style.top=Math.max(top,down?rect.bottom+5:rect.top-menu.offsetHeight-5)+'px';
    menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,rect.left))+'px';
  }

  let first=-1;
  function render(){
    const start=Math.max(0,Math.floor(list.scrollTop/row)-6);
    if(start===first)return;
    first=start;
    const end=Math.min(results.length,start+24);
    const choices=document.createDocumentFragment();
    function gap(count){
      if(!count)return;
      const el=document.createElement('div');
      el.style.height=count*row+'px';el.setAttribute('aria-hidden','true');
      choices.append(el);
    }
    gap(start);
    for(let i=start;i<end;i++){
      const name=results[i];
      const option=document.createElement('button');
      option.type='button';option.tabIndex=-1;
      option.dataset.command=name;option.id='folio-option-'+name;
      option.setAttribute('role','option');
      option.setAttribute('aria-setsize',results.length);
      option.setAttribute('aria-posinset',i+1);
      option.setAttribute('aria-selected',i===selected);
      option.textContent='\\'+name;
      const label=labels.get(name)?.[chinese()?'zh':'en'];
      if(label){
        const hint=document.createElement('span');
        hint.textContent=label;option.append(hint);
      }
      choices.append(option);
    }
    gap(results.length-end);
    if(!results.length){
      const empty=document.createElement('span');
      empty.textContent=chinese()?'无匹配命令':'No matching command';
      choices.append(empty);
    }
    list.replaceChildren(choices);
  }
  list.addEventListener('scroll',render);
  function highlight(i){
    if(!results.length)return;
    selected=(i+results.length)%results.length;
    list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false');
    const y=selected*row;
    if(y<list.scrollTop)list.scrollTop=y;
    if(y+row>list.scrollTop+list.clientHeight)list.scrollTop=y+row-list.clientHeight;
    render();
    const id='folio-option-'+results[selected];
    document.getElementById(id)?.setAttribute('aria-selected','true');
    list.setAttribute('aria-activedescendant',id);
  }
  function search(){
    query.textContent='\\'+text;
    const q=text.replace(/^begin\{([^{}]*)\}?$/,'$1'),lower=q.toLowerCase();
    const score=name=>name===q?0:name.toLowerCase()===lower?1:name.startsWith(q)?2:
      name.toLowerCase().startsWith(lower)?3:name.toLowerCase().includes(lower)?4:
      labels.get(name)?.en.toLowerCase().includes(lower)||labels.get(name)?.zh.includes(lower)?5:6;
    results=lower?names.filter(k=>score(k)<6).sort((a,b)=>score(a)-score(b)):names;
    selected=0;first=-1;list.scrollTop=0;
    list.removeAttribute('aria-activedescendant');
    render();position();highlight(0);
  }

  function close(){
    session?.listeners.abort();
    session=null;menu.hidden=true;
  }
  function choose(name){
    if(!session||!name)return;
    const {origin,choose}=session;
    close();
    if(origin.isConnected)choose(name);
  }
  function consume(e){
    e.preventDefault();e.stopImmediatePropagation();
  }
  function key(e){
    if(e.isComposing||e.keyCode===229)return;
    if(e.ctrlKey||e.metaKey||e.altKey){
      if(!['Control','Meta','Shift','Alt'].includes(e.key))close();
      return;
    }
    if(e.key==='Shift')return;
    consume(e);
    switch(e.key){
      case 'Escape':return close();
      case 'ArrowUp':return highlight(selected-1);
      case 'ArrowDown':return highlight(selected+1);
      case 'PageUp':return highlight(Math.max(0,selected-6));
      case 'PageDown':return highlight(Math.min(results.length-1,selected+6));
      case 'Home':return highlight(0);
      case 'End':return highlight(results.length-1);
      case 'Tab':case 'Enter':case ' ':return choose(results[selected]);
      case 'Backspace':
        if(!text)return close();
        text=text.slice(0,-1);return search();
      case '\\':
        if(!text){
          if(!session.literal)return choose('backslash');
          const {literal}=session;close();return literal();
        }
        return;
    }
    if(e.key.length===1){text+=e.key;search();}
  }
  function open({rect,choose,macros,extra=[],literal}){
    close();
    const listeners=new AbortController();
    session={rect,choose,literal,listeners,origin:document.activeElement};
    names=[...new Set([...Object.keys(templates),...Object.keys(macros??{}),...labels.keys(),...symbols,...extra])];
    text='';menu.hidden=false;
    menu.setAttribute('aria-label',chinese()?'LaTeX 命令':'LaTeX commands');
    search();
    const options={capture:true,signal:listeners.signal};
    document.addEventListener('keydown',key,options);
    document.addEventListener('beforeinput',e=>{
      if(e.inputType==='insertText'&&e.data){
        consume(e);text+=e.data;search();
      }
    },options);
    document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))close();},options);
    document.addEventListener('scroll',e=>{if(e.target!==list)position();},options);
    document.addEventListener('compositionstart',close,options);
    document.addEventListener('focusin',e=>{if(e.target!==session.origin)close();},options);
    window.addEventListener('resize',position,options);
    window.addEventListener('blur',close,{signal:listeners.signal});
    return true;
  }
  menu.addEventListener('mousedown',e=>e.preventDefault());
  list.addEventListener('click',e=>choose(e.target.closest('[data-command]')?.dataset.command));
  return {open,close,get visible(){return !!session;},destroy(){close();menu.remove();}};
}
