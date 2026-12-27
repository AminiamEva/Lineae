import {damage} from './damage.mjs';
import {H,W,PITCH,locate} from './layout.mjs';
import {ink,rawFont} from './type.mjs';
import {bounds} from './model.mjs';

const $=id=>document.getElementById(id);
const box=(el,x,y,w,h)=>{
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
};
export function surface(formulas,metrics){
  const paper=$('paper'),sheets=$('sheets'),stack=$('stack'),cursor=$('cursor'),input=$('input');
  let scale=1,last,zoom=0;
  function size(pages){
    scale=zoom||Math.min(1.1,Math.max(.45,(paper.clientWidth-44)/W));
    const height=pages*PITCH-(PITCH-H);
    box(stack,0,0,W,height);
    stack.style.transform='scale('+scale+')';
    $('space').style.width=(W*scale)+'px';
    $('space').style.height=(height*scale)+'px';
    $('ratio').textContent=Math.round(scale*100)+'%';
    $('level').value=Math.round(scale*100);
  }
  function draw(sheet,state,prior){
    const {layout,selection,active,marks}=state;
    const [a,b]=bounds(selection);
    const y=sheet*PITCH;
    const canvas=sheets.children[sheet];
    const ratio=Math.min(3,Math.max(1.5,scale*devicePixelRatio));
    const width=Math.ceil(W*ratio),height=Math.ceil(H*ratio);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;prior=null;}
    const interval=damage(sheet,prior,state);
    if(!interval)return;
    const [low,high]=interval;
    const ctx=canvas.getContext('2d');
    // Publish a complete band within this paint task. Use device-aligned
    // edges so the clip does not accumulate partially erased pixel rows.
    ctx.save();
    const first=Math.floor((low-y)*ratio),last=Math.ceil((high-y)*ratio);
    ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();
    ctx.rect(0,first,width,last-first);ctx.clip();
    ctx.setTransform(ratio,0,0,ratio,0,-ratio*y);
    ctx.clearRect(0,low-1,W,high-low+2);
    ctx.fillStyle='#929695';
    const digits=layout.fontSize+'px "Lineae Roman '+(layout.fontSize>=15.5?12:10)+'", "KaTeX_Main"';
    ctx.font=digits;
    ctx.textAlign='center';
    ctx.fillText(String(sheet+1),W/2,y+H-32);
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
    for(const line of layout.lines){
      if(line.y<y||line.y>=y+H||line.y>high+6||line.y+line.height<low-6)continue;
      if(line.number){
        ctx.fillStyle='#212221';ctx.font=digits;ctx.textAlign='right';
        ctx.fillText('('+line.number+')',layout.left+layout.width,line.y+line.height/2+6);
        ctx.textAlign='left';
      }
      if(line.marker){
        ctx.fillStyle='#212221';ctx.font=line.marker==='•'?layout.fontSize+'px "KaTeX_Main"':digits;ctx.textAlign='right';
        ctx.fillText(line.marker,line.x-13,line.base);ctx.textAlign='left';
      }
      for(const c of line.cells){
        const chosen=a!==b&&c.to>a&&c.from<b&&!(c.atom?.type==='math'&&active===c.atom);
        if(chosen){
          ctx.fillStyle='#d6e6cf';
          ctx.fillRect(c.x,line.y,Math.max(c.width+.3,2),line.height);
        }
        if(c.atom){
          const node=c.atom;
          if(node.type==='math')continue;
          const image=node.type==='image'&&metrics.loaded(node.path);
          if(image)ctx.drawImage(image,c.x,c.y,c.width,c.height);
          else{
            ctx.fillStyle=chosen?'#d6e6cf':'#f0f1f1';
            ctx.fillRect(c.x,c.y,c.width,c.height);
            ctx.font=rawFont;
            ctx.fillStyle='#50565a';
            ctx.fillText(c.label??node.path,c.x+6,c.y+c.height/2+5,Math.max(1,c.width-12));
          }
          if(chosen||active===node){
            ctx.strokeStyle='#576c4d';ctx.lineWidth=1.6;
            ctx.strokeRect(c.x,c.y,c.width,c.height);
          }
          continue;
        }
        ctx.fillStyle=c.color??'#202222';
        ink(ctx,c,c.x,line.base);
        if(state.preedit&&c.to>state.preedit.from&&c.from<state.preedit.to){
          ctx.fillStyle='#51634a';
          ctx.fillRect(c.x,line.base+c.size*.19,c.width,1.4);
          ctx.fillStyle=c.color??'#202222';
        }
        if(c.strike)ctx.fillRect(c.x,line.base-c.size*.3,c.width,1);
        if(marks&&c.text===' '){
          ctx.fillStyle='#8f9693';
          ctx.beginPath();ctx.arc(c.x+c.width/2,line.base-c.size*.23,1,0,Math.PI*2);ctx.fill();
        }
      }
      if(marks&&line.part.runs&&line.stops.at(-1).pos>=line.part.bodyTo){
        ctx.fillStyle='#a4aaa6';ctx.font=layout.fontSize+'px "KaTeX_Main","Segoe UI"';ctx.fillText('¶',line.x+line.width+3,line.base);
      }
    }
    ctx.restore();
  }
  function viewport(){
    if(!last)return;
    const start=Math.max(0,Math.floor((paper.scrollTop-24)/scale/PITCH)-1);
    const end=Math.min(last.layout.pages-1,Math.floor((paper.scrollTop+paper.clientHeight)/scale/PITCH));
    for(const canvas of sheets.children){
      const i=+canvas.dataset.page;
      if(i<start||i>end){
        if(canvas.width)canvas.width=0;
        canvas.state=null;
      }else if(!canvas.width||canvas.state!==last){
        draw(i,last,canvas.ratio===scale*devicePixelRatio?canvas.state:null);
        canvas.state=last;canvas.ratio=scale*devicePixelRatio;
      }
    }
  }
  paper.addEventListener('scroll',viewport,{passive:true});
  function paint(state,reveal=false){
    const previous=last;
    last=state;
    const {layout,selection,source,active,affinity}=state;
    size(layout.pages);
    while(sheets.children.length>layout.pages)sheets.lastChild.remove();
    while(sheets.children.length<layout.pages){
      const c=document.createElement('canvas');
      c.dataset.page=sheets.children.length;c.width=0;
      box(c,0,sheets.children.length*PITCH,W,H);
      sheets.append(c);
    }
    const [a,b]=bounds(selection);
    const at=locate(layout,selection.head,affinity);
    const line=at?.line;
    if(!line)return;
    const h=Math.min(38,line.height);
    input.style.fontSize=(line.cells[0]?.size??layout.fontSize)+'px';
    box(input,at.x,line.base-h*.7,1,h);
    const onPaper=document.activeElement===input;
    const inSource=document.activeElement?.classList.contains('cm-content');
    cursor.hidden=a!==b||!onPaper&&!inSource||!!active;
    cursor.classList.toggle('linked',inSource);
    if(!cursor.hidden){
      box(cursor,at.x,line.base-h*.76,1.5,h*.94);
      cursor.getAnimations().forEach(anim=>anim.currentTime=0);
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
      if(node.type==='math')formulas.place(node,source.slice(node.bodyFrom,node.bodyTo),c.x,c.y,a!==b&&active!==node&&c.to>a&&c.from<b);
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
  return {paint,point(event){
    const r=stack.getBoundingClientRect();
    return {x:(event.clientX-r.x)/scale,y:(event.clientY-r.y)/scale};
  },setZoom(value){
    zoom=value===0?0:Math.max(.45,Math.min(2,value));
    if(last)paint({...last},true);
  },get scale(){return scale;}};
}
