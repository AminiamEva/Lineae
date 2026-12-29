// m is a paired positional annotation, not an instruction to draw ink.
// Check both the old row and the incoming one. Unknown operations, split
// boundaries, context changes and repagination still require a full layout.
export function editableRow(items){
  if(!Array.isArray(items))return false;
  let depth=0;
  for(const item of items){
    if(item[0]==='g'||item[0]==='r')continue;
    if(item[0]!=='m'||!Number.isSafeInteger(item[2]))return false;
    if(item[1]==='on')depth++;
    else if(item[1]!=='off'||--depth<0)return false;
  }
  return depth===0;
}

// The PDF is just a fallback for the document. Only redraw a page from
// records when the original page is exact and still registered to the
// current display list. The rest keep their original PDF views.
export function canPatchPdf(full,pages,affected){
  if(!full.registered||!affected?.size||full.views.length!==pages.size)return false;
  if(full.views.some((view,i)=>view.dl!==pages.get(i+1)?.dl))return false;
  for(const n of affected.keys())if(pages.get(n)?.exact!==true)return false;
  return true;
}

// Clip provisional rtex ink to a single uniform column. Never erase half
// a line at the lower edge or paint over a footer, image or transform.
export function previewBounds(view,k,left,width,start,finish){
  if(!(left>=0&&width>0&&left+width<=view.width&&start>=0&&start<finish))return;
  if(view.dl.other?.some(op=>!['c','g'].includes(op[0])||
      op[0]==='g'&&op[5]*k>=start&&op[5]*k<=finish))return;
  const low=finish;
  for(const row of view.dl.lines){
    const y=(row.y-row.h)*k,end=(row.y+row.d)*k;
    if(y>=low||end<=start||row.x*k>=left+width||(row.x+row.w)*k<=left)continue;
    if(row.x*k<left-.1||(row.x+row.w)*k>left+width+.1||
      !editableRow(row.items.filter(op=>op[0]!=='c')))return;
    finish=Math.max(finish,end);
  }
  if(finish>view.height-24)return;
  return {left,width,start,finish};
}

// A newer rtex context may describe the same paragraph origin. This
// permits drawing only, never addressing or exporting the interrupted pass.
export function samePreviewOrigin({layout,previewBase,event,pages}){
  if(!previewBase||event.context_stale!==false)return false;
  const stamp=event.versions,prior=previewBase.layout.versions;
  if(stamp.layout_version!==prior.layout_version||
     stamp.context_revision!==prior.context_revision||
     stamp.engine_generation!==prior.engine_generation||
     prior.engine_generation!==layout.versions.engine_generation||
     !(stamp.source_revision>prior.source_revision)||
     prior.source_revision<layout.versions.source_revision)return false;
  function fragment(pass){
    const matches=pass.placements?.filter(p=>p.par_id===event.par_id);
    if(matches?.length!==1||matches[0].fragments?.length!==1)return;
    return matches[0].fragments[0];
  }
  const a=fragment(layout),b=fragment(previewBase.layout);
  if(!a||!b||a.approximate||b.approximate||a.page!==b.page||
    !Number.isSafeInteger(a.xs?.[0])||a.xs[0]!==b.xs?.[0]||
    !Number.isSafeInteger(a.baselines?.[0])||a.baselines[0]!==b.baselines?.[0])return false;
  const old=pages.get(a.page),next=previewBase.pages.get(a.page);
  return old?.exact===true&&next?.exact===true&&old.dl.page_width===next.dl.page_width&&
    old.dl.page_height===next.dl.page_height;
}

// Reuse PDF pixels outside a verified, isolated text column. A collision
// with any unrelated line requires a normal page redraw.
export function liveStrip(dl,rows,k){
  if(!rows?.size||!(k>0)||dl.other?.some(op=>!['c','g'].includes(op[0])))return;
  const first=dl.lines[rows.keys().next().value];
  if(!first||!(first.w>0))return;
  let start=Infinity,end=-Infinity;
  for(const [i,{line,dx,dy}] of rows){
    const old=dl.lines[i];
    if(!old||old.x!==first.x||line.x+dx!==old.x||old.w!==first.w||
       line.w!==old.w||line.y+dy!==old.y)return;
    start=Math.min(start,old.y-Math.max(old.h,line.h));
    end=Math.max(end,old.y+Math.max(old.d,line.d));
  }
  const left=first.x*k-1,right=(first.x+first.w)*k+1;
  start=start*k-1;end=end*k+1;
  if(!(left>=0&&right<=dl.page_width*k&&start>=0&&start<end&&end<=dl.page_height*k))return;
  for(const [i,r] of dl.lines.entries()){
    if(rows.has(i)||(r.y+r.d)*k<=start||(r.y-r.h)*k>=end)continue;
    if(r.x*k<right&&(r.x+r.w)*k>left)return;
  }
  if(dl.other?.some(op=>op[0]==='g'&&op[5]*k>=start&&op[5]*k<=end))return;
  return {left,width:right-left,start,finish:end};
}

// A registered PDF already paints every font. Prime the dominant text
// faces (Latin and non-Latin separately) and the small Type 1 faces used
// by inline math. Other outlines load on demand from the actual live list.
export function openingFonts(dl){
  const counts=[new Map(),new Map()];
  const faces=[],math=new Map();
  for(const row of dl.lines){
    for(const [op,id,char] of row.items){
      if(op!=='g')continue;
      const desc=dl.fonts?.[id];
      if(!desc)continue;
      if(!desc.filename){
        const item=math.get(desc.name)??{desc,count:0};
        item.count++;
        math.set(desc.name,item);
        continue;
      }
      const group=counts[char<256?0:1];
      group.set(id,(group.get(id)??0)+1);
    }
  }
  for(const group of counts){
    let best=0;
    for(const count of group.values())best=Math.max(best,count);
    for(const [id,count] of group)if(count===best){
      faces.push(dl.fonts[id]);
      break;
    }
  }
  const typeOne=[...math.values()].sort((a,b)=>b.count-a.count).map(item=>item.desc);
  return {faces,typeOne};
}

// Font lookup may start a TeX tool process per Type 1 face. Limit this
// across all pages of a session. Keep large OpenType transfers sequential.
export function fontPrefetch(load){
  const seen=new Set();
  function queue(limit){
    const waiting=[];
    let running=0;
    async function drain(){
      running++;
      try{
        while(waiting.length){
          const face=waiting.shift();
          try{await load(face);}catch{/* An optional face must not block the next one. */}
        }
      }finally{running--;}
    }
    return face=>{
      if(seen.has(face.name))return;
      seen.add(face.name);
      waiting.push(face);
      if(running<limit)void drain();
    };
  }
  const lookup=queue(3);
  let transfers=Promise.resolve();
  return (dl,wholePage=false)=>{
    const {faces,typeOne}=openingFonts(dl);
    // Warm the remaining faces of the first shipout batch only. Subsequent
    // PDF pages still load their dominant faces on demand.
    if(wholePage)for(const face of Object.values(dl.fonts??{})){
      if(face.filename&&!faces.includes(face))faces.push(face);
    }
    for(const face of typeOne)lookup(face);
    for(const face of faces)transfers=transfers.then(()=>load(face)).catch(()=>{});
  };
}
