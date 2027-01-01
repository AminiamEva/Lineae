// Compare editor atoms by TeX token boundaries. The comparison skips trivia,
// but all cut points remain in the user's original source. MathLive prints
// scripts in sub/super order and may add or remove single-token braces.
const lex=/\\[A-Za-z]+|\\[\s\S]|%[^\r\n]*(?:\r\n|\r|\n|$)|\s+|[\s\S]/gu;

const compactFraction=/\\[dt]?frac(?![A-Za-z])\s*(?:\{[^{}]*\}\s*)?[A-Za-z0-9]/;
const displayRows=/^\\begin\{gathered\}([\s\S]*)\\end\{gathered\}$/;
function tokens(source,compact=false){
  const list=[],stack=[];
  for(const match of source.matchAll(lex)){
    const text=match[0],from=match.index;
    if(/^[\s%]/.test(text))continue;
    if(text==='{')stack.push(list.length);
    if(text==='}'){
      if(!stack.length)return null;
      const open=list[stack.pop()];
      open.close=list.length;open.closeAt=from;
    }
    list.push({text,from,to:from+text.length});
  }
  if(stack.length)return null;
  // MathLive writes two single digits as \frac12 but restores both
  // groups as soon as one digit becomes a letter. Preserve each authored
  // argument's own bounds across that change of spelling.
  if(compact)for(let i=0;i<list.length;i++){
    if(!/^\\[dt]?frac$/.test(list[i].text))continue;
    let at=i+1;
    for(let n=0;n<2&&at<list.length;n++){
      const end=list[at].close??at;
      if(end===at+2&&/^[A-Za-z0-9]$/.test(list[at+1].text))list[at].single=true;
      at=end+1;
    }
  }
  const ordered=[];
  for(let i=0;i<list.length;){
    const token=list[i++];
    if(token.single){
      ordered.push({...list[i],enclosingEnd:list[i+1].to});
      i+=2;
      continue;
    }
    if(!/^[\^_]$/.test(token.text)||i>=list.length){ordered.push(token);continue;}
    const arg=list[i],end=arg.close??i;
    // Keep a one-token argument's own bounds for replacement, and its
    // closing brace for insertions after the script or edits of the whole.
    const simple=end===i+2;
    const body=simple?[{...list[i+1],enclosingEnd:list[end].to}]:list.slice(i,end+1);
    const script=[token,...body];
    const prev=ordered.at(-1);
    if(token.text==='_'&&prev?.superscript){
      const earlier=ordered.splice(ordered.length-prev.superscript);
      for(const part of script)ordered.push(part);
      for(const part of earlier)ordered.push(part);
    }else{
      if(token.text==='^')script.at(-1).superscript=script.length;
      for(const part of script)ordered.push(part);
    }
    i=end+1;
  }
  return ordered;
}

export function balanced(source){
  let depth=0;
  for(const [text] of source.matchAll(lex)){
    if(text==='{')depth++;
    else if(text==='}'&&--depth<0)return false;
  }
  return depth===0;
}

function join(left,right){
  // Removing placeholders or inserting an operator before a variable must
  // never join two TeX tokens into a different control word.
  return left+(/\\[a-zA-Z]+$/.test(left)&&/^[a-zA-Z]/.test(right)?' ':'')+right;
}

function correspondence(source,initial,compact=compactFraction.test(initial)||compactFraction.test(source)){
  const raw=tokens(source,compact),old=tokens(initial,compact);
  if(!raw||!old||raw.length!==old.length||raw.some((token,i)=>token.text!==old[i].text))return null;
  return {raw,old};
}

// Preserve the spelling of a pasted TeX span only when both the selected
// range and the resulting token stream agree with the live math model.
export function pastedBody(source,initial,current,cut,body){
  let range;
  if(!initial&&!source.trim())range=[0,source.length];
  else if(cut?.[0]!=null&&cut[1]!=null)range=source===initial?cut:mappedRange(initial,source,...cut);
  if(!range||range[1]<range[0]||source.slice(...range).includes('%'))return null;
  const left=source.slice(0,range[0]),right=source.slice(range[1]);
  const candidate=join(join(left,body),right);
  return correspondence(candidate,current)?{candidate,left,right}:null;
}

function styleGroup(text){
  return /^\{\\(?:display|text|script|scriptscript)style /.test(text)&&text.endsWith('}')&&balanced(text.slice(1,-1));
}

// A delimiter switch changes two distant names. A single contiguous
// replacement would also rewrite all the cells, whitespace and comments.
function matrixNames(source,initial,current,raw,old){
  const pattern=/\\(?:begin|end)\{(?:[pbBvV]?matrix|smallmatrix)\}/g;
  const a=[...initial.matchAll(pattern)],b=[...current.matchAll(pattern)];
  if(a.length!==b.length)return;
  const changes=a.flatMap((match,i)=>match[0]===b[i][0]?[]:[i]);
  if(changes.length!==2||!a[changes[0]][0].startsWith('\\begin')||!a[changes[1]][0].startsWith('\\end'))return;
  let check=initial,result=source;
  for(const index of changes.reverse()){
    const match=a[index],start=match.index+match[0].indexOf('{')+1,end=match.index+match[0].length-1;
    const replacement=b[index][0].slice(b[index][0].indexOf('{')+1,-1);
    const from=raw[old.findIndex(t=>t.from===start)]?.from,to=raw[old.findIndex(t=>t.to===end)]?.to;
    if(from==null||to==null||source.slice(from,to)!==initial.slice(start,end))return;
    result=result.slice(0,from)+replacement+result.slice(to);
    check=check.slice(0,start)+replacement+check.slice(end);
  }
  if(check===current)return result;
}

// Styling a range of cells is one history edit but several disjoint
// source edits. Keep the author's trivia in each cell, including comments
// immediately before & or \\. Never use this path to change the grid.
function cellStyles(source,initial,current,raw,old,next,from,to,end){
  const cuts=(tokens,start,stop)=>{
    const list=[];
    for(let index=start;index<stop;index++){
      const t=tokens[index];
      if(t.text==='&'||t.text==='\\\\')list.push({...t,index});
    }
    return list;
  };
  const a=cuts(old,from,to),b=cuts(next,from,end);
  if(!a.length||a.length!==b.length||a.some((t,i)=>t.text!==b[i].text))return;
  let left=raw[from].from,i=old[from].from,j=next[from].from,result=source.slice(0,left);
  for(let n=0;n<=a.length;n++){
    const separator=a[n]&&raw[a[n].index];
    const part=source.slice(left,separator?.from??raw[to-1].to);
    const before=initial.slice(i,a[n]?.from??old[to-1].to),after=current.slice(j,b[n]?.from??next[end-1].to);
    const replacement=correspondence(part,after)?part:tokenPatch(part,before,after);
    if(replacement==null)return;
    result+=replacement;
    if(separator){
      result+=separator.text;
      left=separator.to;i=a[n].to;j=b[n].to;
    }
  }
  return result+source.slice(raw[to-1].to);
}

export function tokenPatch(source,initial,current,cut){
  // MathLive gives a top-level style declaration its own synthetic group.
  // Writing that group literally would create an extra one on every reopen.
  const scoped=/^\{\s*\\(?:display|text|script|scriptscript)style\b/.test(source.trimStart());
  if(scoped?styleGroup(initial.slice(1,-1)):styleGroup(initial)&&/^\\(?:display|text|script|scriptscript)style\b/.test(source.trimStart())){
    initial=initial.slice(1,-1);
    if(cut)cut=cut.map(at=>at==null?null:at-1);
  }
  if(scoped?styleGroup(current.slice(1,-1)):styleGroup(current)&&!source.trimStart().startsWith('{'))
    current=current.slice(1,-1);
  const compact=compactFraction.test(source)||compactFraction.test(initial)||compactFraction.test(current);
  const map=correspondence(source,initial,compact),next=tokens(current,compact);
  if(!map||!next)return null;
  const {raw,old}=map;
  if(initial.includes('matrix}')&&current.includes('matrix}')){
    const switched=matrixNames(source,initial,current,raw,old);
    if(switched)return switched;
  }
  // The first manual line break adds both an environment and a separator.
  // Validate the two unchanged sides before using the original boundary.
  const gathered=displayRows.exec(current);
  if(gathered&&!initial.startsWith('\\begin{gathered}')){
    const content=tokens(gathered[1],compact);
    const row=content?.findIndex(t=>t.text==='\\\\');
    if(row>=0&&content.length===old.length+1&&old.every((t,n)=>content[n+(n>=row?1:0)].text===t.text)){
      const at=row?raw[row-1].enclosingEnd??raw[row-1].to:0;
      return '\\begin{gathered}'+source.slice(0,at)+'\\\\'+source.slice(at)+'\\end{gathered}';
    }
  }
  if(!gathered&&initial.startsWith('\\begin{gathered}')){
    const body=displayRows.exec(source)?.[1];
    const cuts=body&&tokens(body)?.filter(t=>t.text==='\\\\');
    if(cuts?.length===1){
      const joined=join(body.slice(0,cuts[0].from),body.slice(cuts[0].to));
      if(correspondence(joined,current))return joined;
    }
  }
  let i=0,j=old.length,k=next.length;
  while(i<j&&i<k&&old[i].text===next[i].text)i++;
  while(i<j&&i<k&&old[j-1].text===next[k-1].text){j--;k--;}
  if(i===j&&i===k)return null;
  // Consecutive equal atoms admit several equally short diffs. Respect the
  // actual selected occurrence whenever both unaffected sides still match.
  if(cut&&cut[0]!=null&&cut[1]!=null){
    const a=old.findIndex(t=>t.from===cut[0]);
    const b=cut[0]===cut[1]?a:old.findIndex(t=>t.to===cut[1])+1;
    const c=b+next.length-old.length;
    if(a>=0&&a<=i&&a<=b&&a<=c&&old.slice(b).every((t,n)=>next[c+n]?.text===t.text)){
      i=a;j=b;k=c;
    }
  }
  const operator=/^\\(?:sum|prod|o?i{1,3}nt)$/.test(next[i]?.text);
  const afterCommand=/^\\[a-zA-Z]+$/.test(raw[i-1]?.text)&&/^[a-zA-Z]/.test(next[i]?.text);
  const from=i!==j||(operator||afterCommand)&&raw[i]?raw[i].from:
    i?raw[i-1].enclosingEnd??raw[i-1].to:raw[0]?.from??0;
  const end=(tokens,index)=>index-i>1?tokens[index-1].enclosingEnd??tokens[index-1].to:tokens[index-1].to;
  const to=i!==j?end(raw,j):from;
  if(from>to)return null;
  let insert=i===k?'':current.slice(next[i].from,end(next,k));
  // A single-token script was matched inside its authored braces. When it
  // grows or becomes empty, only the new group's contents belong in that cut.
  if(j===i+1&&raw[i].enclosingEnd!=null&&next[i]?.text==='{'&&next[i].closeAt===next[k-1]?.from)
    insert=current.slice(next[i].to,next[i].closeAt);
  // Wrapping a selection must retain its comments and spelling. Check
  // the exact position of each template's operand, including a root
  // after its optional index and the contents of a delimiter pair.
  if(j>i&&k>i+1){
    if(initial.includes('\\begin{')&&/[&]|\\\\/.test(insert)){
      const cells=cellStyles(source,initial,current,raw,old,next,i,j,k);
      if(cells)return cells;
    }
    const command=next[i],arg=next[i+1];
    let start,stop;
    if(command.text==='\\left'&&next[k-2].text==='\\right'){
      start=next[i+2].from;stop=next[k-2].from;
    }else if(/^\\(?:display|text|script|scriptscript)style$/.test(command.text)){
      start=arg.from;stop=end(next,k);
    }else if(command.text==='{'&&/^\\(?:display|text|script|scriptscript)style$/.test(arg.text)&&command.closeAt===next[k-1].from){
      start=next[i+2].from;stop=command.closeAt;
    }else if(command.text.startsWith('\\')){
      const outer=command.text==='\\sqrt'&&arg.text==='['||command.text==='\\textcolor';
      const open=outer?next.find((t,n)=>n>i+1&&n<k&&t.closeAt===next[k-1].from):arg;
      if(open?.text==='{'){start=open.to;stop=open.closeAt;}
    }
    if(stop<=end(next,k)){
      const rawBody=source.slice(from,to);
      if(correspondence(rawBody,current.slice(start,stop)))
        insert=current.slice(next[i].from,start)+rawBody+current.slice(stop,end(next,k));
    }
  }
  if(j-i>=2&&raw[i].text==='{'&&raw[i].closeAt===raw[j-1].from&&k===i+1&&
     (/^[\^_]$/.test(raw[i-1]?.text)||next[i].enclosingEnd!=null))
    return source.slice(0,raw[i].to)+insert+source.slice(raw[j-1].from);
  return join(join(source.slice(0,from),insert),source.slice(to));
}

// A reordered script can be located only through its own matched tokens.
// Reject a range that crosses an intervening script, group or annotation.
export function mappedRange(source,initial,a,b){
  const map=correspondence(source,initial);
  if(!map)return null;
  const {raw,old}=map;
  const first=raw.findIndex(token=>token.from===a),last=raw.findIndex(token=>token.to===b);
  if(a===b){
    if(first>=0&&last>=0&&old[first].from!==old[last].to)return null;
    const at=old[first]?.from??old[last]?.to;
    return at==null?null:[at,at];
  }
  if(first<0||last<first)return null;
  const from=old[first].from,to=old[last].to;
  if(from>=to)return null;
  for(let i=0;i<raw.length;i++){
    if((raw[i].from>=a&&raw[i].to<=b)!==(old[i].from>=from&&old[i].to<=to))return null;
  }
  return [from,to];
}
