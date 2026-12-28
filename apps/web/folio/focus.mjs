import {hit,W} from './layout.mjs';

const words=new Intl.Segmenter('zh',{granularity:'word'});
// ICU splits several common editing and mathematical terms (e.g. 光/标,
// 编辑/器). Join complete segments only. Never cut another dictionary word.
const terms=/编辑器|光标|文档|输入法|方向键|快捷键|回车键|空格键|删除键|分词|选区|源码|双击|换行|页眉|页脚|撤销|重做|计算机|二维|三维|坐标系|微积分|连续性|可微性|向量场|切空间|切向量|流形/uy;
const targets=new WeakMap();
const itemLength='\\item'.length;

function target({from,to},rect,key=rect){
  if(!targets.has(key)){
    const {x,y,width,height}=rect;
    targets.set(key,{ranges:[{from,to}],rects:[{x,y,width,height}]});
  }
  return targets.get(key);
}
function append(rects,c){
  const last=rects.at(-1);
  if(last&&Math.abs(last.y-c.y)<.5&&c.x<=last.x+last.width+1&&c.x>=last.x-1){
    last.width=Math.max(last.width,c.x+c.width-last.x);
    last.height=Math.max(last.height,c.height);
  }else rects.push({x:c.x,y:c.y,width:c.width,height:c.height});
}

// Segment the visible text of the touched paragraph, including soft wraps.
// A word may cross formatting boundaries. Never include intervening commands
// in its source ranges, or infer an occurrence by searching the source text.
function word(layout,part,cell){
  if(!cell||/^\s+$/.test(cell.text))return null;
  if(cell.atom)return target(cell,cell);
  if(!targets.has(cell)){
    const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
    const text=cells.map(c=>c.atom?'\ufffc':c.text).join('');
    const segments=words.segment(text);
    let i=0,offset=0;
    for(const {index,segment,isWordLike} of segments){
      if(index<offset)continue;
      let end=index+segment.length;
      terms.lastIndex=index;
      if(isWordLike&&terms.test(text)&&terms.lastIndex>end){
        const last=segments.containing(terms.lastIndex-1);
        if(last.index+last.segment.length===terms.lastIndex)end=terms.lastIndex;
      }
      const result={ranges:[],rects:[],isWordLike};
      while(i<cells.length&&offset<end){
        const c=cells[i++];
        offset+=c.atom?1:c.text.length;
        if(c.atom||/^\s+$/.test(c.text))continue;
        targets.set(c,result);
        const previous=result.ranges.at(-1);
        if(previous?.to===c.from)previous.to=c.to;
        else result.ranges.push({from:c.from,to:c.to});
        append(result.rects,c);
      }
    }
  }
  return targets.get(cell);
}
function tableCell(area){
  const {bodyFrom,bodyTo,emptyTo}=area.part;
  return target({from:bodyFrom,to:emptyTo??bodyTo},area);
}
function marker(line){
  return target({from:line.part.from,to:line.part.from+itemLength},{x:line.x-36,y:line.y,width:24,height:line.height},line);
}

export function focusHit(layout,x,y){
  const area=layout.areas.find(a=>x>=a.x&&x<a.x+a.width&&y>=a.y&&y<a.y+a.height);
  const found=hit(layout,x,y);
  if(!found)return null;
  const {line,cell}=found;
  if(area&&!cell?.atom)return tableCell(area);
  if(y<line.y||y>=line.y+line.height)return null;
  if(line.marker&&x>=line.x-36&&x<line.x-12)return marker(line);
  // Crossing the space between two words must not flash the unrelated
  // insertion point. Use the nearer edge of the space (or inter-script gap).
  if(x>=line.x&&x<line.x+line.width&&(!cell||/^\s+$/.test(cell.text)))
    return focusAt(layout,found.pos,cell?.from===found.pos?-1:1);
  return word(layout,line.part,cell);
}

// Zero affinity is a precise source character hit. For an insertion point,
// prefer the word touching that boundary over punctuation or a space.
export function focusAt(layout,pos,affinity=1,insideCell=false){
  const atom=layout.objects.find(c=>c.from<=pos&&pos<c.to&&
    !(c.atom.caption&&pos>=c.atom.caption.from&&pos<c.atom.caption.to));
  if(atom)return target(atom,atom);
  const area=layout.areas.find(a=>a.part.from<=pos&&pos<=a.part.to);
  if(area&&!insideCell)return tableCell(area);
  let before,after,owner;
  for(const line of layout.lines){
    const p=line.part;
    if(p.from<=pos&&pos<p.to&&(!owner||p.type==='caption'))owner=line;
    if(pos<line.from||pos>line.to)continue;
    for(const c of line.cells){
      if(c.from<pos&&pos<c.to)return word(layout,p,c);
      if(c.from===pos)after=word(layout,p,c);
      if(affinity&&c.to===pos)before=word(layout,p,c);
    }
  }
  if(affinity){
    if(before?.isWordLike&&!after?.isWordLike)return before;
    if(affinity<0&&before&&(!after?.isWordLike||before.isWordLike))return before;
    if(after||before)return after||before;
  }else if(after)return after;
  if(!owner)return null;
  if(owner.marker&&pos<owner.part.from+itemLength)return marker(owner);
  // Hovering the control sequence itself refers to the full styled group.
  for(const run of owner.part.runs??[]){
    const scope=run.scopes?.find(s=>s.from<=pos&&pos<s.to&&(pos<s.bodyFrom||pos>=s.bodyTo));
    if(!scope)continue;
    const rects=[];
    for(const line of layout.lines)if(line.part===owner.part)
      for(const c of line.cells)if(c.from>=scope.bodyFrom&&c.to<=scope.bodyTo)append(rects,c);
    return {ranges:[{from:scope.from,to:scope.to}],rects};
  }
  return null;
}

function rangesOf(match){
  return match?.isWordLike?match.ranges.map(({from,to})=>({from,to})):null;
}

// Text gestures can address a word inside a table. The linked outline itself
// represents the cell there, so it must never license deleting its contents.
export function wordRangesAt(layout,pos,affinity=1){
  return rangesOf(focusAt(layout,pos,affinity,true));
}

function charAt(view,x,y){
  const pos=view.posAtCoords({x,y});
  if(pos==null)return null;
  for(const index of [pos,pos-1]){
    if(index<0||index>=view.state.doc.length)continue;
    const r=view.coordsForChar(index);
    if(r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)
      return /\s/.test(view.state.doc.sliceString(index,index+1))
        ?{index:pos,side:index===pos?-1:1}:{index,side:0};
  }
  return null;
}

// Read actual CodeMirror line boxes, including wrapped lines and syntax spans.
// DOM ranges are detached from both the editor state and browser selection.
function sourceBoxes(cm,ranges,host,shift){
  const {view}=cm,origin=host.getBoundingClientRect(),rects=[];
  if(!origin.width)return rects;
  for(const range of ranges){
    const start=cm.toView(shift(range.from)),end=cm.toView(shift(range.to));
    for(const visible of view.visibleRanges){
      const a=Math.max(start,visible.from),b=Math.min(end,visible.to);
      if(a>b||a===b&&start!==end)continue;
      const r=document.createRange(),left=view.domAtPos(a),right=view.domAtPos(b);
      r.setStart(left.node,left.offset);
      r.setEnd(right.node,right.offset);
      const boxes=a===b?[view.coordsAtPos(a)]:r.getClientRects();
      for(const box of boxes){
        if(!box||box.bottom<origin.top||box.top>origin.bottom||box.right===box.left&&a!==b)continue;
        append(rects,{x:box.left-origin.left,y:box.top-origin.top,
          width:Math.max(2,box.right-box.left),height:box.bottom-box.top});
      }
    }
  }
  return rects;
}
function layer(parent){
  const root=document.createElement('div');
  root.className='folio-focus';
  root.setAttribute('aria-hidden','true');
  parent.append(root);
  return root;
}
function draw(root,rects){
  while(root.children.length>rects.length)root.lastChild.remove();
  rects.forEach(({x,y,width,height},i)=>{
    const box=root.children[i]??root.appendChild(document.createElement('i'));
    const style='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px';
    if(box.getAttribute('style')!==style)box.setAttribute('style',style);
  });
}

export function createFocus({cm,paper,stack,read}){
  const view=cm.view,host=view.dom.parentElement;
  const pageLayer=layer(stack),codeLayer=layer(host),events=new AbortController();
  let enabled=true,queued=false,frame=0,pointer=null,previous,dirty=true;
  function paint(){
    const {m,layout,active,affinity,math,composing}=read();
    const delta=cm.toSource(view.state.doc.length)-m.source.length;
    const draft=math&&active?.type==='math'&&delta;
    let next=null;
    if(enabled&&layout&&!composing&&(!delta||draft)){
      if(pointer){
        const {x,y,code}=pointer;
        if(code){
          const char=charAt(view,x,y);
          if(char){
            let pos=cm.toSource(char.index);
            if(draft&&pos>=active.bodyFrom)pos=pos<active.bodyTo+delta?active.bodyFrom:pos-delta;
            next=focusAt(layout,pos,char.side);
          }
        }else{
          const rect=stack.getBoundingClientRect(),scale=rect.width/W;
          if(scale)next=focusHit(layout,(x-rect.left)/scale,(y-rect.top)/scale);
        }
      }
      next??=focusAt(layout,active?.from??m.selection.head,affinity);
    }
    if(!dirty&&next===previous)return;
    dirty=false;
    previous=next;
    const boxes=next?sourceBoxes(cm,next.ranges,host,p=>draft&&p>=active.bodyTo?p+delta:p):[];
    draw(pageLayer,next?.rects??[]);
    draw(codeLayer,boxes);
  }
  // The cursor is published by the input handler. Flush both outlines after
  // CodeMirror's transaction finishes and before the next animation frame.
  // Pointer motion and geometry invalidations still coalesce once per frame.
  function update(){
    if(!enabled||queued)return;
    queued=true;
    queueMicrotask(()=>{
      queued=false;
      if(!enabled)return;
      if(frame){cancelAnimationFrame(frame);frame=0;}
      paint();
    });
  }
  function schedule(){
    if(enabled&&!queued&&!frame)frame=requestAnimationFrame(()=>{frame=0;paint();});
  }
  function measure(){dirty=true;schedule();}
  function clear(){
    if(!pointer)return;
    pointer=null;schedule();
  }
  function move(e){
    if(!enabled||e.buttons||e.pointerType==='touch'||e.target.closest('button,textarea'))return clear();
    pointer={x:e.clientX,y:e.clientY,code:e.currentTarget===view.contentDOM};
    schedule();
  }
  const on=(el,type,fn,capture=false)=>el.addEventListener(type,fn,{signal:events.signal,passive:true,capture});
  for(const el of [stack,view.contentDOM]){
    on(el,'pointermove',move);
    on(el,'pointerleave',clear);
    on(el,'pointerdown',clear,true);
  }
  on(document,'keydown',clear,true);
  on(stack,'compositionstart',update);
  on(stack,'compositionend',update);
  on(paper,'scroll',clear);
  on(view.scrollDOM,'scroll',()=>{clear();measure();});
  cm.onMeasure(measure);
  const resize=new ResizeObserver(measure);
  resize.observe(host);
  update();
  return {
    update,get enabled(){return enabled;},
    wordRanges(){
      const {m,layout,active,affinity,math,composing}=read();
      if(!enabled||!layout||active||math||composing||m.selection.anchor!==m.selection.head)return null;
      return rangesOf(focusAt(layout,m.selection.head,affinity));
    },
    toggle(value=!enabled){
      enabled=value;
      pointer=null;
      if(!enabled){
        cancelAnimationFrame(frame);frame=0;previous=null;
        draw(pageLayer,[]);draw(codeLayer,[]);
      }else measure();
      return enabled;
    },
    destroy(){
      enabled=false;
      cancelAnimationFrame(frame);events.abort();resize.disconnect();
      cm.onMeasure(null);
      pageLayer.remove();codeLayer.remove();
    }
  };
}
