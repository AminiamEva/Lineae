import {joinsCjk} from './parse.mjs';

const protectedSpace='\\space{}',controlSpace='\\ ';

// Only a solitary word separator is ordinary source whitespace. A control
// word consumes a following blank, and xeCJK can swallow even \space{}.
function spelling(left,right,count=1){
  if(joinsCjk(left,left.length,right,0)||left.endsWith(controlSpace)||right.startsWith(controlSpace))
    return controlSpace.repeat(count);
  const a=left.at(-1),b=right[0];
  if(count===1&&a&&b&&!/[\s{~]/.test(a)&&!/[\s}%~]/.test(b)&&/[A-Za-z0-9]/.test(a+b)&&
    !left.endsWith(protectedSpace)&&!right.startsWith(protectedSpace)&&!/\\[A-Za-z@]+$/.test(left))return ' ';
  return protectedSpace.repeat(count);
}

export function encodeSpaces(value,left='',right=''){
  return value.replace(/ +/g,(seq,i)=>{
    const end=i+seq.length;
    return spelling(i?value.slice(0,i):left,end<value.length?value.slice(end):right,seq.length);
  });
}

// Follow a candidate's exact half-open range backward through the existing
// inverse splices. A source edit, a partial overlap or an expired history
// entry gives no permission to respell it. No second source map is needed.
function typedHere(undo,from,to){
  for(let i=undo.length-1;i>=0;i--){
    const steps=undo[i].steps;
    for(let j=steps.length-1;j>=0;j--){
      const {edits,reverse}=steps[j];
      for(let k=reverse.length-1;k>=0;k--){
        const r=reverse[k],e=edits[k];
        if(r.from>=to)continue;
        if(r.to<=from){
          const shift=(e.to??e.from)-r.to;
          from+=shift;to+=shift;
          break;
        }
        return !!e.paperSpaces&&r.from<=from&&r.to>=to;
      }
    }
  }
  return false;
}

// The next key can turn a trailing space into a word separator,
// or deletion can expose a formerly interior space at a field edge. Change
// only paper-generated neighbors, together with the keystroke that did it.
export function settleSpaces(m,part,op){
  const e=op.edits[0],s=m.source;
  if(e.insert.includes(' ')||e.insert.includes(protectedSpace))e.paperSpaces=true;
  if(!part||op.edits.length!==1)return op;
  const {from,to,insert}=e;
  const candidate=(a,b)=>s[a]===' '&&b===a+1||b-a===protectedSpace.length&&s.startsWith(protectedSpace,a);
  if(!(s[from-1]===' '||s.endsWith(protectedSpace,from)||s[to]===' '||s.startsWith(protectedSpace,to)))return op;
  const {previousRange,nextRange}=m.selection;
  const eligible=r=>r?.type==='text'&&r.text===' '&&candidate(r.from,r.to)&&
    !(r.from<previousRange?.to||r.to>nextRange?.from)&&typedHere(m.undo,r.from,r.to);
  const runs=part.runs;
  let a=from,b=to,before=0,after=0;
  for(let i=runs.findLastIndex(r=>r.to<=from);runs[i]?.to===a&&eligible(runs[i]);i--){
    a=runs[i].from;before++;
  }
  for(let i=runs.findIndex(r=>r.from>=to);runs[i]?.from===b&&eligible(runs[i]);i++){
    b=runs[i].to;after++;
  }
  if(!before&&!after)return op;
  // Only the left splice owns a separator between two selections.
  // Every later selection is deleted, so look past it for the new neighbour.
  const left=s.slice(part.bodyFrom,a),right=s.slice(b===nextRange?.from?nextRange.to:b,part.bodyTo);
  const first=before&&a!==previousRange?.to&&spelling(left,insert||(after?protectedSpace:right),before);
  const last=after&&spelling(insert||(before?protectedSpace:left),right,after);
  let shift=0;
  if(first&&first!==s.slice(a,from)){
    op.edits.push({from:a,to:from,insert:first,paperSpaces:true});
    shift=first.length-(from-a);
    op.preeditFrom=from+shift;
  }
  if(last&&last!==s.slice(to,b))op.edits.push({from:to,to:b,insert:last,paperSpaces:true});
  if(op.edits.length>1)op.next.head=op.next.anchor=(insert?op.next.head:from)+shift;
  return op;
}
