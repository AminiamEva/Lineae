import {sheetSpace,projectY,sourceY} from './page-space.mjs';
import {xeEntry} from './xe-entry.mjs';
import {imageHandles} from './image-resize.mjs';
import {nativeInk} from './native-ink.mjs';
import {measureAt} from './native-layout.mjs';
import {drawMarks} from './paper-marks.mjs';
import {damage,nativeDamage} from './damage.mjs';
import {H,W,PITCH,locate,writeMarkSize} from './layout.mjs';
import {textInk,rawFont} from './type.mjs';
import {intersectsSelection,bounds} from './model.mjs';
import {columnFrame} from './table-resize.mjs';

const $=id=>document.getElementById(id);
const box=(el,x,y,w,h)=>{
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
};
// The source row is on another sheet. Its text may change while the
// continuation's body, rules and column widths all remain identical.
function headerDamage(interval,old,head){
  if(old===head||old&&head&&old.top===head.top&&old.lines.length===head.lines.length&&
      old.lines.every((l,i)=>l.row===head.lines[i].row&&l.x===head.lines[i].x&&
        l.y-old.origin===head.lines[i].y-head.origin))return interval;
  let [low,high]=interval??[Infinity,-Infinity];
  for(const h of [old,head])if(h){
    low=Math.min(low,Math.floor(h.top)-5);
    high=Math.max(high,Math.ceil(h.top+h.height)+5);
  }
  return [low,high];
}
export function surface(formulas,metrics,embedded=false,spaceOptions){
  const paper=$('paper'),sheets=$('sheets'),stack=$('stack'),cursor=$('cursor'),input=$('input');
  const entry=xeEntry(stack);
  let compact=!!spaceOptions?.compact,space={top:0,pitch:PITCH};
  const displayY=y=>projectY(space,y);
  const handles=imageHandles($('handle'),(el,x,y,w,h)=>box(el,x,displayY(y),w,h));
  const gaps=document.createElement('div');
  gaps.className='paper-gaps';
  if(spaceOptions)stack.append(gaps);
  const seam=i=>(i+1)*space.pitch-(compact?0:(PITCH-H)/2);
  function setCompact(value,index){
    if(!spaceOptions||compact===value)return;
    const old=index!=null?seam(index)*scale-paper.scrollTop:undefined;
    compact=value;
    if(last)paint({...last},index==null);
    if(index!=null)paper.scrollTop=seam(index)*scale-old;
  }
  function toggle(e){
    if(e.type==='click'&&e.detail!==0||e.target.parentNode!==gaps)return;
    e.preventDefault();
    setCompact(!compact,Number(e.target.dataset.index));
    spaceOptions.changed(compact);
  }
  gaps.addEventListener('mousedown',e=>e.preventDefault());
  gaps.addEventListener('click',toggle);
  gaps.addEventListener('dblclick',toggle);
  function projectSheets(){
    stack.toggleAttribute('data-compact',compact);
    while(gaps.children.length>=sheets.children.length&&gaps.lastChild)gaps.lastChild.remove();
    for(let i=0;i<sheets.children.length;i++){
      const canvas=sheets.children[i],dy=displayY(i*PITCH)-i*PITCH;
      canvas.style.setProperty('--paper-bottom',compact?((i+1)*space.pitch)+'px':'');
      canvas.style.translate=compact?'0 '+dy+'px':'';
      canvas.style.clipPath=compact?'inset('+space.top+'px 0 max(0px, 100% - '+(space.top+space.pitch)+'px))':'';
      if(i+1===sheets.children.length)break;
      let button=gaps.children[i];
      if(!button){
        button=document.createElement('button');
        button.className='paper-page-gap';button.type='button';button.dataset.index=i;
        gaps.append(button);
      }
      button.style.top=seam(i)+'px';
      button.title=compact?spaceOptions.t('Double-click to show page margins','双击显示页间空白'):
        spaceOptions.t('Double-click to hide page margins','双击隐藏页间空白');
      button.setAttribute('aria-label',compact?spaceOptions.t('Show page margins','显示页间空白'):
        spaceOptions.t('Hide page margins','隐藏页间空白'));
    }
  }
  let scale=1,last,zoom=0,blink,sizedPages=0;
  function size(pages,changed){
    const next=zoom||Math.min(1.1,Math.max(.45,(paper.clientWidth-44)/W));
    if(scale===next&&sizedPages===pages&&!changed)return;
    scale=next;sizedPages=pages;
    const height=pages*space.pitch-(compact?0:PITCH-H);
    box(stack,0,0,W,height);
    stack.style.transform='scale('+scale+')';
    $('space').style.width=(W*scale)+'px';
    $('space').style.height=(height*scale)+'px';
    if(!embedded){
      $('ratio').textContent=Math.round(scale*100)+'%';
      $('level').value=Math.round(scale*100);
    }
  }
  const density=()=>Math.min(3,Math.max(1.5,scale*devicePixelRatio));
  function draw(sheet,state,prior){
    const {layout,selection,active,marks}=state;
    const [a,b]=bounds(selection);
    const y=sheet*PITCH;
    const canvas=sheets.children[sheet];
    const ratio=density();
    const page=layout.views?.[sheet],w=page?.width??W,h=page?.height??H;
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio);
    // The browser scales the whole integer bitmap back into the fractional
    // page box. Invert that mapping on each axis, including partial paints.
    const sx=width/w,sy=height/h;
    if(page!==prior?.layout.views?.[sheet]||!prior)box(canvas,page?.left??0,y,w,h);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;prior=null;}
    if(!page&&canvas.native){canvas.native.paint?.cancel();canvas.native=null;prior=null;}
    const head=!page&&layout.tableHeads?.get(sheet);
    const interval=page?nativeDamage(sheet,prior,state):
      headerDamage(damage(sheet,prior,state),prior?.layout.tableHeads?.get(sheet),head);
    if(!interval)return;
    const [low,high]=interval;
    const ctx=canvas.getContext('2d');
    // Publish a complete band within this paint task. Use device-aligned
    // edges so the clip does not accumulate partially erased pixel rows.
    ctx.save();
    const first=Math.floor((low-y)*sy),last=Math.min(height,Math.ceil((high-y)*sy));
    ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();
    ctx.rect(0,first,width,last-first);ctx.clip();
    if(page){
      nativeInk(canvas,sheet,sx,sy,state,first,last,()=>{
        if(canvas.state&&sheets.children[sheet]===canvas)draw(sheet,canvas.state,null);
      });
      if(!marks&&!selection.grid&&layout.band?.page!==sheet+1){ctx.restore();return;}
    }
    ctx.setTransform(sx,0,0,sy,-sx*(page?.left??0),-sy*y);
    if(!page)ctx.clearRect(0,low-1,W,high-low+2);
    if(selection.grid){
      // The enclosing TeX range includes cells outside the rectangle.
      // Paint each selected cell's measured box once, including blank cells.
      ctx.save();ctx.beginPath();
      for(const area of layout.areas){
        if(area.y<y||area.y>=y+h||!selection.grid.starts.has(area.part?.bodyFrom))continue;
        const {x,width}=columnFrame(area,layout);
        ctx.rect(x,area.y,Math.max(2,width),area.height);
      }
      if(page)ctx.globalCompositeOperation='multiply';
      ctx.fillStyle='#d6e6cf';ctx.fill();ctx.restore();
    }
    ctx.fillStyle='#929695';
    const digits=layout.fontSize+'px "Lineae Roman '+(layout.fontSize>=15.5?12:10)+'", "KaTeX_Main"';
    ctx.font=digits;
    ctx.textAlign='center';
    if(!page)ctx.fillText(String(sheet+1),W/2,y+H-32);
    ctx.textAlign='left';
    for(const row of layout.rules){
      if(row.y<y||row.y>=y+H||row.y>high+2||row.y+row.height<low-2)continue;
      const guides=marks||row.from<=selection.head&&selection.head<=row.to;
      const rule=(x1,y1,x2,y2,kind)=>{
        if(!kind&&!guides)return;
        ctx.strokeStyle=kind?'#292d2b':'#d4d8d7';
        ctx.lineWidth=kind==='toprule'||kind==='bottomrule'?1.4:kind?.85:.7;
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
      };
      const first=row.edges[0],last=row.edges.at(-1),bottom=row.y+row.height;
      row.edges.forEach((x,i)=>rule(x,row.y,x,bottom,row.bars[i]));
      rule(first,row.y,last,row.y,row.top);
      rule(first,bottom,last,bottom,row.bottom);
    }
    const visible=line=>line.y>=y&&line.y<y+H&&line.y<=high+6&&line.y+line.height>=low-6;
    function drawLine(line,copy=false){
      // Only the transient local row is decorated here. On a completed
      // page TeX has already painted the complete paragraph box.
      if(line.decoration){
        const {x,width,first,last}=line.decoration,{shading,border}=line.part.paragraphAttrs;
        if(shading){
          ctx.fillStyle=shading;
          ctx.fillRect(x,line.y,width,line.height);
        }
        if(border){
          ctx.strokeStyle='#202222';ctx.lineWidth=.6;
          ctx.beginPath();
          for(const edge of [x,x+width]){
            ctx.moveTo(edge,line.y);ctx.lineTo(edge,line.y+line.height);
          }
          if(first){ctx.moveTo(x,line.y);ctx.lineTo(x+width,line.y);}
          if(last){ctx.moveTo(x,line.y+line.height);ctx.lineTo(x+width,line.y+line.height);}
          ctx.stroke();
        }
      }
      if(line.number){
        ctx.fillStyle='#212221';ctx.font=digits;ctx.textAlign='right';
        ctx.fillText('('+line.number+')',layout.left+layout.width,line.y+line.height/2+6);
        ctx.textAlign='left';
      }
      if(line.marker){
        ctx.fillStyle='#212221';ctx.font=line.marker==='•'?layout.fontSize+'px "KaTeX_Main"':digits;ctx.textAlign='right';
        ctx.fillText(line.marker,line.x-13,line.base);ctx.textAlign='left';
      }
      if(!copy&&!line.cells.length&&line.part?.runs&&line.block?.type!=='table'&&intersectsSelection(selection,line)){
        ctx.fillStyle='#d6e6cf';
        ctx.fillRect(line.stops[0].x,line.y,Math.min(12,line.height*.55),line.height);
      }
      let boxLeft;
      for(const [index,c] of line.cells.entries()){
        const chosen=!copy&&!selection.grid&&intersectsSelection(selection,c)&&!(c.atom?.type==='math'&&active===c.atom);
        if(chosen){
          const next=line.cells[index+1];
          const advance=next&&intersectsSelection(selection,next)&&(!next.atom||next.atom!==active)?next.x-c.x:c.width;
          ctx.fillStyle='#d6e6cf';
          ctx.fillRect(c.x,line.y,Math.max(c.width+.3,advance+.3,2),line.height);
        }
        if(c.atom){
          const node=c.atom;
          if(node.type==='rule'){
            ctx.fillStyle='#393b3d';ctx.fillRect(c.x,c.y+c.height/2,c.width,1);continue;
          }
          if(node.type==='math')continue;
          const image=node.type==='image'&&metrics.loaded(node.path);
          if(image)ctx.drawImage(image,c.x,c.y,c.width,c.height);
          else if(c.code){
            ctx.fillStyle=chosen?'#d6e6cf':'#f0f1f1';
            ctx.fillRect(c.x,c.y,c.width,c.height);
            ctx.font=rawFont;
            ctx.fillStyle='#50565a';
            ctx.save();ctx.beginPath();ctx.rect(c.x+8,c.y+4,c.width-16,c.height-8);ctx.clip();
            const count=Math.floor((c.height-12)/18);
            c.code.slice(0,count).forEach((row,i)=>ctx.fillText(
              i===count-1&&c.code.length>count?'…':row.replaceAll('\t','    '),c.x+10,c.y+21+18*i));
            ctx.restore();
          }else if(!chosen){
            // Leave unknown TeX atomic. Do not print its source as a label.
            ctx.fillStyle='#e7e9e6';
            ctx.fillRect(c.x,c.y+2,c.width,Math.max(1,c.height-4));
          }
          if(chosen||active===node){
            ctx.strokeStyle='#576c4d';ctx.lineWidth=1.6;
            ctx.strokeRect(c.x,c.y,c.width,c.height);
          }
          continue;
        }
        textInk(ctx,c,line,copy?null:state.preedit,chosen);
        if(c.box){
          boxLeft??=c.x-(c.boxStart?(c.pad??3):0);
          if(c.boxEnd||c===line.cells.at(-1)){
            ctx.strokeStyle=c.color??'#202222';ctx.lineWidth=.8;
            ctx.strokeRect(boxLeft,line.base-c.size,c.x+c.width-boxLeft,c.size*1.32);
            boxLeft=undefined;
          }
        }
      }
    }
      for(const line of layout.lines){
        if(!visible(line))continue;
        if(!page||line.local)drawLine(line);
        if(layout.inputOnly||!line.hasObject&&!line.atoms?.length)continue;
        for(const cell of line.atoms??line.cells){
          if(!cell.atom?.writeMark)continue;
          const size=writeMarkSize(cell),x=cell.x-size/2;
          ctx.strokeStyle=ctx.fillStyle='#929895';ctx.lineWidth=1;
          if(a===cell.from&&b===cell.to)ctx.fillRect(x,cell.y,size,size);
          ctx.beginPath();
          ctx.moveTo(x,cell.y);ctx.lineTo(x,cell.y+size);
          ctx.lineTo(x+size,cell.y+size);ctx.lineTo(x+size,cell.y);ctx.stroke();
        }
      }
    if(head&&head.top<=high+6&&head.top+head.height>=low-6){
      ctx.save();ctx.translate(0,head.top-head.origin);
      for(const line of head.lines)drawLine(line,true);
      ctx.restore();
    }
      // Keep marks above selection fills on both the local and the TeX layer.
    if(marks&&!layout.inputOnly)for(const [i,line] of layout.lines.entries()){
      if(!visible(line))continue;
      const first=layout.lines[i-1]?.part!==line.part;
      const last=layout.lines[i+1]?.part!==line.part;
      const column=page&&!line.local?first&&measureAt(page,line)?.x:layout.left;
      drawMarks(ctx,line,{first,last,column,size:layout.fontSize*(page?.scale??1),source:state.source});
    }
    ctx.restore();
  }
  // Only canvases that were in the last visible interval can own ink or
  // an in-flight page render. Do not revisit inactive sheets on each key.
  let firstVisible=0,lastVisible=-1;
  function pageRange(count,scrollTop=paper.scrollTop,height=paper.clientHeight){
    const start=Math.min(count-1,Math.max(0,Math.floor((scrollTop-24)/scale/space.pitch)));
    const end=Math.min(count-1,Math.floor((scrollTop+height-24)/scale/space.pitch));
    return {first:Math.max(0,start-1),last:Math.min(count-1,end+1)};
  }
  function release(canvas){
    canvas.request=null;
    canvas.resident?.release?.();
    canvas.resident=null;
    canvas.native?.paint?.cancel();canvas.state=null;canvas.native=null;
  }
  function viewport(scrollTop=paper.scrollTop,height=paper.clientHeight){
    if(!last)return;
    const {first:start,last:end}=pageRange(last.layout.pages,scrollTop,height);
    const count=sheets.children.length;
    for(let i=firstVisible;i<=lastVisible&&i<count;i++){
      if(i>=start&&i<=end)continue;
      const canvas=sheets.children[i];
      if(canvas.width)canvas.width=0;
      release(canvas);
    }
    firstVisible=start;
    lastVisible=Math.min(count-1,end);
    for(let i=start;i<=lastVisible;i++){
      const canvas=sheets.children[i];
      const page=last.layout.views?.[i];
      if(canvas.resident!==page){
        if(canvas.resident?.release)release(canvas);
        canvas.resident=page;
      }
      if(page?.ready===false){
        if(canvas.request!==page&&!page.error){
          canvas.request=page;
          page.load().then(()=>{
            if(canvas.request!==page)return;
            canvas.request=null;
            if(page.ready)viewport();
          },error=>{
            if(canvas.request!==page)return;
            canvas.request=null;
            canvas.width=0;
            window.reportError(error);
          });
        }
        continue;
      }
      if(!canvas.width||canvas.state!==last||canvas.ratio!==scale*devicePixelRatio){
        draw(i,last,canvas.ratio===scale*devicePixelRatio?canvas.state:null);
        canvas.state=last;canvas.ratio=scale*devicePixelRatio;
      }
    }
  }
  paper.addEventListener('scroll',()=>viewport(),{passive:true});
  function paint(state,reveal=false){
    const previous=last;
    const cache=state.layout.views?.[0]?.cache,old=previous?.layout.views?.[0]?.cache;
    if(old!==cache){old?.unmount();cache?.mount();}
    last=state;
    const {layout,selection,source,active,affinity}=state;
    // Shrinking the stack clamps scrollTop before the caret is repainted.
    const priorScroll=layout.pages<previous?.layout.pages?paper.scrollTop:null;
    const priorSpace=space;
    if(layout!==previous?.layout||compact!==(space.pitch!==PITCH))space=sheetSpace(layout,compact);
    const changed=priorSpace.top!==space.top||priorSpace.pitch!==space.pitch;
    size(layout.pages,changed);
    const count=layout.waiting&&!layout.views?0:layout.pages;
    const project=spaceOptions&&(changed||count!==sheets.children.length);
    while(sheets.children.length>count){
      const canvas=sheets.lastChild;
      release(canvas);
      canvas.remove();
    }
    while(sheets.children.length<count){
      const c=document.createElement('canvas');
      c.dataset.page=sheets.children.length;c.width=0;
      box(c,0,sheets.children.length*PITCH,W,H);
      sheets.append(c);
    }
    if(project)projectSheets();
    const [a,b]=bounds(selection);
    const at=locate(layout,state.ime?a:selection.head,affinity);
    const line=at?.line;
    entry.hide();
    if(!line){
      cursor.hidden=true;$('grip').style.display='none';if(!layout.xe)handles();
      formulas.end(layout.inputOnly);viewport();return;
    }
    // TeX reports ink height, drafts include leading. Use the font em on
    // the same baseline in both so a candidate never jumps as ink changes.
    // Read the viewport together before positioning the input and math
    // fields. Only a real scroll needs the browser's clamped result.
    const {scrollTop,scrollLeft,clientWidth,clientHeight}=paper;
    let scroll=false;
    const page=layout.views?.[line.page-1];
    const em=layout.fontSize*(page?.scale??1);
    const caretSize=page&&!layout.xe?em:line.cells.find(c=>c.from<=at.pos&&at.pos<=c.to)?.size||line.size||em;
    const h=caretSize*1.18;
    input.style.fontSize=caretSize+'px';
    const onPaper=document.activeElement===input;
    const inSource=document.activeElement?.classList.contains('cm-content');
    if(inSource&&at.pos!==selection.head)reveal=false;
    // Font readiness can move a draft before the first TeX result. Track
    // the visible insertion point through both stages, never a scrolled-away one.
    let anchor;
    if(onPaper&&!active&&a===b&&!cursor.hidden&&previous?.source===source&&
      previous.layout!==layout&&previous.selection===selection&&at.pos===a){
      const top=24+parseFloat(cursor.style.top)*scale;
      const bottom=top+parseFloat(cursor.style.height)*scale;
      const next=24+(displayY(line.base)-h*.76)*scale;
      const oldStart=priorScroll??scrollTop;
      if(top>=oldStart&&bottom<=oldStart+clientHeight){
        const old=locate(previous.layout,a,previous.affinity);
        // Even a same-page reflow can move the line under the pointer.
        // Keep the top of a document pinned until scrolling is necessary.
        if(old?.pos===a){
          const shift=(displayY(line.base)-projectY(priorSpace,old.line.base))*scale;
          if(oldStart>0&&Math.abs(shift)>=1||next<scrollTop||next+h*.94*scale>scrollTop+clientHeight)
            anchor=oldStart+shift;
        }
      }
    }
    const editing=layout.xe&&!active&&!state.math&&(state.ime||layout.inputOnly);
    const x=editing?entry.show(at,state,caretSize,page.left+page.width,scale):at.x;
    box(input,x,displayY(line.base)-h*.76,1,h);
    if(input.scrollTop)input.scrollTop=0;
    cursor.hidden=!state.ime&&(!!layout.views&&(selection.head<line.from||selection.head>line.to)||a!==b)||
      !onPaper&&!inSource||inSource&&at.pos!==selection.head||!!active;
    cursor.classList.toggle('linked',inSource);
    if(!cursor.hidden){
      box(cursor,x,displayY(line.base)-h*.76,1.5,h*.94);
      if(!blink||blink.playState==='idle')blink=cursor.getAnimations()[0];
      if(blink)blink.currentTime=0;
    }
    const frame=!embedded&&layout.frames.find(f=>f.block===line.block);
    const grip=$('grip');
    grip.style.display=frame&&layout.frames.length>1?'block':'none';
    if(frame)box(grip,frame.x-41,displayY(frame.y),26,28);
    let picture;
    for(const c of layout.objects){
      const node=c.atom;
      if(active===node&&node.type==='image')picture=c;
      if(node.type==='math'){
        const latex=source.slice(node.bodyFrom,node.bodyTo);
        const native=!!layout.views&&!c.local;
        const y=native?c.y+c.ascent-formulas.measure(node,latex,layout.xe&&c.size||layout.fontSize).ascent:c.y;
        formulas.place(node,latex,c.x,displayY(y),native,c.maxWidth);
      }
    }
    if(!layout.xe)handles(picture);
    formulas.end(layout.inputOnly);
    if(active?.type==='math'&&previous?.active===active&&previous.layout!==layout){
      const old=previous.layout.objects.find(c=>c.atom===active);
      const now=layout.objects.find(c=>c.atom===active);
      if(old&&now&&Math.floor(old.y/PITCH)!==Math.floor(now.y/PITCH)){
        paper.scrollTop=scrollTop+(displayY(now.y)-projectY(priorSpace,old.y))*scale;
        scroll=true;
      }
    }else if(anchor!=null){
      paper.scrollTop=anchor;
      scroll=true;
      const top=24+(displayY(line.base)-h*.76)*scale-paper.scrollTop;
      reveal=top<0||top+h*.94*scale>clientHeight;
    }
    if(reveal){
      const visible=scroll?paper.scrollTop:scrollTop;
      const start=24+displayY(line.y)*scale,finish=start+Math.min(line.height*scale,clientHeight/2);
      if(start<visible+8||finish>visible+clientHeight-10){
        paper.scrollTop=Math.max(0,start-clientHeight*.35);
        scroll=true;
      }
      if(x*scale<scrollLeft||x*scale>scrollLeft+clientWidth-8)
        paper.scrollLeft=Math.max(0,x*scale-clientWidth/2);
    }
    viewport(scroll?paper.scrollTop:scrollTop,clientHeight);
  }
  return {paint,pageRange,entryHit:entry.hit,setCompact,displayY,pageStep(y,direction){
    const step=Math.max(1,paper.clientHeight-48)/scale;
    return sourceY(space,displayY(y)+direction*step);
  },point(event){
    const r=stack.getBoundingClientRect();
    return {x:(event.clientX-r.x)/scale,y:sourceY(space,(event.clientY-r.y)/scale)};
  },setZoom(value){
    zoom=value===0?0:embedded?Math.max(.5,Math.min(3,value)):Math.max(.45,Math.min(2,value));
    if(last)paint({...last},true);
  },get scale(){return scale;},get density(){return density();}};
}
