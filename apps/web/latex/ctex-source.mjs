// Pure ctex recognition and source rewriting.
//
// Every caller (the CTeX setting, paste, export and typesetting) should
// derive the ctex state from this module instead of using narrow per-caller
// regexes. The functions preserve unrelated source byte-for-byte.

import {eolOf,eolAt} from './eol.mjs';
import {groupEnd,skipTrivia,staticCommands,sourceStructure} from './source-structure.mjs';

// The editor ships Fandol for Chinese input. Select it in LuaTeX only so the
// same newly authored document keeps the native XeLaTeX font selection.
export const LUA_CTEX_FONTSET='\\ifdefined\\directlua\\PassOptionsToPackage{fontset=fandol}{ctex}\\fi';

const CTEX_CLASS = /^ctex(art|rep|book|beamer)$/;
const CTEX_BASE = { ctexart: 'article', ctexrep: 'report', ctexbook: 'book', ctexbeamer: 'beamer' };
const CJK_FONT = /(?:YaHei|SimSun|SimHei|KaiTi|FangSong|Songti|Heiti|Kaiti|PingFang|Noto[\s_-]*(?:Serif|Sans)[\s_-]*CJK|Source[\s_-]+Han|Fandol|MingLiU|Hiragino|STSong|STHeiti|Microsoft\s+JhengHei)/i;

function usesLuaCjkFallback(preamble) {
  const declared = new Set();
  for (const match of preamble.matchAll(/\bluaotfload\.add_fallback\s*\(\s*(["'])([^"']+)\1\s*,\s*\{([^{}]*)\}/g)) {
    if (CJK_FONT.test(match[3])) declared.add(match[2]);
  }
  if (!declared.size) return false;
  for (const command of preamble.matchAll(/\\(?:setmainfont|setsansfont|setmonofont|newfontfamily(?:\s*\\[A-Za-z@]+)?|defaultfontfeatures)\b\s*/g)) {
    let start = command.index + command[0].length;
    while (preamble[start] === '[' || preamble[start] === '{') {
      const end = groupEnd(preamble, start);
      if (end < 0) break;
      const options = preamble.slice(start + 1, end - 1);
      for (const feature of options.matchAll(/\bRawFeature\s*=\s*(?:\{([^{}]*)\}|([^,\s]+))/gi)) {
        const fallback = /(?:^|[;,\s])\+?fallback\s*=\s*([^;,\s]+)/.exec(feature[1] ?? feature[2]);
        if (fallback && declared.has(fallback[1])) return true;
      }
      start = end;
      while (/\s/.test(preamble[start] ?? '')) start++;
    }
  }
  return false;
}

// Replace comments with spaces of the same length so offsets stay valid.
function maskComments(source) {
  return String(source || '').replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? ' '.repeat(match.length) : match);
}

function lineStartOf(source, index) {
  return Math.max(source.lastIndexOf('\n',index-1),source.lastIndexOf('\r',index-1))+1;
}

function indentAt(source, index) {
  return /^[ \t]*/.exec(source.slice(lineStartOf(source,index)))[0];
}

// Keep source coordinates through nested options, grouped package lists,
// comments and the optional release date following the list.
function declaration(text,masked,token) {
  let at=skipTrivia(text,token.end);
  let optionStart=null,optionEnd=null;
  if (text[at]==='[') {
    const end=groupEnd(text,at);
    if(end<0)return null;
    optionStart=at+1;optionEnd=end-1;
    at=skipTrivia(text,end);
  }
  if (text[at]!=='{')return null;
  const after=groupEnd(text,at);
  if(after<0)return null;
  const listStart=at+1,listEnd=after-1;
  const release=skipTrivia(text,after);
  const end=text[release]==='['?groupEnd(text,release):after;
  if(end<0)return null;
  const fields={start:token.index,end,optionStart,optionEnd};
  const list=masked.slice(listStart,listEnd);
  if(token.value==='\\documentclass'){
    const name=list.trim();
    const nameStart=listStart+list.indexOf(name);
    return {...fields,name,nameStart,nameEnd:nameStart+name.length};
  }
  const items=[];
  let offset=listStart;
  for(const part of list.split(',')){
    const name=part.trim(),start=offset+part.indexOf(name);
    if(name)items.push({name,start,end:start+name.length});
    offset+=part.length+1;
  }
  return {...fields,listStart,listEnd,items,command:token.value.slice(1)};
}

function fontProvider(masked,token){
  if(/^\\(?:setCJK(?:main|sans|mono|family)font|newCJKfontfamily|CJKfamily)$/.test(token.value))return true;
  if(!/^\\(?:newfontfamily|setmainfont|setsansfont|setmonofont)$/.test(token.value))return false;
  let at=skipTrivia(masked,token.end);
  if(token.value==='\\newfontfamily'){
    const target=/^(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))/.exec(masked.slice(at));
    if(!target)return false;
    if(/^(?:han|cjk|chinese|song|hei|kai|fang|ming)(?:font|family)?$/i.test(target[1]??target[2]))return true;
    at=skipTrivia(masked,at+target[0].length);
  }
  if(masked[at]==='['){
    const end=groupEnd(masked,at);
    if(end<0)return false;
    at=skipTrivia(masked,end);
  }
  const end=masked[at]==='{'?groupEnd(masked,at):-1;
  return end>at&&CJK_FONT.test(masked.slice(at+1,end-1));
}

export function analyzeCtexSource(source = '') {
  const text = String(source || '');
  const masked = maskComments(text);
  const packages=[];
  let documentClass=null,beginDocument=-1,cjkFont=false;
  for(const token of staticCommands(text,{environments:true})){
    if(token.value==='\\begin{document}' || token.value==='\\begin' && /^\s*\{document\}/.test(masked.slice(token.end))){
      beginDocument=token.index;break;
    }
    if(token.value==='\\endinput')break;
    if(token.value==='\\documentclass')documentClass??=declaration(text,masked,token);
    else if(token.value==='\\usepackage'||token.value==='\\RequirePackage'){
      const record=declaration(text,masked,token);
      if(record)packages.push(record);
    }else cjkFont ||= fontProvider(masked,token);
  }
  const className = documentClass?.name ?? null;
  const ctexClass = className ? CTEX_CLASS.test(className) : false;
  const ctexDeclarations = packages.filter(declaration => declaration.items.some(item => item.name === 'ctex'));
  const ctexDeclaration = ctexDeclarations[0] ?? null;
  const ctexItem = ctexDeclaration?.items.find(item => item.name === 'ctex') ?? null;
  const otherCjkPackages = packages.some(declaration => declaration.items.some(item => /^(?:xeCJK|luatexja|luatexja-fontspec|CJK|CJKutf8)$/.test(item.name)));
  const otherCjk = otherCjkPackages || cjkFont ||
    usesLuaCjkFallback(beginDocument < 0 ? masked : masked.slice(0, beginDocument));
  return {
    enabled: ctexClass || Boolean(ctexDeclaration),
    className,
    baseClassName: className ? (Object.hasOwn(CTEX_BASE,className)?CTEX_BASE[className]:className) : null,
    documentClass,
    packageDeclaration: ctexDeclaration,
    packageDeclarations: ctexDeclarations,
    allPackageDeclarations: packages,
    packageListIndex: ctexItem && ctexDeclaration ? ctexDeclaration.items.indexOf(ctexItem) : null,
    packageName: ctexItem?.name ?? null,
    optionStart: ctexDeclaration?.optionStart ?? null,
    optionEnd: ctexDeclaration?.optionEnd ?? null,
    ownerRange: documentClass ? { start: documentClass.start, end: beginDocument >= 0 ? beginDocument : masked.length } : null,
    eol: eolOf(text),
    indent: ctexDeclaration ? indentAt(text, ctexDeclaration.start) : documentClass ? indentAt(text, documentClass.start) : '',
    hasOtherCjkProvider: otherCjk,
  };
}

function removeCtexDeclaration(source, declaration) {
  const kept = declaration.items.filter(item => item.name !== 'ctex');
  if (kept.length) {
    // Remove the package and one adjacent separator, preserving comments.
    const list=maskComments(source.slice(declaration.listStart,declaration.listEnd));
    const parts=list.split(',');
    let offset=declaration.listStart;
    const raw=parts.map(part=>{
      const start=offset;
      offset+=part.length+1;
      return source.slice(start,offset-1);
    });
    for(let i=parts.length-1;i>=0;i--){
      if(parts[i].trim()!=='ctex')continue;
      const start=parts[i].indexOf('ctex');
      const trivia=raw[i].slice(0,start)+raw[i].slice(start+4);
      if(i+1<raw.length){
        if(i===0)raw[i+1]=raw[i+1].replace(/^[ \t]+/,'');
        if(trivia.includes('%'))raw[i+1]=trivia+raw[i+1];
      }else if(i&&trivia.includes('%'))raw[i-1]+=trivia;
      raw.splice(i,1);
    }
    return source.slice(0,declaration.listStart)+raw.join(',')+source.slice(declaration.listEnd);
  }
  let {start,end}=declaration;
  const lineStart=lineStartOf(source,start);
  const tail=/^[ \t]*(?:\r\n?|\n|$)/.exec(source.slice(end));
  if(tail&&!source.slice(lineStart,start).trim()){
    start=lineStart;
    end+=tail[0].length;
  }
  const comments=source.slice(start,end).match(/\\[\s\S]|%[^\r\n]*(?:\r\n?|\n|$)/g)?.filter(s=>s.startsWith('%'));
  return source.slice(0,start)+(comments?.join('')??'')+source.slice(end);
}

function insertDeclaration(source, analysis) {
  if (!analysis.documentClass) return source;
  const target=analysis.allPackageDeclarations.at(-1) ?? analysis.documentClass;
  const indent=indentAt(source,target.start);
  const eol=eolAt(source,target.end);
  const declaration='\\usepackage[UTF8]{ctex}';
  const next=/^[ \t]*(?:%[^\r\n]*)?(?:\r\n?|\n|$)/.exec(source.slice(target.end));
  const at=target.end+(next?.[0].length??0);
  const before=source.slice(0,at);
  return before+(/[\r\n]$/.test(before)?'':eol)+indent+declaration+
    (at===source.length&&!/[\r\n]$/.test(before)?'':eol)+source.slice(at);
}

export function setCtexEnabled(source = '', enabled = true) {
  const text = String(source || '');
  const analysis = analyzeCtexSource(text);
  if (enabled) {
    if (analysis.enabled) return text;
    return insertDeclaration(text, analysis);
  }
  if (!analysis.enabled) return text;
  let next=text;
  for (const declaration of [...analysis.packageDeclarations].reverse()) {
    next = removeCtexDeclaration(next, declaration);
  }
  if (analysis.documentClass && CTEX_CLASS.test(analysis.documentClass.name)) {
    const owner=analysis.packageDeclarations.length?analyzeCtexSource(next).documentClass:analysis.documentClass;
    if(owner)next=next.slice(0,owner.nameStart)+CTEX_BASE[owner.name]+next.slice(owner.nameEnd);
  }
  return next;
}

export function hasHanDocumentText(source = '') {
  if(!/\p{Script=Han}/u.test(source))return false;
  let start=0;
  const parts=[];
  for(const token of sourceStructure(source)){
    if(token.kind==='opaque'){
      parts.push(source.slice(start,token.index));start=token.end;
    }
    if(token.value==='\\end{document}'||token.value==='\\endinput'&&token.topLevel){
      source=source.slice(0,token.index);break;
    }
  }
  const masked = maskComments(parts.join('')+source.slice(start));
  return /\p{Script=Han}/u.test(masked);
}
