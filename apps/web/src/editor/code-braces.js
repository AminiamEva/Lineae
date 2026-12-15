import {inCodeLiteral} from './code-highlight.js';

const pairs={'(':')','[':']','{':'}','"':'"',"'":"'",'`':'`'};
export const isPairKey=key=>Object.hasOwn(pairs,key)||[')',']','}'].includes(key);

function lineStart(text,position) {
  return position===0?0:text.lastIndexOf('\n',position-1)+1;
}

function opening(text,position,left,right) {
  let depth=0;
  for(let i=position-1;i>=0;i--){
    if(text[i]===right)depth++;
    if(text[i]===left&&depth--===0)return i;
  }
}

function opensBlock(line,language) {
  if(language==='python'){
    return /^(?:async\s+)?(?:if|elif|else|for|while|def|class|try|except|finally|with|match|case)\b[^#]*:\s*(?:#.*)?$/.test(line);
  }
  if(language==='yaml'){
    return /^(?:-\s+)?(?:[\p{L}\p{N}_./-]+|"[^"]+"|'[^']+'):\s*(?:#.*)?$/u.test(line);
  }
  return false;
}

function caret(position){return {anchor:position,head:position};}

// Positions are relative to one code block. Pasted text bypasses this handler.
export function codeBraceEdit(text, from, to, key, unit='    ', language=null) {
  if(typeof unit==='number')unit=' '.repeat(unit);
  const prev=text[from-1],next=text[to];
  if(Object.hasOwn(pairs,key)){
    const quote=pairs[key]===key;
    if(quote&&(!language||key==='`'&&!['javascript','typescript','go','shellscript','vue'].includes(language)))return null;
    if(from===to){
      if(/(?:^|[^\\])(?:\\\\)*\\$/.test(text.slice(lineStart(text,from),from)))return null;
      if(quote&&next===key&&inCodeLiteral(text,from,language))return caret(from+1);
      if(key!=='{'&&(next&&!/[\s)\]}>,;:'"]/.test(next)||inCodeLiteral(text,from,language)))return null;
      if(quote&&/[\p{L}\p{N}_$]/u.test(prev??'')&&
         !(language==='python'&&/\b(?:[rfbu]|fr|rf)$/i.test(text.slice(0,from))))return null;
    }
    return {from,to,insert:key+text.slice(from,to)+pairs[key],anchor:from+1,head:to+1};
  }
  if(from!==to)return null;
  const start=lineStart(text,from),line=text.slice(start,from);
  if(key==='Enter'){
    if(from===text.length&&/\r?\n\r?\n$/.test(text)&&opening(text,from,'{','}')===undefined)return null;
    const indent=/^[ \t]*/.exec(line)[0],code=line.trim();
    const after=text.slice(to),gap=/^[ \t]*/.exec(after)[0].length;
    const left=code.at(-1);
    const opens=left==='{'||(['(','['].includes(left)&&!inCodeLiteral(text,from,language));
    const inner=indent+(opens||opensBlock(code,language)?unit:'');
    const closes=opens&&pairs[left]===after[gap];
    const eol=text.includes('\r\n')?'\r\n':'\n';
    const insert=eol+inner+(closes?eol+indent:'');
    return {from,to:closes?to+gap:to,insert,...caret(from+eol.length+inner.length)};
  }
  if(key==='Backspace'){
    if(next&&pairs[prev]===next&&(!['"',"'","`"].includes(prev)||language))
      return {from:from-1,to:from+1,insert:'',...caret(from-1)};
    if(!/^[ \t]*$/.test(line))return null;
    const left=text[start-1]==='\n'?start-(text[start-2]==='\r'?3:2):-1;
    const closing=/^\r?\n[ \t]*([)\]}])/.exec(text.slice(from));
    if(closing&&pairs[text[left]]===closing[1])return {from:left,to:from+closing[0].length,insert:'',...caret(left)};
    return null;
  }
  if(![')',']','}'].includes(key))return null;
  const open=opening(text,from,{')':'(',']':'[','}':'{'}[key],key);
  if(open===undefined)return null;
  if(/^[ \t]*$/.test(line)){
    const closing=/^[ \t]*\r?\n[ \t]*([)\]}])/.exec(text.slice(from));
    if(closing?.[1]===key)return caret(from+closing[0].length);
    const insert=/^[ \t]*/.exec(text.slice(lineStart(text,open)))[0]+key;
    return {from:start,to:to+Number(next===key),insert,...caret(start+insert.length)};
  }
  return next===key?caret(from+1):null;
}
