import {optimumParagraph} from '../src/typesetting/optimum-paragraph.mjs';
import {interwordGlue} from '../src/typesetting/paragraph-parameters.mjs';
import {luaCjk} from '../src/typesetting/lua-jfm.mjs';

// Adapt the editor's source-addressable clusters to the original paragraph
// solver. Keep the glue and the source offset separate: a space at a line
// break is discarded by TeX, but still owns a keyboard stop.
const profile={engine:'lualatex'};
const key=item=>item.kind==='math'?'$x$':item.text;
function factorAfter(previous,text){
  if(/^[)\]"']$/.test(text))return previous;
  if(/^[A-Z]$/.test(text))return .999;
  if(previous<1)return 1;
  return /^[.!?]$/.test(text)?3:text===':'?2:text===';'?1.5:text===','?1.25:1;
}

export function paragraphPlan(items,widthAt,options,jfm){
  if(!items.length||items.length>4096||items.some(c=>c.box||c.sx||c.pad||c.fixed))return;
  const nodes=[],ends=[],metrics=[],gaps=[];
  function penalty(index,cost){
    ends[nodes.length]=index;
    nodes.push({type:'penalty',width:0,cost});
  }
  const lastHan=jfm?items.findLastIndex(c=>/^\p{Script=Han}$/u.test(c.text)):-1;
  let factor=1;
  for(const [i,item] of items.entries()){
    const prev=items[i-1],em=item.size??prev?.size;
    if(item.hard){
      nodes.push({type:'box',width:0});
      metrics.push({width:0});
      if(i+1<items.length)penalty(i+1,-10000);
      continue;
    }
    if(item.tie||item.breakSpace&&prev&&!prev.breakSpace&&!prev.hard&&i+1<items.length){
      const glue=interwordGlue({space:item.width,em,skip:options.spaceSkip,
        factor,extra:factor>=2,profile});
      if(item.tie)penalty(i,10000);
      else ends[nodes.length]=i+1;
      nodes.push({type:'glue',...glue});
      metrics.push(glue);
      continue;
    }
    if(!options.frenchSpacing)factor=factorAfter(factor,item.text);
    const box=jfm&&em&&luaCjk.box(jfm,item.text,em);
    let kern=item.kern;
    if(prev&&!prev.hard&&!prev.breakSpace&&!item.breakSpace){
      const gap=jfm&&em&&luaCjk.boundary(jfm,key(prev),key(item),em,widthAt(1));
      if(gap){
        // A penalty before glue prevents the solver from creating a
        // second legal break before closing punctuation.
        penalty(i,gap.cost+(i===lastHan?500:0));
        gaps[i]=gap;
        nodes.push({type:'glue',...gap});
        kern=0;
      }else if(prev.text==='-'||prev.text==='/')penalty(i,options.exHyphenPenalty);
      else if(!jfm&&(prev.ideograph||item.ideograph))return;
    }
    const width=box?.width??item.width;
    if(!(width+kern>=0))return;
    metrics.push({width,kern,shiftX:box?.offset??item.shiftX});
    nodes.push({type:'box',width:width+kern});
  }
  penalty(items.length,-10000);
  // A fast final pass avoids searching all the very loose alternatives
  // when no feasible solution exists. Emergency wrapping stays local.
  const plan=optimumParagraph(nodes,widthAt,{...options,texFinalPass:true,maxAttempts:50000});
  if(!plan||plan.lines.some(l=>l.natural>l.width*1.25))return;
  const rows=[];
  let start=0;
  for(const line of plan.lines){
    const end=ends[line.end];
    if(!(end>start))return;
    let natural=0,stretch=0,shrink=0;
    const last=end===items.length||items[end-1].hard;
    const dropped=!last&&items[end-1].breakSpace;
    for(let i=start;i<end;i++){
      if(dropped&&i===end-1)continue;
      const m=metrics[i],gap=i>start?gaps[i]:null;
      natural+=m.width+(i>start?m.kern??0:0)+(gap?.width??0);
      stretch+=(m.stretch??0)+(gap?.stretch??0);
      shrink+=(m.shrink??0)+(gap?.shrink??0);
    }
    const delta=line.width-natural;
    if(delta< -shrink-.1)return;
    const property=delta<0?'shrink':'stretch';
    const ratio=delta<0?(shrink?Math.max(-1,delta/shrink):0):last||!stretch?0:delta/stretch;
    const adjust=g=>g.width+ratio*(g[property]??0);
    rows.push([start,end,{advance:i=>dropped&&i===end-1?0:adjust(metrics[i]),
      kern:i=>gaps[i]?adjust(gaps[i]):metrics[i].kern??0,shift:i=>metrics[i].shiftX}]);
    start=end;
  }
  return rows;
}
