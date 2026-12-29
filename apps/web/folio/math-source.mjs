// Compare editor atoms by TeX token boundaries. The comparison skips trivia,
// but all cut points remain in the user's original source. MathLive prints
// scripts in sub/super order and may add or remove single-token braces.
const lex=/\\[A-Za-z]+|\\[\s\S]|%[^\r\n]*(?:\r\n|\r|\n|$)|\s+|[\s\S]/gu;

function tokens(source){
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
  const ordered=[];
  for(let i=0;i<list.length;){
    const token=list[i++];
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

function correspondence(source,initial){
  const raw=tokens(source),old=tokens(initial);
  if(!raw||!old||raw.length!==old.length||raw.some((token,i)=>token.text!==old[i].text))return null;
  return {raw,old};
}

export function tokenPatch(source,initial,current,cut){
  const map=correspondence(source,initial),next=tokens(current);
  if(!map||!next)return null;
  const {raw,old}=map;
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
  // A template wraps the selected source. Restore the exact first argument
  // (including its comments and trivia) only at that structural address.
  const open=next[i+1];
  if(j>i&&next[i]?.text.startsWith('\\')&&open?.text==='{'&&open.close!=null){
    const bodyStart=open.to;
    if(k>i&&open.closeAt<end(next,k)){
      const rawBody=source.slice(from,to),body=current.slice(bodyStart,open.closeAt);
      if(correspondence(rawBody,body))insert=current.slice(next[i].from,bodyStart)+rawBody+current.slice(open.closeAt,end(next,k));
    }
  }
  if(j-i>=2&&raw[i].text==='{'&&raw[i].closeAt===raw[j-1].from&&/^[\^_]$/.test(raw[i-1]?.text)&&k===i+1)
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
