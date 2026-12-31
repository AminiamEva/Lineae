import {previewStop} from './pending-ink.mjs';
import {resizePlan} from './image-drag.mjs';
import {nativeInk,shadeStale} from './native-ink.mjs';
import {measureAt} from './native-geometry.mjs';
import {drawMarks} from './paper-marks.mjs';
import {damage} from './damage.mjs';
import {H,W,PITCH,locate} from './layout.mjs';
import {ink,rawFont} from './type.mjs';
import {bounds} from './model.mjs';

const $=id=>document.getElementById(id);
const box=(el,x,y,w,h)=>{
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
};
// Resolve an already source-owned drawing only. Never infer ownership
// from pixels or scan other pages. This also works on lazy PDF pages.
function measureDrawings(canvas,layout,page,sheet,ratio){
  if(page.ready===false||layout.veil)return;
  for(const line of layout.lines){
    if(!line.block.tikzSource||line.part!==line.block||line.page!==sheet+1||line.vectorMeasured)continue;
    const [cell]=line.cells;
    if(cell?.atom!==line.block)continue;
    const x=Math.max(0,Math.floor((cell.x-page.left)*ratio));
    const y=Math.max(0,Math.floor((cell.y-page.top)*ratio));
    const w=Math.min(canvas.width-x,Math.ceil(cell.width*ratio));
    const h=Math.min(canvas.height-y,Math.ceil(cell.height*ratio));
    if(w<=0||h<=0||w*h>16000000)continue;
    const pixels=canvas.getContext('2d').getImageData(x,y,w,h).data;
    let left=w,right=-1;
    for(let i=0;i<pixels.length;i+=4){
      if(!pixels[i+3]||pixels[i]>=248&&pixels[i+1]>=248&&pixels[i+2]>=248)continue;
      const col=(i/4)%w;
      left=Math.min(left,col);right=Math.max(right,col);
    }
    if(right<left)continue;
    line.vectorMeasured=true;
    cell.x=line.x=page.left+(x+left)/ratio;
    cell.width=line.width=(right-left+1)/ratio;
    line.stops[0].x=line.x;
    line.stops.at(-1).x=line.x+line.width;
  }
}

export function surface(formulas,metrics,embedded=false,onPageReady=()=>{}){
  const paper=$('paper'),sheets=$('sheets'),stack=$('stack'),cursor=$('cursor'),input=$('input');
  const handles=['nw','n','ne','e','se','s','sw','w'].map(dir=>{
    const h=dir==='se'?$('handle'):document.createElement('button');
    h.type='button';
    h.className='resize-handle';
    h.dataset.direction=dir;
    h.style.cursor=dir+'-resize';
    if(dir!=='se'){
      h.setAttribute('aria-label','Resize image '+dir);
      stack.append(h);
    }
    return h;
  });
  function placeHandles(obj){
    for(const h of handles){
      h.style.display=obj?'block':'none';
      if(!obj)continue;
      const dir=h.dataset.direction;
      const x=dir.includes('w')?0:dir.includes('e')?1:.5;
      const y=dir.includes('n')?0:dir.includes('s')?1:.5;
      box(h,obj.x+obj.width*x-6,obj.y+obj.height*y-6,13,13);
    }
  }
  const overlays=document.createElement('div');
  overlays.id='interactions';
  overlays.setAttribute('aria-hidden','true');
  sheets.after(overlays);
  const draft=document.createElement('div');
  draft.className='typing-context';
  draft.setAttribute('aria-hidden','true');
  draft.hidden=true;
  stack.append(draft);
  let scale=1,last,zoom=0;
  function size(pages){
    scale=zoom||Math.min(1.1,Math.max(.45,(paper.clientWidth-44)/W));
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
  function draw(sheet,state,prior){
    const {layout,selection,active,marks}=state;
    const [a,b]=bounds(selection);
    const y=sheet*PITCH;
    const canvas=sheets.children[sheet];
    const ratio=Math.min(3,Math.max(1.5,scale*devicePixelRatio));
    const page=layout.views?.[sheet],w=page?.width??W,h=page?.height??H;
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio);
    if(page!==prior?.layout.views?.[sheet]||!prior)box(canvas,page?.left??0,y,w,h);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;prior=null;}
    const overlay=overlays.children[sheet];
    if(page){
      if(!prior||page!==prior.layout.views?.[sheet])box(overlay,page.left,y,w,h);
      if(overlay.width!==width||overlay.height!==height){
        overlay.width=width;overlay.height=height;
      }
      if(nativeInk(canvas,overlay,sheet,ratio,state,prior)===false)return;
      measureDrawings(canvas,layout,page,sheet,ratio);
      if(layout.held||!layout.veil&&!marks)return;
    }else if(canvas.native){overlay.width=0;canvas.native=null;prior=null;}
    const interval=page?[y,y+H]:damage(sheet,prior,state);
    if(!interval)return;
    const [low,high]=interval;
    const ctx=(page?overlay:canvas).getContext('2d');
    // Publish a complete band within this paint task. Use device-aligned
    // edges so the clip does not accumulate partially erased pixel rows.
    ctx.save();
    const first=Math.floor((low-y)*ratio),last=Math.ceil((high-y)*ratio);
    ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();
    ctx.rect(0,first,width,last-first);ctx.clip();
    ctx.setTransform(ratio,0,0,ratio,-ratio*(page?.left??0),-ratio*y);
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
      for(const c of line.cells){
        const chosen=a!==b&&c.to>a&&c.from<b&&!(c.atom?.type==='math'&&active===c.atom);
        if(chosen){
          ctx.fillStyle='#d6e6cf';
          ctx.fillRect(c.x,line.y,Math.max(c.width+.3,2),line.height);
        }
        if(c.atom){
          const node=c.atom;
          if(node.type==='rule'){
            ctx.fillStyle='#393b3d';ctx.fillRect(c.x,c.y+c.height/2,c.width,1);continue;
          }
          const box=layout.veil?.boxes.get(node);
          if(node.type==='math'&&(!box||box.page!==sheet+1||node===active))continue;
          if(box){
            const original=sheets.children[box.page-1],view=layout.views[box.page-1];
            if(box.width&&original?.native?.view===view){
              const k=original.native.ratio;
              ctx.drawImage(original,(box.x-view.left)*k,(box.y-view.top)*k,box.width*k,box.height*k,
                c.x,c.y,c.width,c.height);
            }
            continue;
          }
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
    if(marks&&!layout.held)for(const [i,line] of layout.lines.entries()){
      if(!visible(line))continue;
      const first=layout.lines[i-1]?.part!==line.part;
      const last=layout.lines[i+1]?.part!==line.part;
      const column=page&&!line.local?first&&measureAt(page,line)?.x:layout.left;
      drawMarks(ctx,line,{first,last,column,size:layout.fontSize*(page?.scale??1),source:state.source});
    }
    ctx.restore();
  }
  function windowRange(count){
    const first=Math.min(count-1,Math.max(0,Math.floor((paper.scrollTop-24)/scale/PITCH)));
    const bottom=Math.floor((paper.scrollTop+paper.clientHeight-24)/scale/PITCH);
    const last=Math.min(count-1,Math.max(first,bottom));
    return {first,last,start:Math.max(0,first-1),end:Math.min(count-1,last+1)};
  }
  function release(canvas){
    showRendering(canvas,null,null);
    canvas.request=null;
    canvas.resident?.release?.();
    canvas.resident=null;
    canvas.notice?.remove();canvas.notice=null;
    canvas.state=null;canvas.native=null;
    if(canvas.width)canvas.width=0;
    const overlay=overlays.children[+canvas.dataset.page];
    if(overlay?.width)overlay.width=0;
  }
  function pendingPage(canvas,page,live){
    if(!live){
      const notice=canvas.notice??=document.createElement('div');
      notice.className='loading-sheet';
      notice.textContent=page.error?'PDF page unavailable':'Rendering…';
      box(notice,page.left,page.top,page.width,page.height);
      if(!notice.isConnected)stack.append(notice);
    }
    if(canvas.request||page.error)return;
    const request=canvas.request=page.load();
    const finish=()=>{
      if(canvas.request!==request)return;
      canvas.request=null;
      if(canvas.native?.cold)canvas.state=null;
      viewport();
      if(page.ready)onPageReady();
    };
    request.then(finish,finish);
  }
  function showRendering(canvas,page,text){
    const number=+canvas.dataset.page+1;
    const preview=page&&last.layout.preview;
    const strip=preview?.page===number&&preview.bounds;
    const downstream=preview&&number>preview.page;
    if(!text&&!strip&&!downstream){
      canvas.cover?.remove();canvas.cover=null;
      return;
    }
    const cover=canvas.cover??=document.createElement('div');
    cover.className='rendering-sheet';
    // Shade downstream ink only. The live paragraph and all earlier
    // baselines stay at full contrast, with no translation of the footer.
    // Even when a macro precludes local composition, the verified
    // keyboard anchor and its IME must remain visible past the deadline.
    const typing=last.layout.typing;
    const keep=typing?.page===number?typing.y+typing.height-page.top:0;
    const start=Math.min(page.height,Math.ceil(Math.max(0,keep,strip?.finish||0)));
    cover.classList.toggle('has-preview',start>0);
    cover.textContent=text||'';
    cover.setAttribute('role','status');
    box(cover,page.left,page.top+start,page.width,page.height-start);
    if(!cover.isConnected)stack.append(cover);
  }
  function viewport(){
    if(!last)return;
    const {start,end}=windowRange(last.layout.pages);
    for(const canvas of sheets.children){
      const i=+canvas.dataset.page;
      const page=last.layout.views?.[i];
      if(i<start||i>end){
        if(canvas.width||canvas.resident)release(canvas);
        // The viewport may have moved while a replacement PDF was staged.
        if(page?.ready)page.release();
        continue;
      }
      if(canvas.resident!==page){
        if(canvas.resident?.release||canvas.request)release(canvas);
        canvas.resident=page;
      }
      showRendering(canvas,page,page&&(i+1>=last.layout.lockedFrom||last.layout.waiting?.has(i+1))&&last.layout.notice);
      if(page?.ready===false){
        const live=last.layout.veil&&last.layout.lines.some(l=>l.local&&l.page===i+1);
        pendingPage(canvas,page,live);
        if(!live)continue;
      }
      if(canvas.notice){canvas.notice.remove();canvas.notice=null;}
      if(!canvas.width||canvas.state!==last){
        draw(i,last,canvas.ratio===scale*devicePixelRatio?canvas.state:null);
        canvas.state=last;canvas.ratio=scale*devicePixelRatio;
      }
    }
  }
  paper.addEventListener('scroll',viewport,{passive:true});
  function paint(state,reveal=false){
    const previous=last;
    const cache=state.layout.views?.[0]?.cache,old=previous?.layout.views?.[0]?.cache;
    if(old!==cache){old?.unmount();cache?.mount();}
    last=state;
    const {layout,selection,source,active,affinity}=state;
    size(layout.pages);
    const count=layout.pages;
    while(sheets.children.length>count){
      release(sheets.lastChild);sheets.lastChild.remove();overlays.lastChild.remove();
    }
    while(sheets.children.length<count){
      const c=document.createElement('canvas');
      c.dataset.page=sheets.children.length;c.width=0;
      box(c,0,sheets.children.length*PITCH,W,H);
      sheets.append(c);
      const overlay=document.createElement('canvas');
      overlay.width=0;
      overlays.append(overlay);
    }
    const [a,b]=bounds(selection);
    formulas.startPlacement();
    const at=previewStop(layout,selection.head,affinity)??locate(layout,selection.head,affinity);
    draft.hidden=true;
    const line=at?.line;
    if(!line){
      cursor.hidden=true;$('grip').style.display='none';placeHandles(null);
      formulas.end();viewport();return;
    }
    // TeX reports ink height, drafts include leading. Use the font em on
    // the same baseline in both so a candidate never jumps as ink changes.
    const page=layout.views?.[line.page-1];
    const em=layout.fontSize*(page?.scale??1);
    const caretSize=page?em:line.cells.find(c=>c.from<=at.pos&&at.pos<=c.to)?.size??em;
    const h=caretSize*1.18;
    input.style.fontSize=caretSize+'px';
    box(input,at.x,line.base-h*.76,1,h);
    if(input.scrollTop)input.scrollTop=0;
    const onPaper=document.activeElement===input;
    if(onPaper&&layout.showContext&&layout.context&&layout.typing===line&&
       selection.head===line.stops[0].pos&&a===b&&!active&&page){
      // A short read-only echo above the original baseline leaves the
      // raster intact, including adjacent formulas and downstream tables.
      const {before,after}=layout.context;
      const left=document.createElement('span'),right=document.createElement('span');
      left.textContent=before;right.textContent=after;
      draft.replaceChildren(left,right);
      draft.hidden=false;
      draft.style.fontSize=em+'px';
      const width=Math.min(page.width-16,em*25);
      draft.style.maxWidth=width+'px';
      draft.style.left=Math.max(page.left+8,Math.min(at.x-em*10,page.left+page.width-width-8))+'px';
      draft.style.top=(line.y-page.top>em*2.6?line.y-em*2.4:line.base+em*.6)+'px';
    }
    const inSource=document.activeElement?.classList.contains('cm-content');
    cursor.hidden=!!layout.views&&(selection.head<line.from||selection.head>line.to)||a!==b||!onPaper&&!inSource||!!active;
    cursor.classList.toggle('linked',inSource);
    if(!cursor.hidden){
      box(cursor,at.x,line.base-h*.76,1.5,h*.94);
      cursor.getAnimations().forEach(anim=>anim.currentTime=0);
    }
    const frame=layout.frames.find(f=>f.block===line.block);
    const grip=$('grip');
    grip.style.display=frame&&layout.frames.length>1?'block':'none';
    if(frame)box(grip,frame.x-41,frame.y,26,28);
    placeHandles(null);
    if(!layout.held)for(const c of layout.objects){
      const node=c.atom;
      if(active===node&&node.type==='image'){
        placeHandles(c);
      }
      if(node.type==='math'){
        const latex=source.slice(node.bodyFrom,node.bodyTo);
        const box=layout.veil?.boxes.get(node);
        const native=!!layout.views&&(!c.local||box&&c.y>=layout.views[box.page-1].top&&
          c.y<layout.views[box.page-1].top+layout.views[box.page-1].height);
        const selected=a!==b&&active!==node&&c.to>a&&c.from<b;
        if(native)formulas.nativePosition(node,latex,c.x,c.y+c.ascent,layout.fontSize,selected);
        else formulas.place(node,latex,c.x,c.y,selected);
      }
    }
    formulas.end();
    if(active?.type==='math'&&previous?.active===active&&previous.layout!==layout){
      const old=previous.layout.objects.find(c=>c.atom===active);
      const now=layout.objects.find(c=>c.atom===active);
      if(old&&now&&Math.floor(old.y/PITCH)!==Math.floor(now.y/PITCH))
        paper.scrollTop+=(now.y-old.y)*scale;
    }
    if(reveal){
      const visible=paper.scrollTop;
      const start=24+line.y*scale,finish=start+Math.min(line.height*scale,paper.clientHeight/2);
      if(start<visible+8||finish>visible+paper.clientHeight-10)
        paper.scrollTop=Math.max(0,start-paper.clientHeight*.35);
      if(at.x*scale<paper.scrollLeft||at.x*scale>paper.scrollLeft+paper.clientWidth-8)
        paper.scrollLeft=Math.max(0,at.x*scale-paper.clientWidth/2);
    }
    viewport();
  }
  function point(event){
    const r=stack.getBoundingClientRect();
    return {x:(event.clientX-r.x)/scale,y:(event.clientY-r.y)/scale};
  }
  function imagePreview(obj,event,graphic,available){
    const index=Math.floor(obj.y/PITCH),page=sheets.children[index];
    if(!page?.width||!(obj.width>0&&obj.height>0))return;
    const start=point(event),layout=last.layout,view=layout.views?.[index];
    const k=Math.min(3,Math.max(1.5,scale*devicePixelRatio));
    const mask=document.createElement('div'),tile=document.createElement('canvas');
    mask.className='resize-mask';tile.className='resize-preview';
    box(mask,obj.x,obj.y,obj.width,obj.height);
    box(tile,obj.x,obj.y,obj.width,obj.height);
    tile.width=Math.ceil(obj.width*k);tile.height=Math.ceil(obj.height*k);
    const raster=layout.veil?.boxes.get(obj.atom)??obj;
    const asset=layout.veil?.asset&&metrics.loaded(layout.veil.asset);
    if(asset)tile.getContext('2d').drawImage(asset,0,0,tile.width,tile.height);
    else tile.getContext('2d').drawImage(page,(raster.x-(view?.left??0))*k,(raster.y-index*PITCH)*k,
      raster.width*k,raster.height*k,0,0,tile.width,tile.height);
    const shades=[];
    // One stationary shade per mounted page for the duration of the drag.
    // Repeated resizing already has the committed Veil's stale mask.
    function dimFollowing(){
      if(layout.veil||!view?.dl)return;
      const first={page:index+1,y:obj.y,base:obj.y,block:obj.atom};
      const draft={first,mask:new Map()};
      for(let i=index;i<sheets.children.length;i++){
        const sheet=sheets.children[i],v=layout.views[i];
        if(!sheet?.native||!v?.dl||!sheet.width)continue;
        const shade=document.createElement('canvas');
        shade.className='resize-shade';
        shade.width=sheet.width;shade.height=sheet.height;
        const scale=sheet.native.ratio;
        box(shade,v.left,i*PITCH,shade.width/scale,shade.height/scale);
        shade.style.cssText+=';position:absolute;pointer-events:none;z-index:4';
        const ctx=shade.getContext('2d');
        ctx.setTransform(scale,0,0,scale,-v.left*scale,-i*PITCH*scale);
        shadeStale(ctx,draft,v,i+1,[]);
        shades.push(shade);
        stack.append(shade);
      }
    }
    const dir=event.currentTarget.dataset.direction;
    const anchor=graphic.wrap?(graphic.wrapSide==='l'?0:1):obj.atom.align==='right'?1:obj.atom.centered?.5:0;
    const notify=(width,wrapWidth)=>{
      const host=embedded?window.parent:window;
      host.dispatchEvent(new host.CustomEvent('lineae-image-resize',{detail:{width,wrapWidth}}));
    };
    return {
      move(e){
        const p=point(e);
        if(!tile.isConnected){dimFollowing();stack.append(mask,tile);}
        const plan=resizePlan(obj,available,p.x-start.x,p.y-start.y,dir,anchor);
        this.plan=plan;
        box(tile,plan.x,plan.y,plan.width,plan.height);
        placeHandles(plan);
        const width=plan.ratio.toFixed(3)+'\\textwidth';
        notify(width,graphic.wrap?width:undefined);
        return Math.abs(plan.width-obj.width)>.01?plan.ratio:null;
      },
      close(){
        mask.remove();tile.remove();
        for(const shade of shades)shade.remove();
        placeHandles(obj);
        notify(graphic.width,graphic.wrapWidth);
      }
    };
  }
  return {paint,imagePreview,point,windowRange,setZoom(value){
    zoom=value===0?0:embedded?Math.max(.5,Math.min(3,value)):Math.max(.45,Math.min(2,value));
    if(last)paint({...last},true);
  },get scale(){return scale;}};
}
