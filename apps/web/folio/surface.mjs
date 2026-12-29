import {xeEntry} from './xe-entry.mjs';
import {nativeInk} from './native-ink.mjs';
import {measureAt} from './native-layout.mjs';
import {drawMarks} from './paper-marks.mjs';
import {damage,nativeDamage} from './damage.mjs';
import {H,W,PITCH,locate} from './layout.mjs';
import {ink,rawFont} from './type.mjs';
import {bounds} from './model.mjs';

const $=id=>document.getElementById(id);
const box=(el,x,y,w,h)=>{
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
};
export function surface(formulas,metrics,embedded=false){
  const paper=$('paper'),sheets=$('sheets'),stack=$('stack'),cursor=$('cursor'),input=$('input');
  const entry=xeEntry(stack);
  let scale=1,last,zoom=0,blink,sizedPages=0;
  function size(pages){
    const next=zoom||Math.min(1.1,Math.max(.45,(paper.clientWidth-44)/W));
    if(scale===next&&sizedPages===pages)return;
    scale=next;sizedPages=pages;
    const height=pages*PITCH-(PITCH-H);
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
    if(page!==prior?.layout.views?.[sheet]||!prior)box(canvas,page?.left??0,y,w,h);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;prior=null;}
    if(!page&&canvas.native){canvas.native.paint?.cancel();canvas.native=null;prior=null;}
    const interval=page?nativeDamage(sheet,prior,state):damage(sheet,prior,state);
    if(!interval)return;
    const [low,high]=interval;
    const ctx=canvas.getContext('2d');
    // Publish a complete band within this paint task. Use device-aligned
    // edges so the clip does not accumulate partially erased pixel rows.
    ctx.save();
    // The PDF occupies whole backing pixels. Keep selection, text and
    // marks on that same grid, including the rounded last pixel.
    const sx=page&&layout.xe?width/w:ratio,sy=page&&layout.xe?height/h:ratio;
    const first=Math.floor((low-y)*sy),last=Math.min(height,Math.ceil((high-y)*sy));
    ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();
    ctx.rect(0,first,width,last-first);ctx.clip();
    if(page){
      nativeInk(canvas,sheet,ratio,state,first,last,()=>{
        if(canvas.state&&sheets.children[sheet]===canvas)draw(sheet,canvas.state,null);
      },sx,sy);
      if(!marks&&layout.band?.page!==sheet+1){ctx.restore();return;}
    }
    ctx.setTransform(sx,0,0,sy,-sx*(page?.left??0),-sy*y);
    if(!page)ctx.clearRect(0,low-1,W,high-low+2);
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
    for(const line of layout.lines){
      if(page&&!line.local||!visible(line))continue;
      if(line.number){
        ctx.fillStyle='#212221';ctx.font=digits;ctx.textAlign='right';
        ctx.fillText('('+line.number+')',layout.left+layout.width,line.y+line.height/2+6);
        ctx.textAlign='left';
      }
      if(line.marker){
        ctx.fillStyle='#212221';ctx.font=line.marker==='•'?layout.fontSize+'px "KaTeX_Main"':digits;ctx.textAlign='right';
        ctx.fillText(line.marker,line.x-13,line.base);ctx.textAlign='left';
      }
      let boxLeft;
      for(const [index,c] of line.cells.entries()){
        const chosen=a!==b&&c.to>a&&c.from<b&&!(c.atom?.type==='math'&&active===c.atom);
        if(chosen){
          const next=line.cells[index+1];
          const advance=next&&next.from<b&&(!next.atom||next.atom!==active)?next.x-c.x:c.width;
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
        if(!chosen&&c.background){
          ctx.fillStyle=c.background;ctx.fillRect(c.x,c.y,c.width+.3,c.height);
        }
        ctx.fillStyle=c.color??'#202222';
        ink(ctx,c,c.x,line.base+(c.shift||0));
        if(state.preedit&&c.to>state.preedit.from&&c.from<state.preedit.to){
          ctx.fillStyle='#51634a';
          ctx.fillRect(c.x,line.base+c.size*.19,c.width,1.4);
          ctx.fillStyle=c.color??'#202222';
        }
        if(c.strike)ctx.fillRect(c.x,line.base+(c.shift||0)-c.size*.3,c.width,1);
        if(c.box){
          boxLeft??=c.x-(c.boxStart?3:0);
          if(c.boxEnd||c===line.cells.at(-1)){
            ctx.strokeStyle=c.color??'#202222';ctx.lineWidth=.8;
            ctx.strokeRect(boxLeft,line.base-c.size,c.x+c.width-boxLeft,c.size*1.32);
            boxLeft=undefined;
          }
        }
      }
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
  function viewport(scrollTop=paper.scrollTop,height=paper.clientHeight){
    if(!last)return;
    const start=Math.max(0,Math.floor((scrollTop-24)/scale/PITCH)-1);
    const end=Math.min(last.layout.pages-1,Math.floor((scrollTop+height)/scale/PITCH));
    for(const canvas of sheets.children){
      const i=+canvas.dataset.page;
      if(i<start||i>end){
        if(canvas.width)canvas.width=0;
        canvas.native?.paint?.cancel();canvas.state=null;canvas.native=null;
      }else if(!canvas.width||canvas.state!==last||canvas.ratio!==scale*devicePixelRatio){
        draw(i,last,canvas.ratio===scale*devicePixelRatio?canvas.state:null);
        canvas.state=last;canvas.ratio=scale*devicePixelRatio;
      }
    }
  }
  paper.addEventListener('scroll',()=>viewport(),{passive:true});
  function paint(state,reveal=false){
    const previous=last;
    last=state;
    const {layout,selection,source,active,affinity}=state;
    // Shrinking the stack clamps scrollTop before the caret is repainted.
    const priorScroll=layout.pages<previous?.layout.pages?paper.scrollTop:null;
    size(layout.pages);
    const count=layout.waiting&&!layout.views?0:layout.pages;
    while(sheets.children.length>count){
      const canvas=sheets.lastChild;
      canvas.native?.paint?.cancel();canvas.state=null;
      canvas.remove();
    }
    while(sheets.children.length<count){
      const c=document.createElement('canvas');
      c.dataset.page=sheets.children.length;c.width=0;
      box(c,0,sheets.children.length*PITCH,W,H);
      sheets.append(c);
    }
    const [a,b]=bounds(selection);
    const at=locate(layout,state.ime?a:selection.head,affinity);
    const line=at?.line;
    entry.hide();
    if(!line){
      cursor.hidden=true;$('grip').style.display=$('handle').style.display='none';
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
    // Font readiness can move a draft before the first TeX result. Track
    // the visible insertion point through both stages, never a scrolled-away one.
    let anchor;
    if(onPaper&&!active&&a===b&&!cursor.hidden&&previous?.source===source&&
      previous.layout!==layout&&previous.selection===selection&&at.pos===a){
      const top=24+parseFloat(cursor.style.top)*scale;
      const bottom=top+parseFloat(cursor.style.height)*scale;
      const next=24+(line.base-h*.76)*scale;
      const oldStart=priorScroll??scrollTop;
      if(top>=oldStart&&bottom<=oldStart+clientHeight){
        const old=locate(previous.layout,a,previous.affinity);
        // Plain draft lines have no native page number. Compare the
        // sheets in the shared stack before compensating a page break.
        if(old?.pos===a&&(Math.floor(old.line.base/PITCH)!==Math.floor(line.base/PITCH)||
          next<scrollTop||next+h*.94*scale>scrollTop+clientHeight))
          anchor=oldStart+(line.base-old.line.base)*scale;
      }
    }
    const editing=layout.xe&&!active&&!state.math&&(state.ime||layout.inputOnly);
    const x=editing?entry.show(at,state,caretSize,page.left+page.width,scale):at.x;
    box(input,x,line.base-h*.76,1,h);
    if(input.scrollTop)input.scrollTop=0;
    cursor.hidden=!state.ime&&(!!layout.views&&(selection.head<line.from||selection.head>line.to)||a!==b)||
      !onPaper&&!inSource||!!active;
    cursor.classList.toggle('linked',inSource);
    if(!cursor.hidden){
      box(cursor,x,line.base-h*.76,1.5,h*.94);
      if(!blink||blink.playState==='idle')blink=cursor.getAnimations()[0];
      if(blink)blink.currentTime=0;
    }
    const frame=layout.frames.find(f=>f.block===line.block);
    const grip=$('grip');
    grip.style.display=frame&&layout.frames.length>1?'block':'none';
    if(frame)box(grip,frame.x-41,frame.y,26,28);
    const handle=$('handle');
    handle.style.display='none';
    for(const c of layout.objects){
      const node=c.atom;
      if(active===node&&node.type==='image'){
        box(handle,c.x+c.width-6,c.y+c.height-6,13,13);handle.style.display='block';
      }
      if(node.type==='math'){
        const latex=source.slice(node.bodyFrom,node.bodyTo);
        const native=!!layout.views&&!c.local;
        const y=native?c.y+c.ascent-formulas.measure(node,latex,layout.xe&&c.size||layout.fontSize).ascent:c.y;
        formulas.place(node,latex,c.x,y,native);
      }
    }
    formulas.end(layout.inputOnly);
    if(active?.type==='math'&&previous?.active===active&&previous.layout!==layout){
      const old=previous.layout.objects.find(c=>c.atom===active);
      const now=layout.objects.find(c=>c.atom===active);
      if(old&&now&&Math.floor(old.y/PITCH)!==Math.floor(now.y/PITCH)){
        paper.scrollTop=scrollTop+(now.y-old.y)*scale;
        scroll=true;
      }
    }else if(anchor!=null){
      paper.scrollTop=anchor;
      scroll=true;
      const top=24+(line.base-h*.76)*scale-paper.scrollTop;
      reveal=top<0||top+h*.94*scale>clientHeight;
    }
    if(reveal){
      const visible=scroll?paper.scrollTop:scrollTop;
      const start=24+line.y*scale,finish=start+Math.min(line.height*scale,clientHeight/2);
      if(start<visible+8||finish>visible+clientHeight-10){
        paper.scrollTop=Math.max(0,start-clientHeight*.35);
        scroll=true;
      }
      if(x*scale<scrollLeft||x*scale>scrollLeft+clientWidth-8)
        paper.scrollLeft=Math.max(0,x*scale-clientWidth/2);
    }
    viewport(scroll?paper.scrollTop:scrollTop,clientHeight);
  }
  return {paint,entryHit:entry.hit,point(event){
    const r=stack.getBoundingClientRect();
    return {x:(event.clientX-r.x)/scale,y:(event.clientY-r.y)/scale};
  },setZoom(value){
    zoom=value===0?0:embedded?Math.max(.5,Math.min(3,value)):Math.max(.45,Math.min(2,value));
    if(last)paint({...last},true);
  },get scale(){return scale;},get density(){return density();}};
}
