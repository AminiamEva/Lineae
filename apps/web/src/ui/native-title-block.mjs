import {placedRow,placedRowIndex} from '../typesetting/rtex/placed-rows.mjs';
import {textCommands} from '../../latex/inline.mjs';
import {askText} from '../editor/dialog.js';
import {t} from './i18n.mjs';

const fieldNames=['title','author','date'];
const label=key=>({title:t('标题','Title'),author:t('作者','Author'),date:t('日期','Date')})[key];
const encoder=new TextEncoder();
const normalized=text=>text.normalize('NFKC').replace(/\s/g,'');

// Only decode literal spellings which the text serializer can represent.
// TeX expressions belong to their source editor (including author affiliations).
export function literalTitleValue(raw=''){
  let value='',end=0;
  for(const match of raw.matchAll(/\\([a-zA-Z]+)\{\}|\\([{}%$&#_])|([^\\{}%$&#_^\r\n]+)/g)){
    if(match.index!==end)return null;
    if(match[1]&&!Object.hasOwn(textCommands,match[1]))return null;
    value+=match[1]?textCommands[match[1]]:match[2]??match[3].replace(/~/g,'\u00a0');
    end=match.index+match[0].length;
  }
  return end===raw.length?value:null;
}

function rowBox(row){
  const {dl,line}=row,w=dl.page_width,h=dl.page_height;
  const glyphs=line.items.filter(item=>item[0]==='g');
  let left=Infinity,right=-Infinity,text='';
  for(const [, ,code, ,x,,advance] of glyphs){
    if(!Number.isInteger(code)||code<0||code>0x10ffff||!Number.isFinite(x+advance))return null;
    if(x-right>Math.max(line.h,advance)*.22 && Number.isFinite(right))text+=' ';
    text+=String.fromCodePoint(code);
    left=Math.min(left,x);right=Math.max(right,x+advance);
  }
  const center=glyphs.length?(left+right)/(2*w):(row.x+line.w/2)/w;
  const height=Math.max(line.h+line.d,1)/h;
  return {x:center,y:(row.y+(line.d-line.h)/2)/h,width:glyphs.length?(right-left)/w:0,height,text};
}

export function measuredTitleBoxes(model,frame,spans){
  if(model?.make==null||!frame||frame.warm)return null;
  const bytes=encoder.encode(model.source);
  const from=encoder.encode(model.source.slice(0,model.make)).length;
  const end=from+'\\maketitle'.length;
  const span=spans?.find(s=>s.kind==='Body'&&s.range.start<=from&&s.range.end>=end);
  if(!span||new TextDecoder().decode(bytes.subarray(span.range.start,span.range.end)).replace(/%[^\r\n]*/g,'').trim()!=='\\maketitle')return null;
  const placements=frame.layout.placements.filter(p=>p.par_id===span.id);
  if(placements.length!==1)return null;
  const rows=[];
  let page;
  for(const frag of placements[0].fragments){
    if(frag.approximate||page!==undefined&&page!==frag.page)return null;
    page=frag.page;
    const dl=frame.pages.get(page)?.dl;
    if(!dl||!frag.xs?.length||frag.xs.length!==frag.baselines?.length||frag.xs.length!==frag.last_line-frag.first_line+1)return null;
    const placed=placedRowIndex(dl);
    for(const [i,x] of frag.xs.entries()){
      const row=placedRow(placed,x,frag.baselines[i]),box=row&&rowBox(row);
      if(!box)return null;
      rows.push(box);
    }
  }
  if(!rows.length)return null;
  const boxes={},ink=rows.filter(row=>row.text);
  let i=0;
  for(const key of fieldNames){
    const raw=model.fields[key]?.value;
    const dynamic=key==='date'&&(raw===undefined||raw==='\\today');
    if(!dynamic&&!raw)continue;
    const literal=dynamic?null:literalTitleValue(raw);
    if(literal!==null&&!normalized(literal))continue;
    // The exact maketitle span can include several wrapped lines. Account for
    // every glyph of each plain field before assigning the next field's ink.
    const lines=[];
    let actual='';
    do{
      if(i>=ink.length)return null;
      lines.push(ink[i]);actual+=normalized(ink[i++].text);
    }while(literal!==null&&actual!==normalized(literal)&&normalized(literal).startsWith(actual));
    if(literal!==null&&normalized(literal)!==actual)return null;
    boxes[key]=lines;
  }
  if(i!==ink.length)return null;
  for(const key of ['title','author']){
    if(boxes[key])continue;
    const before=key==='author'?boxes.title?.at(-1):null;
    const after=key==='title'?(boxes.author??boxes.date)?.[0]:boxes.date?.[0];
    const blank=rows.find(row=>!row.text&&(!before||row.y>before.y)&&(!after||row.y<after.y));
    const ref=before??after??rows[0];
    const y=blank?.y??(before&&after?(before.y+after.y)/2:ref.y+(before?2:-2)*ref.height);
    // If TeX omits both empty fields it can still emit one empty author
    // strut. Reserve that line for the author and place the title above it.
    const center=key==='title'&&!model.fields.author?.value&&blank?y-2*ref.height:y;
    boxes[key]=[{...ref,x:blank?.x??ref.x,y:center,width:0,text:''}];
  }
  return {page,boxes,bottom:Math.max(...rows.map(r=>r.y+r.height/2))};
}

const px=value=>parseFloat(value)*({pt:96/72.27,in:96,cm:96/2.54,mm:96/25.4}[String(value).match(/[a-z]+$/)?.[0]]??1);
function blankBoxes(metrics,font){
  const w=px(metrics.width),h=px(metrics.height),m=metrics.margins;
  const x=(px(m.left)+w-px(m.right))/(2*w),height=1.2*.8*font/h;
  const y=px('7mm')/h+height/2;
  return {page:1,boxes:{title:[{x,y,height,width:0,text:''}],author:[{x,y:y+height,height,width:0,text:''}]}};
}

export function installNativeTitleBlock({pages,context,commit,metrics,fontSize,enabled,restore,leaveBody}){
  const input=document.createElement('input');
  input.className='native-title-input';input.hidden=true;input.autocomplete='off';
  const notice=document.createElement('div');
  notice.className='native-title-notice';notice.setAttribute('role','status');notice.hidden=true;
  document.body.append(input,notice);
  let session=null,shown=null,sheet=null,buttons=[],composing=false,confirming=false;
  let lastLayout=null,lastBinding=null,lastWidth=0;
  function message(){notice.textContent=t('无法安全定位该字段，请在源码中编辑。','Edit this field in source because its owner could not be verified.');notice.hidden=false;}
  function clearButtons(){for(const button of buttons)button.remove();buttons=[];}
  function close(focus=false){
    const was=session;
    session=null;input.hidden=true;notice.hidden=true;composing=confirming=false;
    if(was&&focus)restore(was.owner);
  }
  function invalidate(){clearButtons();lastLayout=null;}
  function reset(){close();invalidate();shown=sheet=lastBinding=null;}
  function fallback(){return blankBoxes(metrics(),fontSize());}
  function position(){
    if(!session)return;
    const surface=pages.querySelector('[data-native-page="'+(shown?.page??1)+'"]')??sheet;
    if(!surface?.isConnected)return;
    const rect=surface.getBoundingClientRect();
    const box=shown?.boxes[session.key]?.[0]??session.anchor;
    const size=Math.max(10,box.height*rect.height/(box.text?0.94:1.2));
    const width=Math.min(rect.width*.86,Math.max(box.width*rect.width+size*2,size*12,input.value.length*size*.7));
    Object.assign(input.style,{left:(rect.left+box.x*rect.width)+'px',top:(rect.top+box.y*rect.height)+'px',
      fontSize:size+'px',width:width+'px'});
  }
  async function editDate(owner,initial){
    const value=await askText(label('date'),initial);
    const current=context();
    if(!enabled()||owner.id!==current?.id||owner.model.source!==current.model?.source)return;
    if(value!==null&&(value!==initial||!owner.model.fields.date?.value)){
      if(!commit(owner,'date',value)){message();return;}
      invalidate();
    }
    restore(owner);
  }
  function open(key){
    if(!enabled())return false;
    const owner=context(),model=owner?.model,raw=model?.fields[key]?.value;
    const measured=shown?.boxes[key]?.[0];
    const initial=key==='date'&&(!raw||raw==='\\today')?'\\today':literalTitleValue(raw??'');
    if(!model||initial===null||key==='author'&&model.make===null&&!model.fields.title&&!owner.createdBlank){
      close();message();return true;
    }
    leaveBody();notice.hidden=true;
    if(key==='date'){
      close();
      void editDate(owner,initial);
      return true;
    }
    session={key,owner,initial,anchor:measured??fallback().boxes[key]?.[0]??fallback().boxes.author[0]};
    input.value=initial;input.placeholder=label(key);input.setAttribute('aria-label',label(key));input.hidden=false;
    position();input.focus({preventScroll:true});input.select();
    return true;
  }
  function present(frame,binding){
    if(!enabled()){reset();return;}
    const owner=context();
    if(session&&(session.owner.id!==owner?.id||session.owner.model?.source!==owner?.model?.source))close();
    if(!owner?.model||!binding||binding.source!==owner.model.source||!frame||frame.warm){
      invalidate();return;
    }
    const rect=sheet?.getBoundingClientRect();
    if(lastLayout===frame.layout&&lastBinding===binding&&buttons[0]?.isConnected&&lastWidth===rect?.width){
      position();return;
    }
    clearButtons();
    lastBinding=binding;lastLayout=frame.layout;
    const model=owner.model;
    const result=model.make===null?(model.empty?fallback():null):measuredTitleBoxes(model,frame,binding.spans);
    if(!result)return;
    sheet=frame.pages.get(result.page)?.dom;
    if(!sheet?.isConnected)return;
    shown=result;
    lastWidth=sheet.getBoundingClientRect().width;
    for(const key of fieldNames){
      const boxes=result.boxes[key]??[];
      for(const box of boxes){
        const b=document.createElement('button');
        b.type='button';b.className='native-title-hit';b.dataset.field=key;
        b.setAttribute('aria-label',label(key));
        if(!box.text)b.textContent=label(key);
        if(key==='date'&&box===boxes.at(-1)){
          const date=model.fields.date?.value;
          b.dataset.dateMark=date===undefined||date==='\\today'?'\\today ¶':'¶';
        }
        const h=box.height*100+'%';
        Object.assign(b.style,{left:box.x*100+'%',top:box.y*100+'%',height:h,width:box.width?box.width*100+'%':'auto',
          fontSize:box.height*sheet.getBoundingClientRect().height/1.2+'px'});
        b.addEventListener('pointerdown',event=>{
          if(event.button!==0||key==='date')return;
          event.preventDefault();
          if(context()?.model?.source===model.source)open(key);
        });
        b.addEventListener('click',event=>{
          event.stopPropagation();
          if(!session&&context()?.model?.source===model.source)open(key);
        });
        sheet.append(b);buttons.push(b);
      }
    }
    position();
  }
  document.addEventListener('pointerdown',event=>{
    if(event.target===input||event.target.closest?.('.native-title-hit'))return;
    if(session||!notice.hidden)close();
  },true);
  input.addEventListener('compositionstart',()=>{composing=true;confirming=false;});
  input.addEventListener('compositionend',()=>{composing=false;});
  input.addEventListener('keyup',()=>{confirming=false;});
  input.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.isComposing||composing||event.keyCode===229){confirming=true;return;}
    if(event.key==='Escape'){event.preventDefault();close(true);return;}
    const exit=event.ctrlKey&&event.shiftKey&&!event.altKey&&event.code==='KeyJ';
    if(event.key!=='Enter'&&!exit)return;
    event.preventDefault();
    if(confirming||!session)return;
    const {key,owner,initial}=session,value=input.value;
    const current=context();
    if(!enabled()||owner.id!==current?.id||owner.model.source!==current.model?.source){close();return;}
    if(value!==initial){
      if(!commit(owner,key,value)){message();return;}
      invalidate();
    }
    if(key==='title'&&!exit)open('author');else close(true);
  });
  input.addEventListener('input',position);
  input.addEventListener('blur',()=>{if(session)close();});
  document.addEventListener('scroll',position,true);
  window.addEventListener('resize',position);
  return {open,present,reset,invalidate,active:()=>Boolean(session),localize(){
    lastLayout=null;
    if(session){input.placeholder=label(session.key);input.setAttribute('aria-label',label(session.key));}
  },bodyAnchor:(page,x,y)=>{
    if(!enabled()||!buttons.length||!shown?.bottom||shown.page!==page||!context()?.model?.onlyTitle)return false;
    const m=metrics(),w=px(m.width),h=px(m.height);
    return y>shown.bottom&&y<1-px(m.margins.bottom)/h&&x>=px(m.margins.left)/w&&x<=1-px(m.margins.right)/w;
  }};
}
