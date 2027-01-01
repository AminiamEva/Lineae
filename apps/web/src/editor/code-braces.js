import {Lexer} from 'yaml';
import {eolAt} from '../../latex/eol.mjs';
import {codeStructure,inCodeLiteral} from './code-highlight.js';

const pairs={'(':')','[':']','{':'}','"':'"',"'":"'",'`':'`'};
export const isPairKey=key=>Object.hasOwn(pairs,key)||[')',']','}'].includes(key);

function lineStart(text,position) {
  return position===0?0:Math.max(text.lastIndexOf('\n',position-1),text.lastIndexOf('\r',position-1))+1;
}

function opening(text,position,left,right,language) {
  const start=Math.max(0,position-32000);
  const part=text.slice(start,position);
  const code=language?codeStructure(part,language).code:part;
  let depth=0;
  for(let i=code.length-1;i>=0;i--){
    if(code[i]===right)depth++;
    if(code[i]===left&&depth--===0)return start+i;
  }
}

// TextMate treats plain YAML scalars as strings, even at a key's start.
// Only a mapping separator is a standalone colon outside a multiline scalar.
function yamlMapping(text,from) {
  let separator=false;
  for(const token of new Lexer().lex(text.slice(0,from))){
    if(token.includes('\n'))separator=false;
    if(token===':')separator=true;
  }
  return separator;
}

function opensBlock(line,language) {
  if(language==='python'){
    line=codeStructure(line,language).code;
    return /^(?:async\s+)?(?:if|elif|else|for|while|def|class|try|except|finally|with|match|case)\b[^#]*:\s*(?:#.*)?$/.test(line);
  }
  if(language==='yaml'){
    return /^(?:-\s+)?(?:[\p{L}\p{N}_./-]+(?:[ \t]+[\p{L}\p{N}_./-]+)*|"[^"]+"|'[^']+'):\s*(?:[|>][+-]?\s*)?(?:#.*)?$/u.test(line);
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
      // A quote inside a comment (or a different string delimiter)
      // is ordinary text. Only skip a quote that exits the literal.
      if(quote&&next===key&&inCodeLiteral(text,from,language)&&!inCodeLiteral(text,from+1,language))
        return caret(from+1);
      if(inCodeLiteral(text,from,language)||key!=='{'&&next&&!/[\s)\]}>,;:'"]/.test(next))return null;
      if(quote&&/[\p{L}\p{N}_$]$/u.test(text.slice(Math.max(0,from-2),from))&&
         !(language==='python'&&/\b(?:[rfbu]|fr|rf)$/i.test(text.slice(0,from))))return null;
    }
    return {from,to,insert:key+text.slice(from,to)+pairs[key],anchor:from+1,head:to+1};
  }
  if(from!==to&&key!=='Enter')return null;
  const start=lineStart(text,from),line=text.slice(start,from);
  if(key==='Enter'){
    if(from===text.length&&/\r?\n\r?\n$/.test(text)&&opening(text,from,'{','}',language)===undefined)return null;
    const indent=/^[ \t]*/.exec(line)[0],code=line.trim();
    const after=text.slice(to),gap=/^[ \t]*/.exec(after)[0].length;
    const left=code.at(-1);
    const opens=['{','(','['].includes(left)&&!inCodeLiteral(text,from,language);
    const header=opensBlock(code,language)&&(language==='yaml'
      ? yamlMapping(text,from) : !inCodeLiteral(text,start+indent.length,language));
    // In a sequence, child keys are indented relative to the mapping key.
    const prefix=header&&language==='yaml' ? /^-[ \t]+/.exec(code)?.[0].length??0 : 0;
    const inner=indent+' '.repeat(prefix)+(opens||header?unit:'');
    const closes=opens&&pairs[left]===after[gap];
    const eol=eolAt(text,from);
    const insert=eol+inner+(closes?eol+indent:'');
    return {from,to:closes?to+gap:to,insert,...caret(from+eol.length+inner.length)};
  }
  if(key==='Backspace'){
    if(prev && /(?:^|[^\\])(?:\\\\)*\\$/.test(line.slice(0,-1)))return null;
    if(next&&pairs[prev]===next&&!inCodeLiteral(text,from-1,language)&&(!['"',"'","`"].includes(prev)||language))
      return {from:from-1,to:from+1,insert:'',...caret(from-1)};
    if(!/^[ \t]*$/.test(line))return null;
    const left=text[start-1]==='\n'?start-(text[start-2]==='\r'?3:2):-1;
    const closing=/^\r?\n[ \t]*([)\]}])/.exec(text.slice(from));
    if(closing&&pairs[text[left]]===closing[1]&&!inCodeLiteral(text,left,language))return {from:left,to:from+closing[0].length,insert:'',...caret(left)};
    return null;
  }
  if(![')',']','}'].includes(key))return null;
  if(inCodeLiteral(text,from,language))return null;
  const open=opening(text,from,{')':'(',']':'[','}':'{'}[key],key,language);
  if(open===undefined)return null;
  if(/^[ \t]*$/.test(line)){
    const closing=/^[ \t]*\r?\n[ \t]*([)\]}])/.exec(text.slice(from));
    if(closing?.[1]===key)return caret(from+closing[0].length);
    const insert=/^[ \t]*/.exec(text.slice(lineStart(text,open)))[0]+key;
    return {from:start,to:to+Number(next===key),insert,...caret(start+insert.length)};
  }
  return next===key?caret(from+1):null;
}
